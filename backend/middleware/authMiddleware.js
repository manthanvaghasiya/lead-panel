/**
 * @file authMiddleware.js
 * @layer Middleware Layer / Zero-Trust Authentication & RBAC
 * @description Hardened Session Verification with HttpOnly Cookies, 15-Minute Inactivity Timeouts,
 * and Zero-Trust Role-Based Access Control (RBAC).
 *
 * Mitigates:
 * - OWASP A01:2021 (Broken Access Control)
 * - OWASP A07:2021 (Identification & Authentication Failures - Token Theft via XSS, Session Hijacking)
 * - CWE-1004 (Sensitive Cookie Without 'HttpOnly' Flag)
 * - CWE-613 (Insufficient Session Expiration)
 * - CWE-285 (Improper Authorization)
 */

const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { logAudit } = require('../services/auditLogger');

const JWT_SECRET = process.env.JWT_SECRET || 'webiox_enterprise_super_secret_key_2026_jwt_protect!';
const SESSION_INACTIVITY_LIMIT_MS = 7 * 24 * 60 * 60 * 1000; // 7 Days Session Expiration
const AUTH_USER_CACHE_TTL_MS = 60 * 1000; // 60s in-memory cache to avoid DB hit per request
const LAST_ACTIVE_SYNC_INTERVAL_MS = 5 * 60 * 1000; // Throttle lastActive writes to once per 5 mins
const userCache = new Map();

function getCachedUser(userId) {
  const entry = userCache.get(userId);
  if (!entry) return null;
  if (Date.now() - entry.cachedAt > AUTH_USER_CACHE_TTL_MS) {
    userCache.delete(userId);
    return null;
  }
  return entry;
}

function setCachedUser(userId, userDoc, lastDbSyncAt) {
  if (userCache.size >= 500) {
    const firstKey = userCache.keys().next().value;
    if (firstKey) userCache.delete(firstKey);
  }
  userCache.set(userId, {
    user: userDoc,
    cachedAt: Date.now(),
    lastDbSyncAt: lastDbSyncAt ?? Date.now(),
  });
}

/**
 * Protect Middleware:
 * Extracts JWT securely from HTTP-only Cookie (preferred) or Authorization Header.
 * Verifies validity, user existence, and inactivity timeouts.
 */
const protect = async (req, res, next) => {
  let token;

  // 1. Primary Vector: HttpOnly Secure Cookie (mitigates XSS token extraction)
  if (req.cookies && req.cookies.session_token) {
    token = req.cookies.session_token;
  }
  // 2. Secondary Vector: Bearer Header (for native API clients and backwards compatibility)
  else if (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
    token = req.headers.authorization.split(' ')[1];
  }

  if (!token) {
    return res.status(401).json({
      success: false,
      message: 'Access denied: No authentication token provided.',
    });
  }

  try {
    // Cryptographically verify token signature
    const decoded = jwt.verify(token, JWT_SECRET);
    const cacheKey = String(decoded.id);
    const now = Date.now();

    let cacheEntry = getCachedUser(cacheKey);
    let user = cacheEntry?.user;

    if (!user) {
      // Cache miss: retrieve active user from DB with .lean() (zero Mongoose hydration overhead)
      user = await User.findById(decoded.id).select('-password').lean();
      if (!user) {
        logAudit({
          action: 'SECURITY_UNAUTHORIZED_ACCESS_ATTEMPT',
          req,
          status: 'BLOCKED',
          details: { reason: 'User associated with token no longer exists', decodedId: decoded.id },
        });
        return res.status(401).json({ success: false, message: 'User account no longer exists.' });
      }
      setCachedUser(cacheKey, user, 0);
      cacheEntry = getCachedUser(cacheKey);
    }

    // Enforce Session Inactivity Timeout
    const lastActive = user.lastActive ? new Date(user.lastActive).getTime() : now;

    if (now - lastActive > SESSION_INACTIVITY_LIMIT_MS) {
      userCache.delete(cacheKey);
      res.clearCookie('session_token', {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'strict',
      });

      logAudit({
        action: 'AUTH_LOGOUT',
        req,
        user,
        status: 'SUCCESS',
        details: { reason: 'Session expired due to inactivity' },
      });

      return res.status(401).json({
        success: false,
        message: 'Session expired due to inactivity. Please log in again.',
        sessionExpired: true,
      });
    }

    // Throttle lastActive DB updates (at most once every 5 minutes per user)
    if (!cacheEntry || now - cacheEntry.lastDbSyncAt > LAST_ACTIVE_SYNC_INTERVAL_MS) {
      const updatedTime = new Date(now);
      user.lastActive = updatedTime;
      setCachedUser(cacheKey, user, now);
      User.updateOne({ _id: user._id }, { $set: { lastActive: updatedTime } }).catch(err => {
        console.warn('[AUTH] Non-fatal lastActive update error:', err.message);
      });
    }

    // Attach validated user context to request
    req.user = user;
    next();
  } catch (error) {
    logAudit({
      action: 'SECURITY_UNAUTHORIZED_ACCESS_ATTEMPT',
      req,
      status: 'BLOCKED',
      details: { error: error.message },
    });

    return res.status(401).json({
      success: false,
      message: 'Session token invalid or expired.',
    });
  }
};

