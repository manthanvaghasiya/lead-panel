/**
 * @file leadRoutes.js
 * @layer Route & Controller Layer / Zero-Trust Lead Management
 * @description Enterprise-hardened Lead endpoints enforcing Zero-Trust RBAC, AES-256-GCM
 * PII encryption, Blind Index search, Anti-Scraping Rate Limiting, Input Validation, and Immutable Audit Logging.
 *
 * Mitigates:
 * - OWASP A01:2021 (Broken Access Control - Bypassing Department Isolation / Unauthorized Exports)
 * - OWASP A02:2021 (Cryptographic Failures - Exposure of Plaintext Leads at Rest)
 * - OWASP A03:2021 (Injection - NoSQL, Command, XSS)
 * - OWASP A09:2021 (Security Logging and Monitoring Failures)
 * - GDPR Art. 5 (Data Minimization) & Art. 32 (Security of Processing)
 */

const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const Lead = require('../models/Lead');
const { callGeminiWithRetry, getCachedSettingsDoc } = require('../utils/geminiHelper');
const { getMatchingPortfolioLinks } = require('../utils/portfolioConfig');
const { generateBlindIndex, encryptPII } = require('../utils/cryptoVault');
const { syncImportantMeetingToLifeOS, cancelMeetingInLifeOS } = require('../utils/lifeosBridge');
const { authorizeRoles, getDepartmentFilter } = require('../middleware/authMiddleware');
const { exportLimiter } = require('../middleware/rateLimiters');
const { logAudit } = require('../services/auditLogger');
const {
  leadInputSchema,
  callLogSchema,
  noSqlSanitizerMiddleware,
  sanitizeOutput,
} = require('../validators/schemas');

// Apply NoSQL object injection sanitizer across all lead routes (CWE-943)
router.use(noSqlSanitizerMiddleware);

// =========================================================================
// 1. LEAD EXPORT (Zero-Trust RBAC + Anti-Scraping Rate Limiting)
// =========================================================================

/**
 * Lead Export Endpoint
 * Strictly restricted to 'admin' role. Protected by sliding window rate limiter
 * to mitigate automated scrapers and large-scale insider exfiltration.
 */
router.get('/export', exportLimiter, authorizeRoles('admin'), async (req, res) => {
  try {
    const leads = await Lead.find({}).sort({ createdAt: -1 }).lean();

    const decryptedLeads = leads.map(l => Lead.formatPlainForRole(l, 'admin'));

    // Immutable Audit Log for Data Loss Prevention (DLP)
    logAudit({
      action: 'LEAD_EXPORT',
      req,
      user: req.user,
      status: 'SUCCESS',
      details: { exportedRecordCount: decryptedLeads.length },
    });

    res.json(sanitizeOutput(decryptedLeads));
  } catch (err) {
    console.error('[LEAD-EXPORT] Error:', err.message);
    res.status(500).json({ success: false, message: 'Failed to export lead dataset.' });
  }
});

// =========================================================================
// 2. LEAD READ OPERATIONS (Department Isolation & PII Masking)
// =========================================================================

/**
 * Get all leads
 * Enforces department isolation: Non-admin users only receive leads in their assigned department.
 * Dynamic PII masking applied for lower-privileged roles.
 */
router.get('/', async (req, res) => {
  try {
    const departmentFilter = getDepartmentFilter(req);
    const isLite = req.query.lite === '1' || req.query.lite === 'true';
    const query = Lead.find(departmentFilter).sort({ updatedAt: -1 });
    if (isLite) {
      query.select('-lastAiInsight -socials.callScript -socials.callScriptEnglish -socials.callScriptGujarati');
    }
    const leads = await query.lean();

    // Format and dynamically mask PII based on requesting user's RBAC role
    const role = req.user?.role || 'agent';
    const formattedLeads = leads.map(l => Lead.formatPlainForRole(l, role));

    // Non-blocking security audit log
    logAudit({
      action: 'LEAD_READ_ALL',
      req,
      user: req.user,
      status: 'SUCCESS',
      details: { recordCount: formattedLeads.length, appliedFilter: departmentFilter },
    });

    res.json(sanitizeOutput(formattedLeads));
  } catch (err) {
    console.error('[LEAD-READ] Error:', err.message);
    res.status(500).json({ message: 'Internal server error while fetching leads.' });
  }
});

/**
 * Get a single lead by ID
 * Parameterized lookup preventing unauthorized horizontal privilege escalation (IDOR).
 */
router.get('/:id', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ message: 'Invalid lead ID format.' });
    }

    const departmentFilter = getDepartmentFilter(req);
    // Combine ID and department filter to prevent cross-tenant/cross-department IDOR (CWE-639)
    const query = { _id: req.params.id, ...departmentFilter };

    const lead = await Lead.findOne(query).lean();
    if (!lead) {
      logAudit({
        action: 'LEAD_READ_SINGLE',
        req,
        user: req.user,
        resourceId: req.params.id,
        status: 'BLOCKED',
        details: { reason: 'Lead not found or unauthorized department access' },
      });
      return res.status(404).json({ message: 'Lead not found or access restricted.' });
    }

    const formattedLead = Lead.formatPlainForRole(lead, req.user?.role || 'agent');

    logAudit({
      action: 'LEAD_READ_SINGLE',
      req,
      user: req.user,
      resourceId: req.params.id,
      status: 'SUCCESS',
    });

    res.json(sanitizeOutput(formattedLead));
  } catch (err) {
    console.error('[LEAD-READ-SINGLE] Error:', err.message);
    res.status(500).json({ message: 'Error retrieving lead.' });
  }
});

// =========================================================================
// 3. LEAD CREATION & UPDATE (Zod Validation & PII Encryption)
// =========================================================================

const ALLOWED_LEAD_TYPES = ['Hot', 'Warm', 'Cold', 'Won', 'Lost'];

function normalizeMobileNumber(rawMobile) {
  if (rawMobile === undefined || rawMobile === null) return '';
  let digits = String(rawMobile).replace(/\D/g, '');
  if (digits.startsWith('91') && digits.length === 12) {
    digits = digits.substring(2);
  }
  if (digits.startsWith('0') && digits.length > 10) {
    digits = digits.substring(1);
  } else if (digits.startsWith('0')) {
    digits = digits.substring(1);
  }
  return digits;
}

function normalizeLeadType(rawType) {
  if (!rawType) return 'Cold';
  const cleaned = String(rawType).trim().toLowerCase();
  if (cleaned === 'hot' || cleaned === 'top priority' || cleaned === 'urgent' || cleaned === 'p1') return 'Hot';
  if (cleaned === 'warm' || cleaned === 'high' || cleaned === 'medium' || cleaned === 'p2') return 'Warm';
  if (cleaned === 'won') return 'Won';
  if (cleaned === 'lost') return 'Lost';
  if (cleaned === 'cold' || cleaned === 'low' || cleaned === 'p3') return 'Cold';
  const exact = ALLOWED_LEAD_TYPES.find(t => t.toLowerCase() === cleaned);
  return exact || 'Cold';
}

function trimOptional(val, maxLen) {
  if (val === undefined || val === null) return '';
  return String(val).trim().substring(0, maxLen);
}

function normalizeTags(rawTags) {
  const arr = Array.isArray(rawTags)
    ? rawTags
    : (typeof rawTags === 'string' ? rawTags.split(',') : []);
  const seen = new Set();
  const out = [];
  for (const tag of arr) {
    const clean = trimOptional(tag, 40);
    if (clean && !seen.has(clean.toLowerCase())) {
      seen.add(clean.toLowerCase());
      out.push(clean);
      if (out.length >= 10) break;
    }
  }
  return out;
}

function buildBulkLeadDocument(lead, reqUser) {
  if (!lead || !lead.name || !lead.mobile) return null;
  const cleanMobile = normalizeMobileNumber(lead.mobile);
  if (cleanMobile.length < 5) return null;

  const blindIndex = generateBlindIndex(cleanMobile);
  const s = lead.socials && typeof lead.socials === 'object' ? lead.socials : {};

  const rawEmails = trimOptional(s.emails ?? lead.emails ?? lead.email, 500);
  const encryptedEmails = rawEmails && !rawEmails.includes(':') ? encryptPII(rawEmails) : rawEmails;

  const role = reqUser?.role || 'tech';
  const department = role === 'admin' ? trimOptional(lead.department, 50) || 'tech' : role;
  const isOldData =
    role === 'oldata'
      ? true
      : (role === 'admin' && lead.isOldData !== undefined ? Boolean(lead.isOldData) : false);

  return {
    name: trimOptional(lead.name, 100),
    ownerName: trimOptional(lead.ownerName, 100),
    mobile: cleanMobile,
    mobileBlindIndex: blindIndex,
    source: trimOptional(lead.source, 150) || 'Website',
    leadOrigin: trimOptional(lead.leadOrigin, 100),
    department,
    isOldData,
    type: normalizeLeadType(lead.type),
    status: trimOptional(lead.status, 100) || 'Pending',
    businessType: trimOptional(lead.businessType, 100),
    city: trimOptional(lead.city, 100),
    address: trimOptional(lead.address, 300),
    mapsUrl: trimOptional(lead.mapsUrl, 500),
    website: trimOptional(lead.website, 300),
    tags: normalizeTags(lead.tags),
    socials: {
      instagram: trimOptional(s.instagram ?? lead.instagram, 300),
      facebook: trimOptional(s.facebook ?? lead.facebook, 300),
      youtube: trimOptional(s.youtube ?? lead.youtube, 300),
      linkedin: trimOptional(s.linkedin ?? lead.linkedin, 300),
      instagramFollowers: trimOptional(s.instagramFollowers ?? lead.instagramFollowers, 50),
      facebookFollowers: trimOptional(s.facebookFollowers ?? lead.facebookFollowers, 50),
      youtubeSubscribers: trimOptional(s.youtubeSubscribers ?? lead.youtubeSubscribers, 50),
      rating: trimOptional(s.rating ?? lead.rating, 20),
      reviews: trimOptional(s.reviews ?? lead.reviews, 20),
      summary: trimOptional(s.summary ?? lead.summary, 1000),
      whatsappMessage: trimOptional(s.whatsappMessage ?? lead.whatsappMessage, 1500),
      whatsappMessageGujarati: trimOptional(s.whatsappMessageGujarati ?? lead.whatsappMessageGujarati, 1500),
      leadFacts: trimOptional(s.leadFacts ?? lead.leadFacts, 1500),
      whatToBuild: trimOptional(s.whatToBuild ?? lead.whatToBuild, 1500),
      callScript: trimOptional(s.callScript ?? lead.callScript, 4000),
      callScriptEnglish: trimOptional(s.callScriptEnglish ?? lead.callScriptEnglish, 4000),
      callScriptGujarati: trimOptional(s.callScriptGujarati ?? lead.callScriptGujarati, 4000),
      hours: trimOptional(s.hours ?? lead.hours, 200),
      emails: encryptedEmails,
    },
  };
}

/**
 * Create a new lead
 * Validates payload with Zod, calculates blind index, encrypts PII at rest.
 */
