const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const Settings = require('../models/Settings');
const { DEFAULT_PORTFOLIO_LIBRARY } = require('../utils/portfolioConfig');
const { invalidateGeminiSettingsCache } = require('../utils/geminiHelper');

// Get global settings (never returns hashed PIN)
router.get('/', async (req, res) => {
  try {
    let settings = await Settings.findOne().select('+accessPinHash');
    if (!settings) {
      settings = await Settings.create({
        geminiApiKeys: [],
        portfolioLibrary: DEFAULT_PORTFOLIO_LIBRARY,
      });
    } else if (!settings.portfolioLibrary?.categories?.length) {
      settings.portfolioLibrary = DEFAULT_PORTFOLIO_LIBRARY;
      await settings.save();
    }
    const obj = settings.toObject();
    const hasAccessPin = Boolean(obj.accessPinHash);
    delete obj.accessPinHash;
    res.json({ ...obj, hasAccessPin });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Fast lightweight endpoint for Laptop <-> Mobile Call Handoff & Mobile presence heartbeat
router.get('/remote-call', async (req, res) => {
  try {
    const role = String(req.query?.role || '').toLowerCase();
    let doc;
    if (role === 'mobile') {
      doc = await Settings.findOneAndUpdate(
        {},
        { $set: { mobileLastSeen: new Date() } },
        { upsert: true, returnDocument: 'after' }
      ).select('activeCallDevice remoteCall mobileLastSeen').lean();
    } else {
      doc = await Settings.findOne().select('activeCallDevice remoteCall mobileLastSeen').lean();
    }
    const rc = doc?.remoteCall;
    const isFresh = Boolean(rc?.callId && rc?.createdAt && (Date.now() - new Date(rc.createdAt).getTime() < 180000));
    const mobileOnline = Boolean(doc?.mobileLastSeen && (Date.now() - new Date(doc.mobileLastSeen).getTime() < 20000));
    res.json({
      activeCallDevice: doc?.activeCallDevice || 'laptop',
      remoteCall: isFresh ? rc : null,
      mobileOnline,
      mobileLastSeen: doc?.mobileLastSeen || null,
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.post('/remote-call', async (req, res) => {
  try {
    const phone = String(req.body?.phone || '').trim().slice(0, 30);
    const leadName = String(req.body?.leadName || '').trim().slice(0, 150);
    const leadId = String(req.body?.leadId || '').trim().slice(0, 64);
    const targetDevice = req.body?.targetDevice === 'laptop' ? 'laptop' : 'mobile';

    if (!phone) {
      return res.status(400).json({ message: 'Phone number is required.' });
    }

    const callId = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const remoteCall = {
      callId,
      phone,
      leadName,
      leadId,
      targetDevice,
      createdAt: new Date(),
    };

    const doc = await Settings.findOneAndUpdate(
      {},
      { $set: { remoteCall } },
      { upsert: true, returnDocument: 'after' }
    ).select('mobileLastSeen').lean();

    const mobileOnline = Boolean(doc?.mobileLastSeen && (Date.now() - new Date(doc.mobileLastSeen).getTime() < 20000));
    res.json({ success: true, remoteCall, mobileOnline });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.delete('/remote-call', async (req, res) => {
  try {
    const callId = String(req.query?.callId || req.body?.callId || '').trim();
    const filter = callId ? { 'remoteCall.callId': callId } : {};
    await Settings.updateOne(filter, { $set: { remoteCall: null } });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Update global settings (Gemini keys + Portfolio Library + Active Call Device + Admin-only 6-digit Access PIN)
router.put('/', async (req, res) => {
  try {
    const { geminiApiKeys, newAccessPin, portfolioLibrary, activeCallDevice } = req.body;
    let settings = await Settings.findOne().select('+accessPinHash');

    if (!settings) {
      settings = new Settings({
        geminiApiKeys: geminiApiKeys || [],
        activeCallDevice: activeCallDevice === 'mobile' ? 'mobile' : 'laptop',
        portfolioLibrary: portfolioLibrary || DEFAULT_PORTFOLIO_LIBRARY,
      });
    } else {
      if (activeCallDevice === 'laptop' || activeCallDevice === 'mobile') {
        settings.activeCallDevice = activeCallDevice;
      }
      if (geminiApiKeys !== undefined) {
        settings.geminiApiKeys = geminiApiKeys;
      }
      if (portfolioLibrary && typeof portfolioLibrary === 'object') {
        settings.portfolioLibrary = {
          agencyUrl: String(portfolioLibrary.agencyUrl || DEFAULT_PORTFOLIO_LIBRARY.agencyUrl).trim(),
          portfolioUrl: String(portfolioLibrary.portfolioUrl || DEFAULT_PORTFOLIO_LIBRARY.portfolioUrl).trim(),
          categories: Array.isArray(portfolioLibrary.categories)
            ? portfolioLibrary.categories.map((cat) => ({
                key: String(cat.key || 'custom').trim().slice(0, 50),
                label: String(cat.label || 'Custom Category').trim().slice(0, 100),
                keywords: Array.isArray(cat.keywords)
                  ? cat.keywords.map((k) => String(k).trim()).filter(Boolean).slice(0, 30)
                  : String(cat.keywords || '').split(',').map((k) => k.trim()).filter(Boolean).slice(0, 30),
                links: Array.isArray(cat.links)
                  ? cat.links
                      .filter((l) => l && l.url && String(l.url).trim())
                      .map((l) => ({
                        title: String(l.title || l.url).trim().slice(0, 100),
                        url: String(l.url).trim().slice(0, 300),
                        isOwn: Boolean(l.isOwn),
                      }))
                  : [],
              }))
            : DEFAULT_PORTFOLIO_LIBRARY.categories,
        };
      }
    }

    if (newAccessPin !== undefined && String(newAccessPin).trim() !== '') {
      if (req.user?.role !== 'admin') {
        return res.status(403).json({ message: 'Only Master Admin can update the Access PIN.' });
      }
      const cleanPin = String(newAccessPin).trim();
      if (!/^\d{6}$/.test(cleanPin)) {
        return res.status(400).json({ message: 'Access PIN must be exactly 6 numeric digits.' });
      }
      settings.accessPinHash = await bcrypt.hash(cleanPin, 10);
    }

    await settings.save();
    invalidateGeminiSettingsCache();
    const obj = settings.toObject();
    const hasAccessPin = Boolean(obj.accessPinHash);
    delete obj.accessPinHash;
    res.json({ ...obj, hasAccessPin });
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

module.exports = router;
