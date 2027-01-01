/**
 * @file schemas.js
 * @layer Validation Layer / Anti-Injection & Sanitization
 * @description Enterprise-grade input validation via Zod with explicit length limits,
 * strict NoSQL injection sanitization, and output HTML encoding.
 *
 * Mitigates:
 * - OWASP A03:2021 (Injection - NoSQL, Command, Buffer Overflows)
 * - OWASP A07:2021 (Identification and Authentication Failures)
 * - CWE-79 (Cross-Site Scripting - Stored & Reflected)
 * - CWE-943 (Improper Neutralization of Special Elements used in an SQL/NoSQL Command)
 */

const { z } = require('zod');
const mongoose = require('mongoose');

// ==========================================
// 1. Zod Input Validation Schemas
// ==========================================

/**
 * Authentication Login Schema with strict boundary checks
 */
const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .min(5, 'Email is too short')
    .max(100, 'Email must not exceed 100 characters')
    .email('Invalid email address format'),
  password: z
    .string()
    .min(6, 'Password must be at least 6 characters')
    .max(128, 'Password must not exceed 128 characters'),
  mfaCode: z
    .string()
    .trim()
    .length(6, 'MFA code must be exactly 6 digits')
    .regex(/^\d{6}$/, 'MFA code must contain only numbers')
    .optional(),
}).strict(); // Disallows unexpected fields (prevents Prototype Pollution)

/**
 * MFA Verification Schema
 */
const mfaVerifySchema = z.object({
  tempToken: z.string().min(10).max(512),
  code: z
    .string()
    .trim()
    .length(6, 'Verification code must be 6 digits')
    .regex(/^\d{6}$/, 'MFA code must be numeric'),
}).strict();

/**
 * 6-Digit Department PIN Login Schema
 */
const pinLoginSchema = z.object({
  role: z.enum(['admin', 'tech', 'marketing', 'oldata', 'linkedin', 'google']),
  pin: z
    .string()
    .trim()
    .length(6, 'Access PIN must be exactly 6 digits')
    .regex(/^\d{6}$/, 'Access PIN must contain only 6 digits'),
}).strict();

/**
 * Date preprocessor: accepts full ISO datetime, date-only YYYY-MM-DD, Date objects,
 * or empty strings/nulls converting them safely to a Date instance or null.
 */
const dateOrNull = z.preprocess((val) => {
  if (val === '' || val === null || val === undefined) return null;
  if (typeof val === 'string' || typeof val === 'number' || val instanceof Date) {
    const d = new Date(val);
    if (!isNaN(d.getTime())) return d;
  }
  return val;
}, z.date().nullable().optional());

/**
 * Social Media and Web Presence Schema
 */
const socialsSchema = z.object({
  instagram: z.string().trim().max(500).optional().nullable().or(z.literal('')),
  facebook: z.string().trim().max(500).optional().nullable().or(z.literal('')),
  youtube: z.string().trim().max(500).optional().nullable().or(z.literal('')),
  linkedin: z.string().trim().max(500).optional().nullable().or(z.literal('')),
  rating: z.string().trim().max(50).optional().nullable().or(z.literal('')),
  reviews: z.string().trim().max(50).optional().nullable().or(z.literal('')),
  summary: z.string().trim().max(2000).optional().nullable().or(z.literal('')),
  whatsappMessage: z.string().trim().max(1500).optional().nullable().or(z.literal('')),
  whatsappMessageGujarati: z.string().trim().max(1500).optional().nullable().or(z.literal('')),
  leadFacts: z.string().trim().max(1500).optional().nullable().or(z.literal('')),
  whatToBuild: z.string().trim().max(1500).optional().nullable().or(z.literal('')),
  callScript: z.string().trim().max(4000).optional().nullable().or(z.literal('')),
  callScriptEnglish: z.string().trim().max(4000).optional().nullable().or(z.literal('')),
  callScriptGujarati: z.string().trim().max(4000).optional().nullable().or(z.literal('')),
  callScriptLogCount: z.number().int().min(0).max(500).optional().nullable(),
  hours: z.string().trim().max(300).optional().nullable().or(z.literal('')),
  emails: z.string().trim().max(500).optional().nullable().or(z.literal('')),
  phones: z.string().trim().max(500).optional().nullable().or(z.literal('')),
  addressMatch: z.string().trim().max(500).optional().nullable().or(z.literal('')),
  instagramFollowers: z.string().trim().max(100).optional().nullable().or(z.literal('')),
  facebookFollowers: z.string().trim().max(100).optional().nullable().or(z.literal('')),
  youtubeSubscribers: z.string().trim().max(100).optional().nullable().or(z.literal('')),
  platforms: z.array(z.object({
    name: z.string().trim().max(150).optional().nullable().or(z.literal('')),
    rating: z.string().trim().max(50).optional().nullable().or(z.literal('')),
    reviews: z.string().trim().max(50).optional().nullable().or(z.literal('')),
    url: z.string().trim().max(500).optional().nullable().or(z.literal('')),
  })).optional().nullable()
}).passthrough().optional().nullable();

/**
 * Lead Creation & Update Schema with proper bounds and support for socials
 */
const leadInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Lead name is required')
    .max(150, 'Name must not exceed 150 characters'),
  ownerName: z.string().trim().max(100).optional().nullable().or(z.literal('')),
  mobile: z
    .string()
    .trim()
    .min(5, 'Mobile number must be at least 5 digits')
    .max(50, 'Mobile number must not exceed 50 characters')
    .regex(/^[\d\s+\-().,/]+$/, 'Mobile number contains invalid characters'),
  businessType: z.string().trim().max(150).optional().nullable().or(z.literal('')),
  city: z.string().trim().max(100).optional().nullable().or(z.literal('')),
  address: z.string().trim().max(500).optional().nullable().or(z.literal('')),
  mapsUrl: z.string().trim().max(500).optional().nullable().or(z.literal('')),
  website: z.string().trim().max(300).optional().nullable().or(z.literal('')),
  source: z.string().trim().max(150).optional().default('Website'),
  leadOrigin: z.string().trim().max(100).optional().nullable().or(z.literal('')),
  department: z.string().optional().default('tech'),
  isOldData: z.boolean().optional(),
  type: z.string().optional().default('Cold'),
  status: z.string().trim().max(100).optional().default('Pending'),
  followupDate: dateOrNull,
  followupTime: z.string().trim().max(10).optional().nullable().or(z.literal('')),
  followupLabel: z.string().trim().max(120).optional().nullable().or(z.literal('')),
  followupImportant: z.boolean().optional(),
  whatsappSent: z.boolean().optional(),
  whatsappSentAt: dateOrNull,
  preferredLanguage: z.enum(['', 'gujarati', 'english']).optional(),
  tags: z.array(z.string().trim().max(40)).max(50).optional(),
  socials: socialsSchema,
}).passthrough();

/**
 * Call Log Schema
 */
const callLogSchema = z.object({
  note: z.string().trim().min(1, 'Call note is required').max(1000, 'Note must not exceed 1000 characters'),
  statusAtTime: z.string().trim().max(60).optional().nullable().or(z.literal('')),
  typeAtTime: z.enum(['Hot', 'Warm', 'Cold', 'Won', 'Lost']).optional().nullable().or(z.literal('')),
  nextFollowup: dateOrNull,
  followupTime: z.string().trim().max(10).optional().nullable().or(z.literal('')),
  followupLabel: z.string().trim().max(120).optional().nullable().or(z.literal('')),
  followupImportant: z.boolean().optional(),
  preferredLanguage: z.enum(['', 'gujarati', 'english']).optional(),
  outcome: z.string().trim().max(200).optional().nullable().or(z.literal('')),
}).passthrough();

// ==========================================
// 2. NoSQL Injection Sanitization
// ==========================================

/**
 * Deeply sanitizes an object to remove any MongoDB operators ($where, $gt, etc.)
 * or keys containing dot notation, mitigating NoSQL Object Injection (CWE-943).
 *
 * @param {*} data - User input to sanitize
 * @returns {*} Sanitized copy
 */
function sanitizeNoSQL(data) {
  if (data === null || typeof data !== 'object') {
    return data;
  }

  if (Array.isArray(data)) {
    return data.map(sanitizeNoSQL);
  }

  const sanitized = {};
  for (const [key, value] of Object.entries(data)) {
    // Strip keys starting with '$' or containing '.'
    if (key.startsWith('$') || key.includes('.')) {
      console.warn(`[SECURITY] Blocked potential NoSQL injection key: "${key}"`);
      continue;
    }
    sanitized[key] = sanitizeNoSQL(value);
  }
  return sanitized;
}

/**
 * Express Middleware to sanitize req.body, req.query, and req.params against NoSQL injection.
 */
function noSqlSanitizerMiddleware(req, res, next) {
  if (req.body) req.body = sanitizeNoSQL(req.body);
  if (req.query) req.query = sanitizeNoSQL(req.query);
  if (req.params) req.params = sanitizeNoSQL(req.params);
  next();
}

// ==========================================
// 3. Output XSS Sanitization
// ==========================================

/**
 * Escapes dangerous HTML entities to prevent Stored & Reflected Cross-Site Scripting (CWE-79).
 *
 * @param {string} str - Raw string
 * @returns {string} Sanitized string with HTML entities escaped
 */
function escapeHtml(str) {
  if (typeof str !== 'string') return str;
  if (str.indexOf('<') === -1 && str.indexOf('>') === -1) return str;
  return str
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Recursively sanitizes data before sending response to client.
 * Converts Mongoose ObjectIds to hex strings and prevents XSS while preserving URLs and punctuation.
 */
function sanitizeOutput(data) {
  if (data === null || data === undefined) return data;
  if (
    data instanceof mongoose.Types.ObjectId ||
    data?._bsontype === 'ObjectID' ||
    (typeof data === 'object' && data?.constructor?.name === 'ObjectId') ||
    (data && typeof data === 'object' && data.buffer && typeof data.toHexString === 'function')
  ) {
    return data.toString();
  }
  if (data instanceof Date) return data;
  if (typeof data === 'string') return escapeHtml(data);
  if (Array.isArray(data)) return data.map(sanitizeOutput);
  if (typeof data === 'object') {
    const plain = typeof data.toObject === 'function' ? data.toObject() : data;
    const result = {};
    for (const [key, val] of Object.entries(plain)) {
      if (key === '_id' || key === 'id') {
        result[key] = val ? val.toString() : val;
      } else {
        result[key] = sanitizeOutput(val);
      }
    }
    return result;
  }
  return data;
}

module.exports = {
  loginSchema,
  mfaVerifySchema,
  pinLoginSchema,
  leadInputSchema,
  callLogSchema,
  sanitizeNoSQL,
  noSqlSanitizerMiddleware,
  escapeHtml,
  sanitizeOutput,
};