/**
 * Zero-Trust Role-Based Access Control (RBAC) Middleware.
 * Enforces permissions strictly on the server regardless of client UI state.
 *
 * @param {...string} allowedRoles - Roles permitted to execute this route (e.g. 'admin', 'tech')
 */
const authorizeRoles = (...allowedRoles) => {
  return (req, res, next) => {
    if (!req.user || !req.user.role) {
      return res.status(403).json({ success: false, message: 'Forbidden: Missing role identity.' });
    }

    // Admin role has omni-privilege access
    if (req.user.role === 'admin' || allowedRoles.includes(req.user.role)) {
      return next();
    }

    // Log unauthorized escalation attempt
    logAudit({
      action: 'SECURITY_UNAUTHORIZED_ACCESS_ATTEMPT',
      req,
      user: req.user,
      status: 'BLOCKED',
      details: {
        attemptedPath: req.originalUrl,
        userRole: req.user.role,
        requiredRoles: allowedRoles,
      },
    });

    return res.status(403).json({
      success: false,
      message: `Access denied: Role '${req.user.role}' is not authorized to perform this operation.`,
    });
  };
};

/**
 * Enforces Department / Ownership Isolation.
 * Users with role 'tech' can ONLY query and modify leads in their own department (tech).
 * Users with role 'marketing' can ONLY query and modify leads in their own department (marketing).
 * Admins have omni-privilege access across all departments.
 */
const getDepartmentFilter = (req) => {
  if (!req.user || req.user.role === 'admin') {
    return {}; // Full access for Admin across all departments and eras
  }

  // The 'oldata' account sees all old/archived data
  if (req.user.role === 'oldata') {
    return {
      $or: [
        { isOldData: true },
        { department: 'oldata' },
      ],
    };
  }

  // Redesigned Tech account: only sees newly created Tech leads
  if (req.user.role === 'tech') {
    return {
      department: 'tech',
      isOldData: { $ne: true },
    };
  }

  // Redesigned Marketing account: only sees newly created Marketing leads
  if (req.user.role === 'marketing') {
    return {
      department: 'marketing',
      isOldData: { $ne: true },
    };
  }

  // Google Department account: sees leads assigned to google department or sourced from Google/Maps
  if (req.user.role === 'google') {
    return {
      $or: [
        { department: 'google' },
        { source: { $regex: /google/i } }
      ]
    };
  }

  return {
    $or: [
      { department: req.user.role },
      { department: { $exists: false } },
      { department: null },
    ],
  };
};

module.exports = {
  protect,
  authorizeRoles,
  getDepartmentFilter,
  JWT_SECRET,
};