router.post('/', async (req, res) => {
  // Validate incoming payload with strict length bounds
  const validation = leadInputSchema.safeParse(req.body);
  if (!validation.success) {
    return res.status(400).json({
      message: 'Validation failed: ' + validation.error.errors.map(e => e.message).join(', '),
    });
  }

  const validData = validation.data;

  try {
    // Clean and normalize mobile number
    const mobileClean = normalizeMobileNumber(validData.mobile);

    // Check duplicates securely using the deterministic Blind Index (fast index-only existence check)
    const mobileBlindIndex = generateBlindIndex(mobileClean);
    const existing = await Lead.exists({ mobileBlindIndex });
    if (existing) {
      return res.status(400).json({
        message: `A lead with this mobile number already exists in the system.`,
      });
    }

    // Determine assigned department based on RBAC
    const assignedDepartment =
      req.user.role === 'admin' && validData.department
        ? validData.department
        : (req.user.role === 'marketing' ? 'marketing' : 'tech');

    const isOldData =
      req.user.role === 'admin' && req.body.isOldData !== undefined
        ? Boolean(req.body.isOldData)
        : false;

    const initialCallLogs = [];
    const noteStr = req.body.followupNote ? String(req.body.followupNote).trim() : '';
    const outcomeStr = req.body.followupOutcome ? String(req.body.followupOutcome).trim() : '';
    if (noteStr || outcomeStr) {
      initialCallLogs.push({
        note: (noteStr || outcomeStr).substring(0, 1000),
        statusAtTime: validData.status || 'Follow-up Letter',
        typeAtTime: ['Hot', 'Warm', 'Cold', 'Won', 'Lost'].includes(validData.type) ? validData.type : 'Cold',
        nextFollowup: validData.followupDate || null,
        followupTime: validData.followupTime || '',
        followupLabel: validData.followupLabel || '',
        followupImportant: Boolean(validData.followupImportant),
        outcome: outcomeStr.substring(0, 200),
        date: new Date(),
      });
    }

    const { followupNote: _fn, followupOutcome: _fo, ...leadFields } = validData;
    const lead = new Lead({
      ...leadFields,
      mobile: mobileClean,
      department: assignedDepartment,
      isOldData,
      ...(initialCallLogs.length > 0 ? { callLogs: initialCallLogs } : {}),
    });

    const newLead = await lead.save();
    syncImportantMeetingToLifeOS(newLead);

    logAudit({
      action: 'LEAD_CREATE',
      req,
      user: req.user,
      resourceId: newLead._id,
      status: 'SUCCESS',
      details: { leadName: newLead.name, department: assignedDepartment },
    });

    res.status(201).json(sanitizeOutput(newLead.formatForRole(req.user.role)));
  } catch (err) {
    console.error('[LEAD-CREATE] Error:', err.message);
    res.status(400).json({ message: err.message });
  }
});

/**
 * Update a lead (General Info)
 */
router.patch('/:id', async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return res.status(404).json({ message: 'Invalid lead ID format.' });
  }

  // Validate partial update payload
  const validation = leadInputSchema.partial().safeParse(req.body);
  if (!validation.success) {
    return res.status(400).json({
      message: 'Validation failed: ' + validation.error.errors.map(e => e.message).join(', '),
    });
  }

  try {
    const departmentFilter = getDepartmentFilter(req);
    const updates = validation.data;
    const setFields = {};

    // If mobile number is being updated, verify uniqueness via Blind Index
    if (updates.mobile) {
      const mobileClean = normalizeMobileNumber(updates.mobile);

      if (mobileClean) {
        const blindIndex = generateBlindIndex(mobileClean);
        const duplicate = await Lead.exists({ mobileBlindIndex: blindIndex, _id: { $ne: req.params.id } });
        if (duplicate) {
          return res.status(400).json({ message: 'Another lead already exists with this mobile number.' });
        }
        setFields.mobileBlindIndex = blindIndex;
        setFields.mobile = encryptPII(mobileClean);
      }
    }

    // Apply socials via dot-notation so partial updates never require a prior read
    if (updates.socials && typeof updates.socials === 'object') {
      for (const [sKey, sVal] of Object.entries(updates.socials)) {
        if (sVal === undefined) continue;
        if (sKey === 'emails' && typeof sVal === 'string' && sVal && !sVal.includes(':')) {
          setFields['socials.emails'] = encryptPII(sVal);
        } else {
          setFields[`socials.${sKey}`] = sVal;
        }
      }
    }

    // Apply followupDate and reminder metadata safely
    if (updates.followupDate !== undefined) {
      setFields.followupDate = updates.followupDate || null;
      if (!updates.followupDate) {
        setFields.followupTime = '';
        setFields.followupLabel = '';
        setFields.followupImportant = false;
      }
    }
    if (updates.followupTime !== undefined) setFields.followupTime = updates.followupTime || '';
    if (updates.followupLabel !== undefined) setFields.followupLabel = updates.followupLabel || '';
    if (updates.followupImportant !== undefined) setFields.followupImportant = Boolean(updates.followupImportant);
    if (updates.whatsappSent !== undefined) {
      setFields.whatsappSent = Boolean(updates.whatsappSent);
      if (updates.whatsappSent) {
        setFields.whatsappSentAt = updates.whatsappSentAt || new Date();
      } else {
        setFields.whatsappSentAt = null;
      }
    } else if (updates.whatsappSentAt !== undefined) {
      setFields.whatsappSentAt = updates.whatsappSentAt || null;
    }

    // Apply other safe fields
    Object.keys(updates).forEach(key => {
      if (key !== 'mobile' && key !== '_id' && key !== 'department' && key !== 'isOldData' && key !== 'socials' && key !== 'followupDate' && key !== 'followupTime' && key !== 'followupLabel' && key !== 'followupImportant' && key !== 'whatsappSent' && key !== 'whatsappSentAt' && key !== 'callLogs') {
        setFields[key] = updates[key];
      }
    });

    // Admins can reassign departments and data era
    if (req.user.role === 'admin') {
      if (updates.department) {
        setFields.department = updates.department;
      }
      if (updates.isOldData !== undefined) {
        setFields.isOldData = Boolean(updates.isOldData);
      }
    }

    // Single atomic update + return updated lean doc (cuts DB round-trips from 2-3 down to 1)
    const updatedLead = await Lead.findOneAndUpdate(
      { _id: req.params.id, ...departmentFilter },
      { $set: setFields },
      { returnDocument: 'after', runValidators: true }
    ).lean();

    if (!updatedLead) {
      return res.status(404).json({ message: 'Lead not found or unauthorized.' });
    }
    syncImportantMeetingToLifeOS(updatedLead);

    logAudit({
      action: 'LEAD_UPDATE',
      req,
      user: req.user,
      resourceId: req.params.id,
      status: 'SUCCESS',
      details: { updatedFields: Object.keys(updates) },
    });

    res.json(sanitizeOutput(Lead.formatPlainForRole(updatedLead, req.user.role)));
  } catch (err) {
    console.error('[LEAD-UPDATE] Error:', err.message);
    res.status(400).json({ message: err.message });
  }
});

/**
 * Delete a lead
 * Strict RBAC: Only 'admin' or department managers can permanently delete leads.
 */
router.delete('/:id', authorizeRoles('admin', 'tech', 'marketing', 'oldata', 'google'), async (req, res) => {
  try {
    const departmentFilter = getDepartmentFilter(req);
    const lead = await Lead.findOneAndDelete({ _id: req.params.id, ...departmentFilter });
    if (!lead) {
      return res.status(404).json({ message: 'Lead not found or unauthorized.' });
    }
    cancelMeetingInLifeOS(lead._id);

    logAudit({
      action: 'LEAD_DELETE',
      req,
      user: req.user,
      resourceId: req.params.id,
      status: 'SUCCESS',
      details: { leadName: lead.name },
    });

    res.json({ message: 'Lead successfully deleted.' });
  } catch (err) {
    res.status(500).json({ message: 'Server error while deleting lead.' });
  }
});

// =========================================================================
// 4. BULK IMPORT (Encrypted Ingestion & De-duplication)
// =========================================================================

router.post('/bulk-import', async (req, res) => {
  try {
    const leads = req.body;
    if (!Array.isArray(leads) || leads.length === 0) {
      return res.status(400).json({ message: 'Payload must be a non-empty array of leads.' });
    }

    if (leads.length > 1000) {
      return res.status(400).json({ message: 'Bulk import exceeds maximum allowed threshold of 1000 rows.' });
    }

    const incomingBlindIndexes = [];
    const sanitizedIncoming = [];

    for (const lead of leads) {
      const doc = buildBulkLeadDocument(lead, req.user);
      if (!doc) continue;
      incomingBlindIndexes.push(doc.mobileBlindIndex);
      sanitizedIncoming.push(doc);
    }

    if (sanitizedIncoming.length === 0) {
      return res.json({ imported: 0, skipped: leads.length, duplicates: 0 });
    }

    // Find existing leads using the blind index
    const existingLeads = await Lead.find({ mobileBlindIndex: { $in: incomingBlindIndexes } }).select('mobileBlindIndex').lean();
    const existingSet = new Set(existingLeads.map(l => l.mobileBlindIndex));

    const toInsert = [];
    const seenBatch = new Set();
    let duplicateCount = 0;

    for (const item of sanitizedIncoming) {
      if (!existingSet.has(item.mobileBlindIndex) && !seenBatch.has(item.mobileBlindIndex)) {
        seenBatch.add(item.mobileBlindIndex);
        // Encrypt mobile before saving (insertMany bypasses Mongoose pre('save') hooks)
        item.mobile = encryptPII(item.mobile);
        toInsert.push(item);
      } else {
        duplicateCount++;
      }
    }

    let importedCount = 0;
    if (toInsert.length > 0) {
      const result = await Lead.insertMany(toInsert);
      importedCount = result.length;
    }

    logAudit({
      action: 'LEAD_BULK_IMPORT',
      req,
      user: req.user,
      status: 'SUCCESS',
      details: {
        attemptedCount: leads.length,
        importedCount,
        skippedCount: leads.length - importedCount,
        duplicateCount,
      },
    });

    res.json({
      imported: importedCount,
      skipped: leads.length - importedCount,
      duplicates: duplicateCount,
    });
  } catch (err) {
    console.error('[LEAD-BULK-IMPORT] Error:', err.message);
    res.status(500).json({ message: 'Failed to process bulk import.' });
  }
});

/**
 * Bulk Action Endpoint (Update status, type, archive/activate, or delete selected leads)
 */
