const mongoose = require('mongoose');
const { DEFAULT_PORTFOLIO_LIBRARY } = require('../utils/portfolioConfig');

const portfolioLinkItemSchema = new mongoose.Schema({
  title: { type: String, trim: true, maxlength: 100 },
  url: { type: String, trim: true, maxlength: 300 },
  isOwn: { type: Boolean, default: true },
}, { _id: false });

const portfolioCategorySchema = new mongoose.Schema({
  key: { type: String, trim: true, maxlength: 50 },
  label: { type: String, trim: true, maxlength: 100 },
  keywords: [{ type: String, trim: true, maxlength: 50 }],
  links: [portfolioLinkItemSchema],
}, { _id: false });

const settingsSchema = new mongoose.Schema({
  geminiApiKeys: [{ type: String }],
  geminiKeyStates: [{
    key: { type: String, required: true },
    exhaustedUntil: { type: Date, default: null },
    isInvalid: { type: Boolean, default: false },
    lastUsed: { type: Date, default: null }
  }],
  accessPinHash: { type: String, select: false, default: '' },
  activeCallDevice: { type: String, enum: ['laptop', 'mobile'], default: 'laptop' },
  mobileLastSeen: { type: Date, default: null },
  remoteCall: {
    callId: { type: String, trim: true, default: '' },
    phone: { type: String, trim: true, default: '' },
    leadName: { type: String, trim: true, maxlength: 150, default: '' },
    leadId: { type: String, trim: true, maxlength: 64, default: '' },
    targetDevice: { type: String, enum: ['laptop', 'mobile'], default: 'mobile' },
    createdAt: { type: Date, default: null },
  },
  portfolioLibrary: {
    agencyUrl: { type: String, trim: true, default: DEFAULT_PORTFOLIO_LIBRARY.agencyUrl },
    portfolioUrl: { type: String, trim: true, default: DEFAULT_PORTFOLIO_LIBRARY.portfolioUrl },
    categories: { type: [portfolioCategorySchema], default: () => DEFAULT_PORTFOLIO_LIBRARY.categories },
  }
}, { timestamps: true });

module.exports = mongoose.model('Settings', settingsSchema);
