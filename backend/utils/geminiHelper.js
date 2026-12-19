const { GoogleGenerativeAI } = require('@google/generative-ai');
const Settings = require('../models/Settings');

const SETTINGS_CACHE_TTL_MS = 15000;
let cachedSettingsSnapshot = null;
let cachedSettingsAt = 0;

function invalidateGeminiSettingsCache() {
  cachedSettingsSnapshot = null;
  cachedSettingsAt = 0;
}

async function getCachedSettingsDoc() {
  if (cachedSettingsSnapshot && Date.now() - cachedSettingsAt < SETTINGS_CACHE_TTL_MS) {
    return cachedSettingsSnapshot;
  }
  let settings = await Settings.findOne().lean();
  if (!settings) {
    const created = await Settings.create({ geminiApiKeys: [], geminiKeyStates: [] });
    settings = created.toObject();
  }
  cachedSettingsSnapshot = settings;
  cachedSettingsAt = Date.now();
  return settings;
}

async function getGeminiKeysWithStates() {
  const settings = await getCachedSettingsDoc();

  const keySet = new Set();
  if (settings.geminiApiKeys && settings.geminiApiKeys.length > 0) {
    settings.geminiApiKeys.forEach((k) => {
      if (k && k.trim().length > 0) keySet.add(k.trim());
    });
  }
  if (process.env.GEMINI_API_KEY) {
    process.env.GEMINI_API_KEY.split(',').forEach((k) => {
      if (k && k.trim().length > 0) keySet.add(k.trim());
    });
  }
  const rawKeys = Array.from(keySet);
  if (rawKeys.length === 0) return { settings, validKeys: [] };

  const statesByKey = new Map();
  if (settings.geminiKeyStates) {
    settings.geminiKeyStates.forEach((st) => statesByKey.set(st.key, st));
  }

  const validKeys = [];
  const missingStateEntries = [];
  const now = new Date();

  for (const key of rawKeys) {
    let state = statesByKey.get(key);
    if (!state) {
      state = { key, isInvalid: false, exhaustedUntil: null, lastUsed: null };
      missingStateEntries.push(state);
    }

    if (state.isInvalid) continue;
    if (state.exhaustedUntil && new Date(state.exhaustedUntil) > now) continue;

    validKeys.push({ key, state });
  }

  if (missingStateEntries.length > 0) {
    Settings.updateOne(
      { _id: settings._id },
      { $push: { geminiKeyStates: { $each: missingStateEntries } } }
    ).catch((err) => console.warn('[GEMINI] Non-fatal key state sync error:', err.message));
  }

  // LRU order: use least-recently-used valid key first
  validKeys.sort((a, b) => {
    const timeA = a.state.lastUsed ? new Date(a.state.lastUsed).getTime() : 0;
    const timeB = b.state.lastUsed ? new Date(b.state.lastUsed).getTime() : 0;
    return timeA - timeB;
  });

  return { settings, validKeys };
}

function updateKeyStateNonBlocking(settingsId, key, updates) {
  const setObj = {};
  if (updates.isInvalid !== undefined) setObj['geminiKeyStates.$.isInvalid'] = updates.isInvalid;
  if (updates.exhaustedUntil !== undefined) setObj['geminiKeyStates.$.exhaustedUntil'] = updates.exhaustedUntil;
  if (updates.lastUsed !== undefined) setObj['geminiKeyStates.$.lastUsed'] = updates.lastUsed;

  // Update in-memory snapshot immediately
  if (cachedSettingsSnapshot?.geminiKeyStates) {
    const st = cachedSettingsSnapshot.geminiKeyStates.find((s) => s.key === key);
    if (st) Object.assign(st, updates);
  }

  Settings.updateOne(
    { _id: settingsId, 'geminiKeyStates.key': key },
    { $set: setObj }
  ).catch((err) => console.warn('[GEMINI] Non-fatal key state save error:', err.message));
}

async function executeWithRotation(actionFn) {
  const { settings, validKeys } = await getGeminiKeysWithStates();

  if (validKeys.length === 0) {
    const error = new Error('All configured Gemini API keys are currently exhausted or invalid. Please wait a minute or add new keys.');
    error.status = 429;
    throw error;
  }

  let lastError;
  const candidates = validKeys.slice(0, 4);

  for (const keyObj of candidates) {
    const { key } = keyObj;

    try {
      // Update LRU timestamp non-blocking without adding artificial 2-second sleep
      updateKeyStateNonBlocking(settings._id, key, { lastUsed: new Date() });

      const genAI = new GoogleGenerativeAI(key);
      const result = await actionFn(genAI);
      return result;
    } catch (error) {
      console.warn(`Gemini API key ending in ${key.slice(-4)} failed:`, error.message);
      lastError = error;

      const errMessage = (error.message || '').toLowerCase();

      if (errMessage.includes('api key not valid') || errMessage.includes('invalid api key') || errMessage.includes('api_key_invalid')) {
        updateKeyStateNonBlocking(settings._id, key, { isInvalid: true });
      } else if (errMessage.includes('429') || errMessage.includes('quota') || errMessage.includes('exhausted') || errMessage.includes('resource_exhausted')) {
        updateKeyStateNonBlocking(settings._id, key, { exhaustedUntil: new Date(Date.now() + 60000) });
      } else if (errMessage.includes('unable to process input image') || errMessage.includes('invalid argument')) {
        break;
      }
    }
  }

  const finalError = new Error(`All available keys failed. Last error: ${lastError ? lastError.message : 'Unknown'}`);
  finalError.status = lastError ? (lastError.status || 500) : 500;
  throw finalError;
}

function callGeminiWithRetry(actionFn) {
  return executeWithRotation(actionFn);
}

module.exports = {
  callGeminiWithRetry,
  getCachedSettingsDoc,
  invalidateGeminiSettingsCache,
};