router.post('/bulk-action', async (req, res) => {
  try {
    const { ids, action, value } = req.body || {};
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ message: 'Select at least one lead.' });
    }
    if (ids.length > 500) {
      return res.status(400).json({ message: 'Maximum 500 leads allowed per bulk action.' });
    }

    const validIds = ids.filter((id) => mongoose.Types.ObjectId.isValid(id));
    if (validIds.length === 0) {
      return res.status(400).json({ message: 'No valid lead IDs supplied.' });
    }

    const departmentFilter = getDepartmentFilter(req);
    const scopeQuery = { _id: { $in: validIds }, ...departmentFilter };

    if (action === 'delete') {
      if (!['admin', 'tech', 'marketing', 'oldata', 'google'].includes(req.user?.role)) {
        return res.status(403).json({ message: 'Unauthorized to bulk delete leads.' });
      }
      const delRes = await Lead.deleteMany(scopeQuery);
      logAudit({
        action: 'LEAD_BULK_DELETE',
        req,
        user: req.user,
        status: 'SUCCESS',
        details: { requestedCount: validIds.length, deletedCount: delRes.deletedCount },
      });
      return res.json({ success: true, deletedCount: delRes.deletedCount, modifiedCount: 0 });
    }

    const setFields = {};
    if (action === 'status' && typeof value === 'string' && value.trim()) {
      setFields.status = value.trim().slice(0, 100);
    } else if (action === 'type' && ['Hot', 'Warm', 'Cold', 'Won', 'Lost'].includes(value)) {
      setFields.type = value;
    } else if (action === 'archive') {
      setFields.isOldData = true;
    } else if (action === 'activate') {
      setFields.isOldData = false;
    } else {
      return res.status(400).json({ message: 'Invalid bulk action or value.' });
    }

    const updateRes = await Lead.updateMany(scopeQuery, { $set: setFields });
    logAudit({
      action: 'LEAD_BULK_UPDATE',
      req,
      user: req.user,
      status: 'SUCCESS',
      details: { action, value, requestedCount: validIds.length, modifiedCount: updateRes.modifiedCount },
    });

    return res.json({ success: true, modifiedCount: updateRes.modifiedCount, deletedCount: 0 });
  } catch (err) {
    console.error('[LEAD-BULK-ACTION] Error:', err.message);
    res.status(500).json({ message: 'Failed to execute bulk action.' });
  }
});

// =========================================================================
// 5. CALL LOGS & AI HELPERS
// =========================================================================

router.post('/:id/call-logs', async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return res.status(404).json({ message: 'Invalid lead ID format.' });
  }

  const validation = callLogSchema.safeParse(req.body);
  if (!validation.success) {
    return res.status(400).json({ message: 'Validation failed: ' + validation.error.errors.map(e => e.message).join(', ') });
  }

  try {
    const departmentFilter = getDepartmentFilter(req);
    const detectedLang = validation.data.preferredLanguage
      || (/[\u0A80-\u0AFF]/.test(validation.data.note || '') || /\bgujarati\b|\bguj\b/i.test(validation.data.note || '')
        ? 'gujarati'
        : (/\benglish\b|\beng\b/i.test(validation.data.note || '') ? 'english' : ''));

    const logEntry = {
      _id: new mongoose.Types.ObjectId(),
      note: validation.data.note,
      nextFollowup: validation.data.nextFollowup || null,
      followupTime: validation.data.followupTime || '',
      followupLabel: validation.data.followupLabel || '',
      followupImportant: Boolean(validation.data.followupImportant),
      languageAtTime: detectedLang,
      outcome: validation.data.outcome || '',
      date: new Date(),
    };
    if (validation.data.statusAtTime) logEntry.statusAtTime = validation.data.statusAtTime;
    if (validation.data.typeAtTime) logEntry.typeAtTime = validation.data.typeAtTime;

    const setFields = {};
    if (validation.data.typeAtTime) setFields.type = validation.data.typeAtTime;
    if (validation.data.statusAtTime) setFields.status = validation.data.statusAtTime;
    if (detectedLang) setFields.preferredLanguage = detectedLang;
    if (/\bwhatsapp\b|\bwa\b|demo\s*links|pitch/i.test(validation.data.note || '')) {
      setFields.whatsappSent = true;
      setFields.whatsappSentAt = new Date();
    }

    if (validation.data.nextFollowup) {
      setFields.followupDate = validation.data.nextFollowup;
      setFields.followupTime = validation.data.followupTime || '';
      setFields.followupLabel = validation.data.followupLabel || '';
      setFields.followupImportant = Boolean(validation.data.followupImportant);
      setFields.lastFollowupCompletedDate = null;
    } else {
      setFields.followupDate = null;
      setFields.followupTime = '';
      setFields.followupLabel = '';
      setFields.followupImportant = false;
      setFields.lastFollowupCompletedDate = new Date();
    }

    // Single atomic push + update (cuts DB round-trips in half)
    const updatedLead = await Lead.findOneAndUpdate(
      { _id: req.params.id, ...departmentFilter },
      { $push: { callLogs: logEntry }, $set: setFields },
      { returnDocument: 'after', runValidators: true }
    ).lean();

    if (!updatedLead) return res.status(404).json({ message: 'Lead not found or unauthorized.' });
    syncImportantMeetingToLifeOS(updatedLead);

    logAudit({
      action: 'LEAD_UPDATE',
      req,
      user: req.user,
      resourceId: req.params.id,
      status: 'SUCCESS',
      details: { callLogAdded: true, outcome: validation.data.outcome },
    });

    res.json(sanitizeOutput(Lead.formatPlainForRole(updatedLead, req.user.role)));
  } catch (err) {
    console.error('[ADD-CALL-LOG] Error:', err.message);
    res.status(400).json({ message: err.message });
  }
});

router.put('/:id/call-logs/:logId', async (req, res) => {
  try {
    const departmentFilter = getDepartmentFilter(req);
    const { note, typeAtTime, statusAtTime, nextFollowup, followupTime, followupLabel, followupImportant, outcome } = req.body;
    const setFields = {};

    if (note !== undefined) setFields['callLogs.$.note'] = String(note).substring(0, 1000);
    if (typeAtTime !== undefined && typeAtTime) {
      setFields['callLogs.$.typeAtTime'] = typeAtTime;
      setFields.type = typeAtTime;
    }
    if (statusAtTime !== undefined && statusAtTime) {
      setFields['callLogs.$.statusAtTime'] = statusAtTime;
      setFields.status = statusAtTime;
    }
    if (nextFollowup !== undefined) {
      const parsedDate = nextFollowup ? new Date(nextFollowup) : null;
      const validDate = parsedDate && !isNaN(parsedDate.getTime()) ? parsedDate : null;
      setFields['callLogs.$.nextFollowup'] = validDate;
      setFields.followupDate = validDate;
      if (!validDate) {
        setFields.followupTime = '';
        setFields.followupLabel = '';
        setFields.followupImportant = false;
      }
    }
    if (followupTime !== undefined) {
      const cleanTime = String(followupTime || '').trim().substring(0, 10);
      setFields['callLogs.$.followupTime'] = cleanTime;
      setFields.followupTime = cleanTime;
    }
    if (followupLabel !== undefined) {
      const cleanLabel = String(followupLabel || '').trim().substring(0, 120);
      setFields['callLogs.$.followupLabel'] = cleanLabel;
      setFields.followupLabel = cleanLabel;
    }
    if (followupImportant !== undefined) {
      const imp = Boolean(followupImportant);
      setFields['callLogs.$.followupImportant'] = imp;
      setFields.followupImportant = imp;
    }
    if (outcome !== undefined) setFields['callLogs.$.outcome'] = String(outcome).substring(0, 200);

    const updatedLead = await Lead.findOneAndUpdate(
      { _id: req.params.id, 'callLogs._id': req.params.logId, ...departmentFilter },
      { $set: setFields },
      { returnDocument: 'after' }
    ).lean();
    if (!updatedLead) return res.status(404).json({ message: 'Lead or call log not found or access denied.' });
    syncImportantMeetingToLifeOS(updatedLead);

    res.json(sanitizeOutput(Lead.formatPlainForRole(updatedLead, req.user.role)));
  } catch (err) {
    console.error('[UPDATE-CALL-LOG] Error:', err.message);
    res.status(400).json({ message: err.message });
  }
});

router.delete('/:id/call-logs/:logId', async (req, res) => {
  try {
    const departmentFilter = getDepartmentFilter(req);
    const updatedLead = await Lead.findOneAndUpdate(
      { _id: req.params.id, ...departmentFilter },
      { $pull: { callLogs: { _id: req.params.logId } } },
      { returnDocument: 'after' }
    ).lean();
    if (!updatedLead) return res.status(404).json({ message: 'Lead not found or access denied.' });

    res.json(sanitizeOutput(Lead.formatPlainForRole(updatedLead, req.user.role)));
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// AI Insights (Portfolio-aware & cached on lead unless ?refresh=true)
router.get('/:id/ai-insight', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ message: 'Invalid lead ID format.' });
    }
    const departmentFilter = getDepartmentFilter(req);
    const lead = await Lead.findOne({ _id: req.params.id, ...departmentFilter });
    if (!lead) return res.status(404).json({ message: 'Lead not found or access denied.' });

    const forceRefresh = req.query.refresh === 'true';
    if (!forceRefresh && lead.lastAiInsight?.summary && lead.lastAiInsight?.draftMessage) {
      return res.json(sanitizeOutput({
        summary: lead.lastAiInsight.summary,
        nextAction: lead.lastAiInsight.nextAction,
        draftMessage: lead.lastAiInsight.draftMessage,
        generatedAt: lead.lastAiInsight.generatedAt,
        cached: true,
      }));
    }

    const settingsDoc = await getCachedSettingsDoc();
    const portfolioMatch = getMatchingPortfolioLinks(
      settingsDoc?.portfolioLibrary,
      lead.businessType,
      lead.source,
      lead.socials?.summary
    );

    const formattedLogs = (lead.callLogs || [])
      .slice(-8)
      .map(log => `Date: ${new Date(log.date).toLocaleDateString()}, Status: ${log.statusAtTime || '-'}, Note: ${log.note}`)
      .join('\n');

    const linksText = portfolioMatch.links
      .slice(0, 4)
      .map(l => `- ${l.title}: ${l.url} (${l.isOwn ? 'our live client project' : 'live design reference'})`)
      .join('\n');

    const result = await callGeminiWithRetry(async genAI => {
      const model = genAI.getGenerativeModel({
        model: 'gemini-2.5-flash',
        generationConfig: { responseMimeType: 'application/json' },
      });
      const prompt = `You are Manthan's senior sales strategist at Webiox (${portfolioMatch.agencyUrl}, Portfolio: ${portfolioMatch.portfolioUrl}).
Analyze this lead deeply and output ONE JSON object with keys:
{
  "summary": "2-3 crisp sentences analyzing the lead opportunity, social proof, and pain point",
  "nextAction": "Clear, specific next step (e.g. Call owner directly, send demo links, follow up in 2 days)",
  "draftMessage": "Ready-to-send point-wise WhatsApp message (NOT a single dense paragraph): line 1 short greeting + proof, blank line, 2 crisp bullet points starting with '• ', blank line, 1-2 matching URLs on separate bullet lines + ${portfolioMatch.agencyUrl}, blank line, short closing question + '— Manthan, Webiox'"
}

Lead Profile:
- Business Name: ${lead.name}
- Owner / Contact: ${lead.ownerName || 'Not specified'}
- Category: ${lead.businessType || 'Not specified'}
- City: ${lead.city || 'Not specified'}
- Status / Priority: ${lead.status} / ${lead.type}
- Lead Came From: ${lead.leadOrigin || 'Not specified'} | Ask For: ${lead.source || 'Website'}
- Current Website: ${lead.website || 'None / No standalone website'}
- Google Rating & Reviews: ${lead.socials?.rating || '-'}★ (${lead.socials?.reviews || '0'} reviews)
- Instagram: ${lead.socials?.instagram || 'None'} | IG Followers: ${lead.socials?.instagramFollowers || '-'} | YT Subs: ${lead.socials?.youtubeSubscribers || '-'}
- Research Pitch Note: ${lead.socials?.summary || 'None'}
- Lead Key Facts: ${lead.socials?.leadFacts || 'None'}
- Planned Build Scope: ${lead.socials?.whatToBuild || 'None'}
- Call History:
${formattedLogs || 'No calls logged yet.'}

Matching Webiox Portfolio & Demo Links (${portfolioMatch.categoryLabel}):
${linksText || `- ${portfolioMatch.agencyUrl}`}

Rules:
- Only label projects marked "our live client project" as our own build; label "live design reference" links honestly as design examples/samples.
- Keep draftMessage natural, concise (under 650 chars), no placeholder brackets like [Name].`;
      return await model.generateContent(prompt);
    });

    const parsed = parseGeminiJsonResponse(result.response.text());
    const insight = {
      summary: cleanExtractedStr(parsed.summary, 1500) || 'Lead ready for outreach.',
      nextAction: cleanExtractedStr(parsed.nextAction, 1000) || 'Send WhatsApp demo and follow up by call.',
      draftMessage: cleanExtractedStr(parsed.draftMessage, 1500) || '',
      generatedAt: new Date(),
    };

    Lead.updateOne({ _id: lead._id }, { $set: { lastAiInsight: insight } }).catch(() => { });

    res.json(sanitizeOutput({ ...insight, cached: false }));
  } catch (err) {
    console.error('[AI-INSIGHT] Error:', err.message);
    res.status(err.status === 429 ? 429 : 500).json({ message: 'Failed to generate AI insight.' });
  }
});

