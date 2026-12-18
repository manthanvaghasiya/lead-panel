const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const Settings = require('../models/Settings');

// Get global settings (never returns hashed PIN)
router.get('/', async (req, res) => {
  try {
    let settings = await Settings.findOne().select('+accessPinHash');
    if (!settings) {
      settings = await Settings.create({ geminiApiKeys: [] });
    }
    const obj = settings.toObject();
    const hasAccessPin = Boolean(obj.accessPinHash);
    delete obj.accessPinHash;
    res.json({ ...obj, hasAccessPin });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Update global settings (Gemini keys + Admin-only 6-digit Access PIN)
router.put('/', async (req, res) => {
  try {
    const { geminiApiKeys, newAccessPin } = req.body;
    let settings = await Settings.findOne().select('+accessPinHash');

    if (!settings) {
      settings = new Settings({ geminiApiKeys: geminiApiKeys || [] });
    } else if (geminiApiKeys !== undefined) {
      settings.geminiApiKeys = geminiApiKeys;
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
    const obj = settings.toObject();
    const hasAccessPin = Boolean(obj.accessPinHash);
    delete obj.accessPinHash;
    res.json({ ...obj, hasAccessPin });
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

module.exports = router;
