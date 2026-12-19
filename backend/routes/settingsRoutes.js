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

// Update global settings (Gemini keys + Portfolio Library + Admin-only 6-digit Access PIN)
router.put('/', async (req, res) => {
  try {
    const { geminiApiKeys, newAccessPin, portfolioLibrary } = req.body;
    let settings = await Settings.findOne().select('+accessPinHash');

    if (!settings) {
      settings = new Settings({
        geminiApiKeys: geminiApiKeys || [],
        portfolioLibrary: portfolioLibrary || DEFAULT_PORTFOLIO_LIBRARY,
      });
    } else {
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