// AI WhatsApp Reply Helper (drafts response to prospect's WhatsApp message using real Webiox portfolio links)
router.post('/:id/ai-reply', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ message: 'Invalid lead ID format.' });
    }
    const clientReply = typeof req.body?.clientReply === 'string' ? req.body.clientReply.trim() : '';
    if (!clientReply) {
      return res.status(400).json({ message: 'Please paste what the client replied on WhatsApp.' });
    }

    const departmentFilter = getDepartmentFilter(req);
    const lead = await Lead.findOne({ _id: req.params.id, ...departmentFilter }).lean();
    if (!lead) return res.status(404).json({ message: 'Lead not found or access denied.' });

    const settingsDoc = await getCachedSettingsDoc();
    const portfolioMatch = getMatchingPortfolioLinks(
      settingsDoc?.portfolioLibrary,
      lead.businessType,
      lead.source,
      lead.socials?.summary
    );

    const linksText = portfolioMatch.links
      .slice(0, 4)
      .map(l => `- ${l.title}: ${l.url} (${l.isOwn ? 'our live client project' : 'live design reference'})`)
      .join('\n');

    const result = await callGeminiWithRetry(async genAI => {
      const model = genAI.getGenerativeModel({
        model: 'gemini-2.5-flash',
        generationConfig: { responseMimeType: 'application/json' },
      });
      const prompt = `You are Manthan at Webiox (${portfolioMatch.agencyUrl}, Portfolio: ${portfolioMatch.portfolioUrl}).
A prospect just replied on WhatsApp. Draft the sharpest, polite, conversion-focused WhatsApp reply to move them toward a quick call or closing.

Lead: ${lead.name} (${lead.businessType || 'Business'}, ${lead.city || ''}, Owner: ${lead.ownerName || 'Team'})
Previous Pitch Note: ${lead.socials?.summary || ''}
Prospect's WhatsApp Reply:
"""
${clientReply.slice(0, 1000)}
"""

Relevant Webiox Portfolio Links:
${linksText}

Return ONE JSON object:
{
  "replyMessage": "Short, natural point-wise WhatsApp reply ready to send with clean line breaks/bullets (NEVER one dense paragraph; include 1-2 relevant URLs on separate lines if helpful)",
  "suggestedStatus": "One of 'In Process', 'Send Detail', 'Follow-up Letter', 'Contacted', 'Won', 'Lost'",
  "suggestedType": "One of 'Hot', 'Warm', 'Cold', 'Won', 'Lost'",
  "suggestedFollowupDays": 2
}`;
      return await model.generateContent(prompt);
    });

    const parsed = parseGeminiJsonResponse(result.response.text());
    return res.json(sanitizeOutput({
      replyMessage: cleanExtractedStr(parsed.replyMessage, 1200),
      suggestedStatus: cleanExtractedStr(parsed.suggestedStatus, 60) || 'In Process',
      suggestedType: ['Hot', 'Warm', 'Cold', 'Won', 'Lost'].includes(parsed.suggestedType) ? parsed.suggestedType : (lead.type || 'Warm'),
      suggestedFollowupDays: Number.isFinite(Number(parsed.suggestedFollowupDays)) ? Number(parsed.suggestedFollowupDays) : 2,
    }));
  } catch (err) {
    console.error('[AI-REPLY] Error:', err.message);
    res.status(err.status === 429 ? 429 : 500).json({ message: 'Failed to draft AI reply.' });
  }
});

