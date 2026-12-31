/**
 * @file bridgeRoutes.js
 * @layer Server-to-Server Bridge / Read-Only Tech Department Pulse for LifeOS
 * @description Exposes strictly scoped, PII-free Tech CRM summary metrics and follow-up
 * alerts to LifeOS using constant-time shared-secret authentication (`X-LifeOS-Key`).
 *
 * Security invariants:
 * - Fails closed (503) if `CRM_BRIDGE_SECRET` is not configured.
 * - Constant-time comparison (`crypto.timingSafeEqual`) against `X-LifeOS-Key`.
 * - Strictly scoped to `{ department: 'tech', isOldData: { $ne: true } }`.
 * - NEVER returns decrypted phone numbers, private emails, or full call transcripts.
 */

const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const Lead = require('../models/Lead');

const CRM_PUBLIC_BASE = (process.env.CRM_PUBLIC_URL || 'https://leads.webiox.tech').replace(/\/+$/, '');

// Constant-time bridge auth middleware (independent of browser session cookies)
const verifyBridgeSecret = (req, res, next) => {
  const expected = (process.env.CRM_BRIDGE_SECRET || '').trim();
  if (!expected || expected.length < 16) {
    return res.status(503).json({
      success: false,
      message: 'CRM Bridge is not configured. Set CRM_BRIDGE_SECRET (16+ chars) on the server.',
    });
  }

  const provided = String(req.headers['x-lifeos-key'] || '').trim();
  if (!provided) {
    return res.status(401).json({ success: false, message: 'Missing bridge key.' });
  }

  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(403).json({ success: false, message: 'Invalid bridge key.' });
  }

  next();
};

// IST date helpers (UTC+5:30) so "Today" matches Indian business hours even on UTC serverless
const getIstDateKey = (input = new Date()) => {
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return '';
  const ist = new Date(d.getTime() + 5.5 * 60 * 60 * 1000);
  return ist.toISOString().slice(0, 10);
};

const addDaysToKey = (dateKey, days) => {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
};

router.use(verifyBridgeSecret);

// 1. Health / connectivity ping
router.get('/health', async (req, res) => {
  try {
    const techCount = await Lead.countDocuments({
      department: 'tech',
      isOldData: { $ne: true },
    });
    res.json({
      ok: true,
      department: 'tech',
      techLeadCount: techCount,
      serverTime: new Date().toISOString(),
    });
  } catch (err) {
    res.status(500).json({ ok: false, message: err.message });
  }
});