// AI Call-Based 2nd+ Follow-Up WhatsApp Generator (English + Gujarati based on call discussion + AI Improve / Voice Instruction)
router.post('/:id/ai-whatsapp-from-call', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ message: 'Invalid lead ID format.' });
    }

    const departmentFilter = getDepartmentFilter(req);
    const lead = await Lead.findOne({ _id: req.params.id, ...departmentFilter }).lean();
    if (!lead) return res.status(404).json({ message: 'Lead not found or access denied.' });

    const callDiscussion = typeof req.body?.callDiscussion === 'string' ? req.body.callDiscussion.trim() : '';
    const userInstruction = typeof req.body?.userInstruction === 'string' ? req.body.userInstruction.trim().slice(0, 800) : '';
    const currentMessageEnglish = typeof req.body?.currentMessageEnglish === 'string' ? req.body.currentMessageEnglish.trim().slice(0, 2000) : '';
    const currentMessageGujarati = typeof req.body?.currentMessageGujarati === 'string' ? req.body.currentMessageGujarati.trim().slice(0, 2000) : '';
    const improveMode = Boolean(req.body?.improveMode || userInstruction);

    const selectedTopics = Array.isArray(req.body?.selectedTopics)
      ? req.body.selectedTopics.map(t => String(t || '').trim()).filter(Boolean).slice(0, 8)
      : [];
    const customLinks = Array.isArray(req.body?.customLinks)
      ? req.body.customLinks
        .map((item) => {
          if (typeof item === 'string') {
            const url = item.trim();
            if (!url) return null;
            const safeUrl = /^https?:\/\//i.test(url) ? url : `https://${url}`;
            const host = safeUrl.replace(/^https?:\/\/(www\.)?/i, '').split('/')[0];
            return { title: `${lead?.businessType || 'Niche'} Reference (${host})`, url: safeUrl, isOwn: false };
          }
          if (item && typeof item === 'object' && item.url) {
            const url = String(item.url).trim();
            if (!url) return null;
            const safeUrl = /^https?:\/\//i.test(url) ? url : `https://${url}`;
            return { title: String(item.title || 'Reference Example').trim().slice(0, 100), url: safeUrl, isOwn: Boolean(item.isOwn) };
          }
          return null;
        })
        .filter(Boolean)
        .slice(0, 5)
      : [];

    const settingsDoc = await getCachedSettingsDoc();
    const portfolioMatch = getMatchingPortfolioLinks(
      settingsDoc?.portfolioLibrary,
      lead.businessType,
      lead.source,
      lead.socials?.summary
    );

    const combinedLinks = customLinks.length > 0
      ? [...customLinks, ...(portfolioMatch.links || []).filter((l) => !customLinks.some((c) => c.url.toLowerCase() === String(l.url || '').toLowerCase()))]
      : (portfolioMatch.links || []);

    const linksText = combinedLinks
      .slice(0, 4)
      .map(l => `- ${l.title}: ${l.url} (${l.isOwn ? 'our live client project' : 'live design reference'})`)
      .join('\n');

    const recentLogs = (lead.callLogs || [])
      .slice(-8)
      .map(log => `Date: ${new Date(log.date).toLocaleDateString()}, Status: ${log.statusAtTime || '-'}, Note: ${log.note}`)
      .join('\n');

    const hasLogs = Boolean(lead.callLogs?.length || callDiscussion);
    const effectiveDiscussion = callDiscussion || (lead.callLogs?.length ? lead.callLogs[lead.callLogs.length - 1].note : '') || 'First-time B2B outreach for custom website & automation.';
    const combinedLeadCtx = `${lead.businessType || ''} ${lead.name || ''} ${lead.source || ''} ${lead.socials?.summary || ''}`;
    const isSelfDriveRental = /\b(self[- ]?drive|car[- ]?rental|rental[- ]?car|rent[- ]?a[- ]?car|wedding[- ]?car|cab[- ]?rental|fleet[- ]?rental)\b/i.test(combinedLeadCtx);
    const isCarDealer = !isSelfDriveRental && /\b(car|cars|auto|motors?|showroom|dealership|used car|pre[- ]?owned|vehicle)\b/i.test(combinedLeadCtx);
    const selfDriveDemoUrl = 'https://sites.google.com/d/10VH5fFJLPF-705EPy6ivE2WqmObidyIS/p/1FWoHiKkGH08dQB5jCuS3D5dRDyN-i2Zl/edit';
    const carPdfGujUrl = 'https://leads.webiox.tech/proposals/Webiox-Car-Dealer-Proposal-Gujarati.pdf';
    const carPdfEngUrl = 'https://leads.webiox.tech/proposals/Webiox-Car-Dealer-Proposal-English.pdf';

    const result = await callGeminiWithRetry(async genAI => {
      const model = genAI.getGenerativeModel({
        model: 'gemini-2.5-flash',
        generationConfig: { responseMimeType: 'application/json' },
      });
      const prompt = `You are Manthan, Founder of Webiox Digital Solution in Surat (${portfolioMatch.agencyUrl}, Portfolio: ${portfolioMatch.portfolioUrl}).
${userInstruction
          ? 'TASK: The user has an existing WhatsApp draft and spoke/typed a specific instruction of what to add, change, or polish. Update BOTH the Gujarati and English drafts so the requested addition/change blends in naturally and persuasively while keeping all important existing links and clean structure intact.'
          : improveMode
            ? 'TASK: Rewrite and UPGRADE the current WhatsApp follow-up drafts into high-converting, personalized, human-sounding B2B messages in pure natural Gujarati (ગુજરાતી લિપિ) and crisp executive English grounded in the actual call logs below.'
            : hasLogs
              ? 'You ALREADY sent an intro earlier and spoke / followed up with this client. Write TWO world-class, high-converting WhatsApp messages — ONE in pure, warm, respectful Gujarati (ગુજરાતી લિપિ) and ONE in crisp, executive English — generated directly from every detail in the logged call history below (never generic template filler).'
              : 'Write TWO high-converting FIRST-TIME WhatsApp outreach messages — ONE in pure, warm, respectful Gujarati (ગુજરાતી લિપિ) and ONE in crisp, executive English — tailored to this business and any reference link provided.'}

Lead Profile:
- Business Name: ${lead.name}
- Owner / Contact: ${lead.ownerName || 'Owner / Team'}
- Category: ${lead.businessType || 'Business'}
- City / Area: ${lead.city || 'India'}${lead.address ? ` (${lead.address})` : ''}
- Google Proof: ${lead.socials?.rating ? `${lead.socials.rating}★` : 'Strong'}${lead.socials?.reviews ? ` (${lead.socials.reviews} reviews)` : ''} | Website: ${lead.website || 'No standalone website'}
- Preferred Language Noted: ${lead.preferredLanguage || 'Auto'}
- Pitch Angle / Summary: ${lead.socials?.summary || 'N/A'}
- Planned Solution Context: ${lead.socials?.whatToBuild || 'Custom mobile-first website & WhatsApp CRM'}
- Next Follow-up Scheduled: ${lead.followupDate ? new Date(lead.followupDate).toLocaleDateString() : 'Not set'}${lead.followupTime ? ` ${lead.followupTime}` : ''}${lead.followupLabel ? ` (${lead.followupLabel})` : ''}

Call History (Chronological):
${recentLogs || 'No prior logs (First-time outreach)'}

Latest Call Context:
Discussion Note: """${effectiveDiscussion.slice(0, 1200)}"""
${userInstruction ? `\nUSER VOICE / TEXT INSTRUCTION (MUST APPLY PERFECTLY IN BOTH GUJARATI & ENGLISH):\n"""${userInstruction}"""\n` : ''}${improveMode && (currentMessageGujarati || currentMessageEnglish) ? `\nCURRENT MESSAGE DRAFTS TO IMPROVE / UPDATE (preserve key links & context, elevate clarity, structure, and persuasion):\n--- Current Gujarati Draft ---\n${currentMessageGujarati || '(none)'}\n--- Current English Draft ---\n${currentMessageEnglish || '(none)'}\n` : ''}
${selectedTopics.length ? `Topics to Highlight: ${selectedTopics.join(', ')}\n` : ''}${customLinks.length ? `IMPORTANT CUSTOM REFERENCE LINKS PROVIDED BY USER (MUST BE INCLUDED CLEANLY IN BOTH MESSAGES):\n${customLinks.map(l => `- ${l.url}`).join('\n')}\n` : ''}${isSelfDriveRental ? `DEDICATED CAR RENTAL / SELF-DRIVE PITCH & LINKS (CRITICAL — FOLLOW THIS EXACT STRUCTURE IN BOTH LANGUAGES):
- Core Problem & Solution to highlight: Phone inquiries & fake bookings without advance waste time (customers call just to check if cars are free, and without token advance bookings aren't confirmed). Tech solution: Customer checks car availability by date & time themselves, uploads Driving License & Aadhaar online, and pays token advance — so the owner only receives serious, confirmed bookings.
- In messageGujarati MUST include these exact links & closing note:
  અમારું લાઈવ ઓટોમોબાઈલ કામ:
  https://hariramcars.com
  https://sadgurucarsurat.com
  સેલ્ફ-ડ્રાઈવ બુકિંગ ડેમો (કસ્ટમર કેટલી સરળતાથી ગાડી બુક કરી શકે તે જુઓ):
  ${selfDriveDemoUrl}
  સાથે તમારી હાલની Meta AI લિંક પણ અહીં મોકલી આપજો, હું ચેક કરીને કહી દઉં કે Google માં કેમ નથી દેખાતી. ડેમો જોઈને જણાવજો સર!
- In messageEnglish include the same links cleanly plus ask for their existing Meta AI link so you can check why it's not appearing on Google.\n` : ''}${isCarDealer ? `DEDICATED CAR DEALERSHIP PROPOSAL PDF LINKS (MUST INCLUDE THE MATCHING LANGUAGE PDF URL CLEANLY):
- In messageGujarati include: 📄 શોરૂમ પ્રપોઝલ PDF (7 પેજ - ગુજરાતી): ${carPdfGujUrl}
- In messageEnglish include: 📄 Complete Dealership Proposal PDF (7 Pages): ${carPdfEngUrl}\n` : ''}
Matching Webiox Portfolio & Live Links (${portfolioMatch.categoryLabel}):
${linksText || `- ${portfolioMatch.agencyUrl}`}

Style Benchmark for Gujarati (copy this exact warmth, *Bold* structure, pure Gujarati phrasing, and emoji restraint):
"""
જય શ્રી કૃષ્ણ સાહેબ, Webiox Digital Solution (સુરત) માંથી મંથન. હમણાં ફોન પર આપણી સરસ વાત થઈ એ મુજબ આગળની ડિટેલ્સ નીચે મુજબ છે:

*આપની જરૂરિયાત મુજબ મુખ્ય ફીચર્સ:*
• સ્માર્ટ મોબાઈલ વેબસાઇટ અને લાઈવ કેટેલોગ
• સરળ EMI કેલ્ક્યુલેટર અને સીધી WhatsApp ઇન્ક્વાયરી
• 7 દિવસમાં કમ્પ્લીટ સેટઅપ અને લાઈવ સપોર્ટ

*લાઈવ પ્રોજેક્ટ્સ જુઓ:*
🚘 Hariram Cars: https://hariramcars.com/
📊 Webiox પોર્ટફોલિયો: https://manthan.webiox.tech/

સાહેબ, એકવાર શાંતિથી ચેક કરીને જણાવશો — કોઈ ફેરફાર કરવો હોય તો કહેજો.
— મંથન, Webiox
"""

Style Benchmark for English (crisp, structured, executive B2B):
"""
Hi [Owner Name], great speaking with you just now — Manthan here from Webiox Digital Solution.

*As Discussed on Our Call:*
• [Clear bullet answering specific requirement #1]
• [Clear bullet answering specific requirement #2]
• [Timeline / quote clarity if asked]

*Live Examples for Reference:*
• [Project Name]: [URL]

Take a quick look whenever free and let me know if you'd like any changes before we lock the next step.
— Manthan, Webiox
"""

STRICT RULES:
1. NEVER copy raw internal CRM words like "Hot", "Warm", "Cold", "no answer", "busy", "follow-up letter", "pitch", or "we talk with sir" into either message — convert rough notes into polite, complete client-facing sentences.
2. In "messageGujarati": write 95%+ natural Gujarati script (ગુજરાતી). NEVER paste raw English paragraphs like "Custom Next.js Self-Drive Booking Website" inside Gujarati bullets — translate every feature (EMI calculator, online booking, UPI payment, inventory filter, fast delivery) into clear everyday Gujarati! Keep only brand names/URLs in English.
3. Only label links marked 'our live client project' as live client work; label 'live design reference' links as design reference/samples.
4. Keep each message scannable with *Bold* headers, blank lines, and crisp bullets (under 950 characters each).

Return ONE valid JSON object:
{
  "messageEnglish": "...",
  "messageGujarati": "..."
}`;
      return await model.generateContent(prompt);
    });

    const parsed = parseGeminiJsonResponse(result.response.text());
    let msgEng = cleanExtractedStr(parsed.messageEnglish, 1600);
    let msgGuj = cleanExtractedStr(parsed.messageGujarati, 1600);
    if (isSelfDriveRental) {
      if (msgEng && !msgEng.includes(selfDriveDemoUrl)) {
        msgEng = `${msgEng}\n\nOur Live Automobile Work:\nhttps://hariramcars.com\nhttps://sadgurucarsurat.com\n\nSelf-Drive Booking Demo:\n${selfDriveDemoUrl}`;
      }
      if (msgGuj && !msgGuj.includes(selfDriveDemoUrl)) {
        msgGuj = `${msgGuj}\n\nઅમારું લાઈવ ઓટોમોબાઈલ કામ:\n\nhttps://hariramcars.com\n\nhttps://sadgurucarsurat.com\n\nસેલ્ફ-ડ્રાઈવ બુકિંગ ડેમો (કસ્ટમર કેટલી સરળતાથી ગાડી બુક કરી શકે તે જુઓ):\n\n${selfDriveDemoUrl}`;
      }
    } else if (isCarDealer) {
      if (msgEng && !msgEng.includes(carPdfEngUrl)) {
        msgEng = `${msgEng}\n\n📄 *Complete Dealership Proposal PDF (7 Pages):*\n${carPdfEngUrl}`;
      }
      if (msgGuj && !msgGuj.includes(carPdfGujUrl)) {
        msgGuj = `${msgGuj}\n\n📄 *શોરૂમ પ્રપોઝલ PDF (7 પેજ - ગુજરાતી):*\n${carPdfGujUrl}`;
      }
    }
    return res.json(sanitizeOutput({
      messageEnglish: msgEng,
      messageGujarati: msgGuj,
    }));
  } catch (err) {
    console.error('[AI-WHATSAPP-CALL] Error:', err.message);
    res.status(err.status === 429 ? 429 : 500).json({ message: 'Failed to draft call-based WhatsApp message.' });
  }
});

// AI Calling Kit (generates Lead Facts, What We Build, and Full Call Script & saves to lead.socials)
router.post('/:id/ai-calling-kit', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ message: 'Invalid lead ID format.' });
    }

    const departmentFilter = getDepartmentFilter(req);
    const lead = await Lead.findOne({ _id: req.params.id, ...departmentFilter });
    if (!lead) return res.status(404).json({ message: 'Lead not found or access denied.' });

    const settingsDoc = await getCachedSettingsDoc();
    const portfolioMatch = getMatchingPortfolioLinks(
      settingsDoc?.portfolioLibrary,
      lead.businessType,
      lead.source,
      lead.socials?.summary
    );

    const linksText = portfolioMatch.links
      .slice(0, 4)
      .map(l => `- ${l.title}: ${l.url} (${l.isOwn ? 'our live client project' : 'live design reference'})`)
      .join('\n');

    const callLogs = Array.isArray(lead.callLogs) ? lead.callLogs : [];
    const callCount = callLogs.length;
    const isFollowupCall = callCount > 0;
    const recentLogsText = callLogs
      .slice(-5)
      .map((l, idx) => {
        const dStr = l.date ? new Date(l.date).toLocaleDateString('en-IN') : '';
        return `Call #${Math.max(1, callCount - Math.min(5, callCount) + idx + 1)} (${dStr}): Status=${l.statusAtTime || '-'}, Type=${l.typeAtTime || '-'}, Outcome=${l.outcome || '-'}, Note="${l.note || ''}"${l.nextFollowup ? `, Next=${new Date(l.nextFollowup).toLocaleDateString('en-IN')} ${l.followupTime || ''} (${l.followupLabel || ''})` : ''}`;
      })
      .join('\n');

    const result = await callGeminiWithRetry(async genAI => {
      const model = genAI.getGenerativeModel({
        model: 'gemini-2.5-flash',
        generationConfig: { responseMimeType: 'application/json' },
      });
      const prompt = `You are Manthan at Webiox Digital Solution (${portfolioMatch.agencyUrl}).
${isFollowupCall
          ? `Generate a BRAND-NEW, context-aware FOLLOW-UP CALL #${callCount + 1} script specifically written from the logged follow-up notes below. DO NOT repeat a first-time cold-call introduction — continue naturally from what we already discussed!`
          : `Generate a deeply personalized, one-of-a-kind FIRST COLD-CALLING kit specifically written for THIS exact business so Manthan sounds natural and uniquely prepared on the call.`}

Lead Details:
- Business Name: ${lead.name}
- Owner / Contact: ${lead.ownerName || 'Owner / Team'}
- Category: ${lead.businessType || 'Business'}
- Locality / City: ${lead.address || lead.city || 'India'} (${lead.city || ''})
- Ask For / Origin: ${lead.source || 'Website'} | ${lead.leadOrigin || ''}
- Current Stage: ${lead.status || 'Pending'} (${lead.type || 'Cold'})
- Preferred Client Language: ${lead.preferredLanguage || 'Auto (Gujarati + English)'}
- Scheduled Follow-up: ${lead.followupDate ? new Date(lead.followupDate).toLocaleDateString('en-IN') : 'None'} ${lead.followupTime || ''} ${lead.followupLabel ? `(${lead.followupLabel})` : ''}
- Google Rating & Reviews: ${lead.socials?.rating || '-'}★ (${lead.socials?.reviews || '0'} reviews)
- Instagram: ${lead.socials?.instagram || 'None'} | IG Followers: ${lead.socials?.instagramFollowers || 'Not listed'}
- YouTube Subs: ${lead.socials?.youtubeSubscribers || 'None'}
- Current Website: ${lead.website || 'None / No standalone website'}
- Existing Facts / Pitch Note: ${lead.socials?.leadFacts || ''} | ${lead.socials?.summary || 'None'}

${isFollowupCall ? `Call & Follow-up History (${callCount} previous interaction${callCount > 1 ? 's' : ''} — MUST shape the next script differently from Call #1!):\n${recentLogsText}\n` : ''}
Relevant Webiox Demo / Reference Links (${portfolioMatch.categoryLabel}):
${linksText || `- ${portfolioMatch.agencyUrl}`}

Return ONE valid JSON object with these exact 6 keys:
{
  "leadFacts": "${isFollowupCall ? `3-4 crisp bullets summarizing Follow-up #${callCount + 1} context: what was discussed in the latest call, exact business proof (reviews/IG), and what needs to happen on this call.` : `3-4 crisp bullet facts about this specific business to catch their attention on the call (reviews, rating, exact locality, IG/YT presence, website gap).`}",
  "whatToBuild": "Specific Webiox deliverable tailored strictly to this business (and any features requested in the call logs + 1-2 matching URLs).",
  "callScriptEnglish": "Bespoke, non-generic English VIP business ${isFollowupCall ? `FOLLOW-UP CALL #${callCount + 1}` : 'FIRST CALL'} script formatted with exact numbered steps 1 to 6 separated by blank lines:\n1. Trust Open:\n...\n\n2. Local Hook:\n...\n\n3. Tell the Problem:\n...\n\n4. See the Solution:\n...\n\n5. Local Proof:\n...\n\n6. Easy Close:\n...",
  "callScriptGujarati": "Bespoke, conversational Gujarati (in clean Roman Gujarati) businessman ${isFollowupCall ? `FOLLOW-UP CALL #${callCount + 1}` : 'FIRST CALL'} script tailored to THIS business's locality, numbers, and ${isFollowupCall ? 'exact previous call notes/objections' : 'website gap'} — formatted with exact numbered steps 1 to 6 separated by blank lines:\n1. Trust Open:\n...\n\n2. Local Hook:\n...\n\n3. Tell the Problem:\n...\n\n4. See the Solution:\n...\n\n5. Local Proof:\n...\n\n6. Easy Close:\n...",
  "whatsappMessage": "Point-wise English WhatsApp outreach pitch (short greeting + 2 bullets + matching URLs + short closing question + '— Manthan, Webiox').",
  "whatsappMessageGujarati": "Point-wise Gujarati Unicode script (ગુજરાતી) WhatsApp outreach pitch for Gujarati businessmen (short greeting 'નમસ્તે ...' + 2 bullets + matching URLs + short closing question + '— મંથન, Webiox')."
}

Rules:
- EVERY lead and EVERY follow-up stage must get unique wording — NEVER reuse generic cookie-cutter lines or repeat Call #1 verbatim during Follow-up #${callCount + 1}.
- Only call links labeled 'our live client project' our own work; call 'live design reference' links sample/reference designs.
- Do NOT put placeholder brackets like [Name] or [Your Name]; use Manthan / Webiox and the lead's real details.`;
      return await model.generateContent(prompt);
    });

    const parsed = parseGeminiJsonResponse(result.response.text());
    lead.socials = lead.socials || {};
    lead.socials.callScriptLogCount = callCount;
    if (parsed.leadFacts) lead.socials.leadFacts = cleanExtractedStr(parsed.leadFacts, 1500);
    if (parsed.whatToBuild) lead.socials.whatToBuild = cleanExtractedStr(parsed.whatToBuild, 1500);
    if (parsed.callScriptEnglish) {
      lead.socials.callScriptEnglish = cleanExtractedStr(parsed.callScriptEnglish, 4000);
      lead.socials.callScript = lead.socials.callScript || lead.socials.callScriptEnglish;
    } else if (parsed.callScript) {
      lead.socials.callScript = cleanExtractedStr(parsed.callScript, 4000);
    }
    if (parsed.callScriptGujarati) {
      lead.socials.callScriptGujarati = cleanExtractedStr(parsed.callScriptGujarati, 4000);
    }
    if (parsed.whatsappMessage) {
      lead.socials.whatsappMessage = cleanExtractedStr(parsed.whatsappMessage, 1000);
    }
    if (parsed.whatsappMessageGujarati) {
      lead.socials.whatsappMessageGujarati = cleanExtractedStr(parsed.whatsappMessageGujarati, 1000);
    }

    await lead.save();
    res.json(sanitizeOutput(Lead.formatPlainForRole(lead.toObject(), req.user?.role || 'agent')));
  } catch (err) {
    console.error('[AI-CALLING-KIT] Error:', err.message);
    res.status(err.status === 429 ? 429 : 500).json({ message: 'Failed to generate calling script.' });
  }
});

const PLACEHOLDER_VALUES = new Set([
  'n/a', 'na', 'none', 'null', 'undefined', 'unknown',
  'not available', 'not mentioned', 'not provided', 'not found', '-', '--', 'nil'
]);

function cleanExtractedStr(val, maxLen = 300) {
  if (val === null || val === undefined) return '';
  if (Array.isArray(val)) {
    val = val.map(v => cleanExtractedStr(v, maxLen)).filter(Boolean).join(', ');
  }
  if (typeof val !== 'string') val = String(val);
  const trimmed = val.trim();
  if (!trimmed || PLACEHOLDER_VALUES.has(trimmed.toLowerCase())) return '';
  return trimmed.slice(0, maxLen);
}

function parseGeminiJsonResponse(rawText) {
  if (!rawText || typeof rawText !== 'string') {
    throw new Error('Empty AI response');
  }
  let cleaned = rawText.trim();
  cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();

  let parsed;
  try {
    parsed = JSON.parse(cleaned);
  } catch (_) {
    const firstObj = cleaned.indexOf('{');
    const lastObj = cleaned.lastIndexOf('}');
    const firstArr = cleaned.indexOf('[');
    const lastArr = cleaned.lastIndexOf(']');
    if (firstObj !== -1 && lastObj > firstObj) {
      parsed = JSON.parse(cleaned.slice(firstObj, lastObj + 1));
    } else if (firstArr !== -1 && lastArr > firstArr) {
      parsed = JSON.parse(cleaned.slice(firstArr, lastArr + 1));
    } else {
      throw new Error('Invalid JSON structure in AI response');
    }
  }

  if (Array.isArray(parsed)) {
    parsed = parsed.find(item => item && typeof item === 'object') || {};
  }
  return parsed && typeof parsed === 'object' ? parsed : {};
}

function normalizeExtractedMobile(raw) {
  if (!raw) return '';
  const str = Array.isArray(raw) ? raw.join(', ') : String(raw);
  if (PLACEHOLDER_VALUES.has(str.trim().toLowerCase())) return '';

  const chunks = str.split(/[,;/|\n]+/).map(s => s.trim()).filter(Boolean);
  const cleanedNumbers = [];

  for (const chunk of chunks) {
    const digitsOnly = chunk.replace(/\D/g, '');
    if (digitsOnly.length < 5) continue;
    if (digitsOnly.length === 12 && digitsOnly.startsWith('91')) {
      cleanedNumbers.push(digitsOnly.slice(2));
    } else if (digitsOnly.length === 11 && digitsOnly.startsWith('0')) {
      cleanedNumbers.push(digitsOnly.slice(1));
    } else if (digitsOnly.length >= 10 && digitsOnly.length <= 15) {
      cleanedNumbers.push(digitsOnly.length > 10 && digitsOnly.startsWith('91') ? digitsOnly.slice(-10) : digitsOnly);
    } else {
      const safe = chunk.replace(/[^\d+\-()\s]/g, '').trim();
      if (safe.replace(/\D/g, '').length >= 5) cleanedNumbers.push(safe);
    }
  }

  return Array.from(new Set(cleanedNumbers)).join(', ').slice(0, 50);
}

function isMapsUrl(url) {
  if (!url) return false;
  const lower = url.toLowerCase();
  return (
    lower.includes('google.com/maps') ||
    lower.includes('maps.google.') ||
    lower.includes('maps.app.goo.gl') ||
    lower.includes('goo.gl/maps') ||
    lower.includes('g.page/')
  );
}

function classifyUrlIntoLeadFields(url, target) {
  if (!url || typeof url !== 'string') return;
  const cleanUrl = url.trim().replace(/[),.;]+$/, '');
  const lower = cleanUrl.toLowerCase();
  if (!lower) return;

  if (isMapsUrl(lower)) {
    if (!target.mapsUrl) target.mapsUrl = cleanUrl.slice(0, 500);
  } else if (lower.includes('instagram.com') || lower.includes('instagr.am')) {
    if (!target.socials.instagram) target.socials.instagram = cleanUrl.slice(0, 300);
  } else if (lower.includes('facebook.com') || lower.includes('fb.com') || lower.includes('fb.me')) {
    if (!target.socials.facebook) target.socials.facebook = cleanUrl.slice(0, 300);
  } else if (lower.includes('youtube.com') || lower.includes('youtu.be')) {
    if (!target.socials.youtube) target.socials.youtube = cleanUrl.slice(0, 300);
  } else if (lower.includes('linkedin.com')) {
    if (!target.socials.linkedin) target.socials.linkedin = cleanUrl.slice(0, 300);
  } else if (!lower.includes('wa.me') && !lower.includes('whatsapp.com')) {
    if (!target.website) target.website = cleanUrl.slice(0, 300);
  }
}