// 2. Read-only Tech Department summary (PII-free)
router.get('/summary', async (req, res) => {
  try {
    const leads = await Lead.find({
      department: 'tech',
      isOldData: { $ne: true },
    })
      .select('name businessType city type status followupDate followupTime followupLabel followupImportant whatsappSent whatsappSentAt callLogs.date callLogs.outcome updatedAt createdAt')
      .lean();

    const todayKey = getIstDateKey(new Date());
    const sevenDaysAgoKey = addDaysToKey(todayKey, -6);
    const sevenDaysAheadKey = addDaysToKey(todayKey, 7);

    let hot = 0;
    let warm = 0;
    let cold = 0;
    let won = 0;
    let lost = 0;
    let dueToday = 0;
    let overdue = 0;
    let upcoming7d = 0;
    let callsToday = 0;
    let callsLast7d = 0;
    let whatsappSentToday = 0;
    let newLast7d = 0;

    const followUps = [];
    const recentWins = [];

    for (const l of leads) {
      const leadType = String(l.type || 'Cold');
      if (leadType === 'Hot') hot += 1;
      else if (leadType === 'Warm') warm += 1;
      else if (leadType === 'Won') won += 1;
      else if (leadType === 'Lost') lost += 1;
      else cold += 1;

      const createdKey = getIstDateKey(l.createdAt);
      if (createdKey >= sevenDaysAgoKey) newLast7d += 1;

      if (l.whatsappSent && l.whatsappSentAt && getIstDateKey(l.whatsappSentAt) === todayKey) {
        whatsappSentToday += 1;
      }

      if (Array.isArray(l.callLogs)) {
        for (const log of l.callLogs) {
          const logKey = getIstDateKey(log?.date);
          if (!logKey) continue;
          if (logKey === todayKey) callsToday += 1;
          if (logKey >= sevenDaysAgoKey && logKey <= todayKey) callsLast7d += 1;
        }
      }

      const isClosed = leadType === 'Won' || leadType === 'Lost';
      if (leadType === 'Won') {
        recentWins.push({
          id: String(l._id),
          name: l.name,
          city: l.city || '',
          businessType: l.businessType || '',
          updatedAt: l.updatedAt || l.createdAt,
          crmUrl: `${CRM_PUBLIC_BASE}/leads/${l._id}`,
        });
      }

      if (!isClosed && l.followupDate) {
        const fKey = getIstDateKey(l.followupDate);
        if (fKey) {
          const isOverdue = fKey < todayKey;
          const isDueToday = fKey === todayKey;
          const isUpcoming = fKey > todayKey && fKey <= sevenDaysAheadKey;

          if (isOverdue) overdue += 1;
          else if (isDueToday) dueToday += 1;
          else if (isUpcoming) upcoming7d += 1;

          if (isOverdue || isDueToday || isUpcoming) {
            followUps.push({
              id: String(l._id),
              name: l.name,
              businessType: l.businessType || '',
              city: l.city || '',
              type: leadType,
              status: l.status || 'Pending',
              followupDate: fKey,
              followupTime: l.followupTime || '',
              followupLabel: l.followupLabel || '',
              followupImportant: Boolean(l.followupImportant),
              isOverdue,
              isDueToday,
              crmUrl: `${CRM_PUBLIC_BASE}/leads/${l._id}`,
            });
          }
        }
      }
    }

    // Prioritize: overdue first -> important -> earliest date/time
    followUps.sort((a, b) => {
      if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1;
      if (a.isDueToday !== b.isDueToday) return a.isDueToday ? -1 : 1;
      if (a.followupImportant !== b.followupImportant) return a.followupImportant ? -1 : 1;
      if (a.followupDate !== b.followupDate) return a.followupDate.localeCompare(b.followupDate);
      return (a.followupTime || '99:99').localeCompare(b.followupTime || '99:99');
    });

    recentWins.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));

    res.json({
      department: 'tech',
      todayKey,
      crmBaseUrl: CRM_PUBLIC_BASE,
      syncedAt: new Date().toISOString(),
      counts: {
        total: leads.length,
        activePipeline: hot + warm + cold,
        hot,
        warm,
        cold,
        won,
        lost,
        newLast7d,
        overdue,
        dueToday,
        upcoming7d,
        whatsappSentToday,
      },
      calls: {
        today: callsToday,
        last7d: callsLast7d,
      },
      followUps: followUps.slice(0, 15),
      recentWins: recentWins.slice(0, 5),
    });
  } catch (err) {
    console.error('[CRM-BRIDGE] summary error:', err.message);
    res.status(500).json({ success: false, message: 'Failed to generate tech CRM summary.' });
  }
});

// 3. All currently active IMPORTANT Tech meetings (used by LifeOS 1-click Sync Meetings)
router.get('/important-meetings', async (req, res) => {
  try {
    const leads = await Lead.find({
      department: 'tech',
      isOldData: { $ne: true },
      followupImportant: true,
      followupDate: { $ne: null },
      type: { $nin: ['Won', 'Lost'] },
    })
      .select('name businessType city type status followupDate followupTime followupLabel followupImportant')
      .sort({ followupDate: 1 })
      .lean();

    const meetings = leads.map((l) => ({
      crmLeadId: String(l._id),
      name: l.name,
      businessType: l.businessType || '',
      city: l.city || '',
      type: l.type || 'Warm',
      status: l.status || 'Pending',
      followupDate: getIstDateKey(l.followupDate),
      followupTime: l.followupTime || '',
      followupLabel: l.followupLabel || '',
      followupImportant: true,
      crmUrl: `${CRM_PUBLIC_BASE}/leads/${l._id}`,
    }));

    res.json({ department: 'tech', count: meetings.length, meetings });
  } catch (err) {
    console.error('[CRM-BRIDGE] important-meetings error:', err.message);
    res.status(500).json({ success: false, message: 'Failed to fetch important meetings.' });
  }
});

module.exports = router;