function extractLeadHeuristic(text) {
  const result = {
    name: '',
    ownerName: '',
    mobile: '',
    address: '',
    mapsUrl: '',
    website: '',
    city: '',
    businessType: '',
    leadOrigin: '',
    type: '',
    source: '',
    status: '',
    socials: { instagram: '', facebook: '', youtube: '', linkedin: '' }
  };

  if (!text || typeof text !== 'string') return result;

  // 1. Extract all URLs and classify Maps vs Social vs Website
  const urlMatches = text.match(/https?:\/\/[^\s<>"{}|\\^`[\]]+|(?:www\.)[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}[^\s<>"]*/gi) || [];
  for (const rawUrl of urlMatches) {
    const normalizedUrl = rawUrl.startsWith('http') ? rawUrl : `https://${rawUrl}`;
    classifyUrlIntoLeadFields(normalizedUrl, result);
  }

  // 2. Extract phone / mobile numbers
  const phoneMatches = text.match(/(?:(?:\+91|91|0)[\s-]?)?[6-9]\d{4}[\s-]?\d{5}\b|(?:(?:\+91|91|0)[\s-]?)?\d{3,5}[\s-]?\d{6,8}\b/g) || [];
  if (phoneMatches.length > 0) {
    result.mobile = normalizeExtractedMobile(phoneMatches);
  }

  // 3. Extract email
  const emailMatch = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  if (emailMatch) {
    result.socials.emails = emailMatch[0];
  }

  // 4. Labelled line extraction (e.g., "Business Name: ...", "Owner: ...", "City: ...")
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  for (const line of lines) {
    const kv = line.match(/^([A-Za-z\s/]+?)\s*[:\-]\s*(.+)$/);
    if (!kv) continue;
    const key = kv[1].trim().toLowerCase();
    const val = kv[2].trim();
    if (!val) continue;

    if (/(business|company|firm|shop|clinic|studio|store)?\s*name$/.test(key) && !key.includes('owner') && !result.name) {
      result.name = val.slice(0, 100);
    } else if (/owner|director|founder|proprietor|contact\s*person/.test(key) && !result.ownerName) {
      result.ownerName = val.slice(0, 100);
    } else if (/city|location|town/.test(key) && !result.city) {
      result.city = val.slice(0, 100);
    } else if (/address|area|street/.test(key) && !result.address) {
      result.address = val.slice(0, 300);
    } else if (/category|industry|business\s*type|niche|sector/.test(key) && !result.businessType) {
      result.businessType = val.slice(0, 100);
    }
  }

  // 5. Infer common Indian cities if still blank
  if (!result.city) {
    const knownCities = ['Surat', 'Ahmedabad', 'Vadodara', 'Rajkot', 'Mumbai', 'Pune', 'Delhi', 'New Delhi', 'Bengaluru', 'Bangalore', 'Hyderabad', 'Jaipur', 'Indore', 'Chennai', 'Kolkata', 'Navsari', 'Vapi', 'Valsad', 'Bharuch', 'Ankleshwar', 'Bhavnagar', 'Jamnagar', 'Gandhinagar', 'Noida', 'Gurugram'];
    for (const city of knownCities) {
      if (new RegExp(`\\b${city}\\b`, 'i').test(text)) {
        result.city = city;
        break;
      }
    }
  }

  // 6. Fallback Business Name from first meaningful non-URL/non-phone line
  if (!result.name && lines.length > 0) {
    const candidate = lines.find(l =>
      !l.startsWith('http') &&
      !l.startsWith('www.') &&
      !/^[\d+\s\-(),]+$/.test(l) &&
      !/^\d\.\d\s*\(\d+\)/.test(l) &&
      l.length >= 2 &&
      l.length <= 100
    );
    if (candidate) {
      result.name = candidate.replace(/\s*·.*$/, '').trim().slice(0, 100);
    }
  }

  // 7. Hot / Warm / Cold hints
  if (/\bhot\b|urgent|immediately|ready to start/i.test(text)) result.type = 'Hot';
  else if (/\bwarm\b|interested|send detail/i.test(text)) result.type = 'Warm';

  // 8. Lead Came From (leadOrigin) hints
  if (result.mapsUrl || /google maps/i.test(text)) result.leadOrigin = 'Google Maps';
  else if (result.socials.linkedin || /\blinkedin\b/i.test(text)) result.leadOrigin = 'LinkedIn';
  else if (/upwork\.com|\bupwork\b/i.test(text)) result.leadOrigin = 'Upwork';
  else if (/freelancer\.(com|in)|\bfreelancer\b/i.test(text)) result.leadOrigin = 'Freelancer Jobs';
  else if (/instagram ads|sponsored|fb\.me|meta ad/i.test(text)) result.leadOrigin = 'Instagram Ads';
  else if (result.socials.instagram || /\binstagram\b/i.test(text)) result.leadOrigin = 'Instagram Save';
  else if (/gemini/i.test(text)) result.leadOrigin = 'Gemini Automation';

  return result;
}

function normalizeExtractedLead(parsed = {}, fallback = {}) {
  const socialsInput = parsed.socials;
  const normalizedSocials = {
    instagram: fallback.socials?.instagram || '',
    facebook: fallback.socials?.facebook || '',
    youtube: fallback.socials?.youtube || '',
    linkedin: fallback.socials?.linkedin || '',
    emails: fallback.socials?.emails || ''
  };

  const out = {
    name: cleanExtractedStr(parsed.name, 100) || fallback.name || '',
    ownerName: cleanExtractedStr(parsed.ownerName, 100) || fallback.ownerName || '',
    mobile: normalizeExtractedMobile(parsed.mobile) || fallback.mobile || '',
    address: cleanExtractedStr(parsed.address, 300) || fallback.address || '',
    mapsUrl: cleanExtractedStr(parsed.mapsUrl, 500) || fallback.mapsUrl || '',
    website: '',
    city: cleanExtractedStr(parsed.city, 100) || fallback.city || '',
    businessType: cleanExtractedStr(parsed.businessType, 100) || fallback.businessType || '',
    leadOrigin: '',
    type: '',
    source: '',
    status: '',
    socials: normalizedSocials
  };

  if (socialsInput && typeof socialsInput === 'object' && !Array.isArray(socialsInput)) {
    for (const [k, v] of Object.entries(socialsInput)) {
      const lowerKey = k.toLowerCase();
      const val = cleanExtractedStr(v, 300);
      if (!val) continue;
      if (lowerKey.includes('insta')) out.socials.instagram = val;
      else if (lowerKey.includes('face') || lowerKey === 'fb') out.socials.facebook = val;
      else if (lowerKey.includes('you') || lowerKey === 'yt') out.socials.youtube = val;
      else if (lowerKey.includes('link')) out.socials.linkedin = val;
      else if (lowerKey.includes('email')) out.socials.emails = val;
    }
  } else if (Array.isArray(socialsInput)) {
    socialsInput.forEach(item => classifyUrlIntoLeadFields(String(item || ''), out));
  } else if (typeof socialsInput === 'string') {
    classifyUrlIntoLeadFields(socialsInput, out);
  }

  const rawWebsite = cleanExtractedStr(parsed.website, 300);
  if (rawWebsite) {
    classifyUrlIntoLeadFields(rawWebsite, out);
  }
  if (!out.website && fallback.website) {
    out.website = fallback.website;
  }

  // Case-insensitive enum normalization
  const rawType = cleanExtractedStr(parsed.type, 30).toLowerCase();
  if (rawType.includes('hot')) out.type = 'Hot';
  else if (rawType.includes('warm')) out.type = 'Warm';
  else if (rawType.includes('cold')) out.type = 'Cold';
  else if (fallback.type) out.type = fallback.type;

  const rawSource = cleanExtractedStr(parsed.source, 50).toLowerCase();
  if (rawSource.includes('website') && rawSource.includes('crm')) out.source = 'Website+CRM';
  else if (rawSource === 'website') out.source = 'Website';
  else if (rawSource === 'crm') out.source = 'CRM';
  else if (rawSource === 'other') out.source = 'Other';

  const validStatuses = ['New', 'Pending', 'In Process', 'Send Detail', 'Follow-up Letter', 'Contacted', 'Won', 'Lost', 'Permanently Lost'];
  const rawStatus = cleanExtractedStr(parsed.status, 50).toLowerCase();
  const matchedStatus = validStatuses.find(s => s.toLowerCase() === rawStatus);
  if (matchedStatus) out.status = matchedStatus;

  const validOrigins = ['LinkedIn', 'Google Maps', 'Gemini Automation', 'Upwork', 'Freelancer Jobs', 'Screenshot', 'Instagram Ads', 'Instagram Save'];
  const rawOrigin = cleanExtractedStr(parsed.leadOrigin, 100);
  if (rawOrigin) {
    out.leadOrigin = validOrigins.find(o => o.toLowerCase() === rawOrigin.toLowerCase()) || rawOrigin;
  } else if (out.mapsUrl) {
    out.leadOrigin = 'Google Maps';
  } else if (out.socials.linkedin) {
    out.leadOrigin = 'LinkedIn';
  } else if (fallback.leadOrigin) {
    out.leadOrigin = fallback.leadOrigin;
  }

  return out;
}

// AI Extract routes
router.post('/ai-extract', async (req, res) => {
  const { text = '', imageBase64: rawImageBase64, mimeType: rawMimeType } = req.body || {};
  const trimmedText = typeof text === 'string' ? text.trim() : '';

  let imageBase64 = rawImageBase64;
  let mimeType = rawMimeType;
  if (typeof imageBase64 === 'string' && imageBase64.startsWith('data:')) {
    const match = imageBase64.match(/^data:([^;]+);base64,(.+)$/);
    if (match) {
      mimeType = mimeType || match[1];
      imageBase64 = match[2];
    }
  }
  if (imageBase64 && !mimeType) {
    mimeType = 'image/jpeg';
  }

  if (!trimmedText && !imageBase64) {
    return res.status(400).json({ message: 'Text or image input is required' });
  }

  const fallback = extractLeadHeuristic(trimmedText);

  try {
    const result = await callGeminiWithRetry(async genAI => {
      const model = genAI.getGenerativeModel({
        model: 'gemini-2.5-flash',
        generationConfig: { responseMimeType: 'application/json' },
      });

      const prompt = `You are a CRM data extraction assistant. Extract lead information into ONE single JSON object (NOT an array).
Read any attached image (such as a visiting/business card, Google Maps screenshot, Instagram profile, or WhatsApp contact card) AND any raw text below.

Return strictly valid JSON with these keys:
{
  "name": "Business / Company / Brand / Shop name (max 100 chars). If only a person name exists, use it.",
  "ownerName": "Owner, proprietor, doctor, director, or contact person name if mentioned, else empty string",
  "mobile": "Comma-separated phone numbers. For 10-digit Indian mobile numbers strip +91 and spaces (e.g. '9876543210'). Leave empty string if none.",
  "address": "Full street/area/shop address excluding rating/review count, else empty string",
  "city": "Clean city name only (e.g. 'Surat', 'Ahmedabad', 'Mumbai'), else empty string",
  "businessType": "Short business category/niche (e.g. 'Jewellers', 'Dental Clinic', 'Interior Designer'), else empty string",
  "website": "Business website URL if any (do NOT put Google Maps, Instagram, Facebook, YouTube, or LinkedIn links here), else empty string",
  "mapsUrl": "Google Maps URL if present (e.g. maps.app.goo.gl or google.com/maps), else empty string",
  "type": "One of 'Hot', 'Warm', 'Cold' if clearly indicated, else empty string",
  "source": "One of 'Website', 'CRM', 'Website+CRM', 'Other' ONLY if the user specifically mentions what service they asked for, else empty string",
  "leadOrigin": "Where the lead came from: one of 'LinkedIn', 'Google Maps', 'Gemini Automation', 'Upwork', 'Freelancer Jobs', 'Screenshot', 'Instagram Ads', 'Instagram Save' if identifiable from text/image, else empty string",
  "status": "One of 'New', 'Pending', 'In Process', 'Send Detail', 'Follow-up Letter', 'Contacted' if clearly stated, else empty string",
  "socials": {
    "instagram": "Instagram URL or @handle if found, else empty string",
    "facebook": "Facebook URL if found, else empty string",
    "youtube": "YouTube URL if found, else empty string",
    "linkedin": "LinkedIn URL if found, else empty string",
    "emails": "Email address if found, else empty string"
  }
}

Rules:
- Never output 'N/A', 'None', 'Unknown', or 'null'; always use empty string "" when missing.
- Ensure every field value is a string (not array/number).

Raw Text:
"""
${trimmedText.slice(0, 12000)}
"""`;

      const parts = [prompt];
      if (imageBase64 && mimeType) {
        parts.push({ inlineData: { data: imageBase64, mimeType } });
      }
      return await model.generateContent(parts);
    });

    const responseText = result.response.text().trim();
    const parsed = parseGeminiJsonResponse(responseText);
    const normalized = normalizeExtractedLead(parsed, fallback);

    return res.json(sanitizeOutput(normalized));
  } catch (err) {
    console.error('[AI-EXTRACT] Error:', err.message);
    // If text input was provided, return smart heuristic extraction instead of hard-failing
    if (trimmedText && !imageBase64) {
      return res.json(sanitizeOutput({ ...fallback, _fallback: true }));
    }
    const statusCode = err.status === 429 ? 429 : 500;
    return res.status(statusCode).json({
      message: err.message || 'AI Extraction failed. Please check Gemini API keys or image format.',
    });
  }
});

router.post('/ai-extract-log', async (req, res) => {
  const { text = '', imageBase64: rawImageBase64, mimeType: rawMimeType } = req.body || {};
  const trimmedText = typeof text === 'string' ? text.trim() : '';

  let imageBase64 = rawImageBase64;
  let mimeType = rawMimeType;
  if (typeof imageBase64 === 'string' && imageBase64.startsWith('data:')) {
    const match = imageBase64.match(/^data:([^;]+);base64,(.+)$/);
    if (match) {
      mimeType = mimeType || match[1];
      imageBase64 = match[2];
    }
  }
  if (imageBase64 && !mimeType) mimeType = 'image/jpeg';

  if (!trimmedText && !imageBase64) {
    return res.status(400).json({ message: 'Text or image input is required' });
  }

  try {
    const result = await callGeminiWithRetry(async genAI => {
      const model = genAI.getGenerativeModel({
        model: 'gemini-2.5-flash',
        generationConfig: { responseMimeType: 'application/json' },
      });
      const todayLocal = new Date().toLocaleDateString('en-CA');
      const prompt = `Extract a sales call follow-up log into ONE JSON object with keys:
{
  "note": "Clear concise summary of what was discussed",
  "typeAtTime": "One of 'Hot', 'Warm', 'Cold', 'Won', 'Lost' (empty string if unclear)",
  "statusAtTime": "One of 'Pending', 'In Process', 'Send Detail', 'Follow-up Letter', 'Contacted', 'Won', 'Lost' (empty string if unclear)",
  "nextFollowup": "YYYY-MM-DD date if any date/day like today/tomorrow/Monday is mentioned (Today is ${todayLocal}), else empty string",
  "followupTime": "24-hour HH:MM time if any time like '7 pm' -> '19:00' or '10:30 am' -> '10:30' is mentioned, else empty string",
  "followupLabel": "Short label (e.g. '7:00 PM Call', 'Client Meeting', 'Send Quote'), else empty string",
  "followupImportant": true if a meeting, demo, urgent/emergency call, today's call, or specific scheduled call time (e.g. '7 pm today', '10 am meeting') is mentioned, else false,
  "outcome": "Short call outcome label, else empty string"
}
Notes:
"""
${trimmedText.slice(0, 8000)}
"""`;
      const parts = [prompt];
      if (imageBase64 && mimeType) parts.push({ inlineData: { data: imageBase64, mimeType } });
      return await model.generateContent(parts);
    });

    const responseText = result.response.text().trim();
    const parsed = parseGeminiJsonResponse(responseText);
    return res.json(sanitizeOutput(parsed));
  } catch (err) {
    console.error('[AI-EXTRACT-LOG] Error:', err.message);
    if (trimmedText && !imageBase64) {
      const todayIso = new Date().toLocaleDateString('en-CA');
      const tom = new Date();
      tom.setDate(tom.getDate() + 1);
      const tomIso = tom.toLocaleDateString('en-CA');
      const timeMatch = trimmedText.match(/\b(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*(am|pm)\b/i);
      let followupTime = '';
      if (timeMatch) {
        let h = parseInt(timeMatch[1], 10);
        const m = timeMatch[2] || '00';
        const mer = timeMatch[3].toLowerCase();
        if (mer === 'pm' && h < 12) h += 12;
        if (mer === 'am' && h === 12) h = 0;
        followupTime = `${String(h).padStart(2, '0')}:${m}`;
      }
      const nextFollowup = /\btoday\b|\baaj\b|\baaje\b/i.test(trimmedText)
        ? todayIso
        : /\btomorrow\b|\bkal\b|\bkaale\b/i.test(trimmedText)
          ? tomIso
          : (followupTime ? todayIso : '');
      const hasImportant = Boolean(followupTime) || /\b(meeting|meet|demo|urgent|emergency|important|visit|zoom|today)\b/i.test(trimmedText);
      return res.json(sanitizeOutput({
        note: trimmedText.slice(0, 1000),
        typeAtTime: /\bhot\b/i.test(trimmedText) ? 'Hot' : /\bwarm\b/i.test(trimmedText) ? 'Warm' : '',
        statusAtTime: /send detail|brochure|quotation/i.test(trimmedText) ? 'Send Detail' : /lost|not interested/i.test(trimmedText) ? 'Lost' : '',
        nextFollowup,
        followupTime,
        followupLabel: /\bmeeting|meet\b/i.test(trimmedText) ? 'Client Meeting' : (followupTime ? 'Scheduled Call' : ''),
        followupImportant: hasImportant,
        outcome: '',
        _fallback: true
      }));
    }
    return res.status(err.status === 429 ? 429 : 500).json({ message: err.message || 'AI Call Log extraction failed.' });
  }
});

// Auto-clean lead data
router.post('/:id/auto-clean', async (req, res) => {
  try {
    const departmentFilter = getDepartmentFilter(req);
    const lead = await Lead.findOne({ _id: req.params.id, ...departmentFilter });
    if (!lead) return res.status(404).json({ message: 'Lead not found or access denied.' });

    const result = await callGeminiWithRetry(async genAI => {
      const model = genAI.getGenerativeModel({
        model: 'gemini-2.5-flash',
        generationConfig: { responseMimeType: 'application/json' },
      });
      const prompt = `Analyze this lead: Name: "${lead.name || ''}", Address: "${lead.address || ''}".
Extract JSON: { "businessType": "...", "city": "..." }. If city is found from address, return clean city name. If businessType is inferrable from name, return it, else "Business".`;
      return await model.generateContent(prompt);
    });

    const responseText = result.response.text().trim();
    const extractedData = JSON.parse(responseText);

    let updated = false;
    if (!lead.businessType && extractedData.businessType) {
      lead.businessType = extractedData.businessType;
      updated = true;
    }
    if (!lead.city && extractedData.city) {
      lead.city = extractedData.city;
      updated = true;
    }

    if (updated) {
      await lead.save();
    }

    res.json(sanitizeOutput(lead.formatForRole(req.user.role)));
  } catch (err) {
    console.error('[AUTO-CLEAN] Error:', err.message);
    res.status(500).json({ message: err.message });
  }
});

// AI extract social presence using Search Grounding
router.post('/:id/ai-social-extract', async (req, res) => {
  try {
    const departmentFilter = getDepartmentFilter(req);
    const lead = await Lead.findOne({ _id: req.params.id, ...departmentFilter });
    if (!lead) return res.status(404).json({ message: 'Lead not found or access denied.' });

    const result = await callGeminiWithRetry(async genAI => {
      const model = genAI.getGenerativeModel({
        model: 'gemini-2.5-flash',
        tools: [{ googleSearch: {} }],
      });
      const prompt = `Search the web for business: "${lead.name}" located in "${lead.city || lead.address || ''}".
Find official social media handles/links (Instagram, Facebook, YouTube, LinkedIn). Do not guess. If not found, return empty string.
Also find business rating (out of 5), reviews count, Instagram follower count (e.g. "18.9K"), YouTube subscribers, and a 1-sentence pitch summary.
Return ONLY raw JSON: { "instagram": "", "instagramFollowers": "", "facebook": "", "youtube": "", "youtubeSubscribers": "", "linkedin": "", "rating": "", "reviews": "", "summary": "" }`;
      return await model.generateContent(prompt);
    });

    const extractedData = parseGeminiJsonResponse(result.response.text());

    lead.socials = {
      ...(lead.socials ? (lead.socials.toObject ? lead.socials.toObject() : lead.socials) : {}),
      instagram: cleanExtractedStr(extractedData.instagram, 300) || lead.socials?.instagram || '',
      instagramFollowers: cleanExtractedStr(extractedData.instagramFollowers, 50) || lead.socials?.instagramFollowers || '',
      facebook: cleanExtractedStr(extractedData.facebook, 300) || lead.socials?.facebook || '',
      youtube: cleanExtractedStr(extractedData.youtube, 300) || lead.socials?.youtube || '',
      youtubeSubscribers: cleanExtractedStr(extractedData.youtubeSubscribers, 50) || lead.socials?.youtubeSubscribers || '',
      linkedin: cleanExtractedStr(extractedData.linkedin, 300) || lead.socials?.linkedin || '',
      rating: cleanExtractedStr(extractedData.rating, 20) || lead.socials?.rating || '',
      reviews: cleanExtractedStr(extractedData.reviews, 20) || lead.socials?.reviews || '',
      summary: cleanExtractedStr(extractedData.summary, 1000) || lead.socials?.summary || '',
    };

    const updatedLead = await lead.save();
    res.json(sanitizeOutput(updatedLead.formatForRole(req.user.role)));
  } catch (err) {
    console.error('[AI-SOCIAL-EXTRACT] Error:', err.message);
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
