import axios from 'axios';
import { Capacitor } from '@capacitor/core';
import { setCachedPortfolioLibrary } from '../utils/portfolioLibrary';

const getBaseURL = () => {
  if (import.meta.env.VITE_API_URL) {
    return import.meta.env.VITE_API_URL.replace(/\/+$/, '');
  }
  try {
    if (Capacitor?.isNativePlatform?.()) {
      return 'https://leads.webiox.tech/api';
    }
  } catch {
    // ignore Capacitor check outside native runtime
  }
  return import.meta.env.DEV ? 'http://localhost:5000/api' : '/api';
};

const apiClient = axios.create({
  baseURL: getBaseURL(),
  withCredentials: true, // Sends HttpOnly SameSite=Strict session cookies securely
  headers: {
    'Content-Type': 'application/json'
  }
});

// =========================================================================
// Client-Side Stale-While-Revalidate Cache (Scoped to active auth token)
// =========================================================================
const LEADS_CACHE_KEY_PREFIX = 'webiox_leads_cache_v1_';
const LEADS_PERSIST_KEY_PREFIX = 'webiox_leads_persist_v1_';
const LEADS_FRESH_TTL_MS = 120000;
const LEAD_DETAIL_FRESH_TTL_MS = 90000;
let memoryLeadsCache = { scope: null, data: null, updatedAt: 0 };
const leadByIdCache = new Map();
const leadByIdFetchedAt = new Map();
let inFlightLeadsReq = null;
const inFlightLeadById = new Map();

function getTokenScope() {
  const token = localStorage.getItem('token') || 'cookie';
  return token.slice(-16);
}

export function clearApiCaches() {
  memoryLeadsCache = { scope: null, data: null, updatedAt: 0 };
  leadByIdCache.clear();
  leadByIdFetchedAt.clear();
  inFlightLeadsReq = null;
  inFlightLeadById.clear();
  try {
    Object.keys(sessionStorage).forEach(k => {
      if (k.startsWith(LEADS_CACHE_KEY_PREFIX)) sessionStorage.removeItem(k);
    });
    Object.keys(localStorage).forEach(k => {
      if (k.startsWith(LEADS_PERSIST_KEY_PREFIX)) localStorage.removeItem(k);
    });
  } catch { /* ignore storage restrictions */ }
}

export function getCachedLeads() {
  const scope = getTokenScope();
  if (memoryLeadsCache.scope === scope && Array.isArray(memoryLeadsCache.data)) {
    return memoryLeadsCache.data;
  }
  try {
    const raw = sessionStorage.getItem(LEADS_CACHE_KEY_PREFIX + scope);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed?.data)) {
        memoryLeadsCache = { scope, data: parsed.data, updatedAt: parsed.updatedAt || Date.now() };
        return parsed.data;
      }
    }
    const persistRaw = localStorage.getItem(LEADS_PERSIST_KEY_PREFIX + scope);
    if (persistRaw) {
      const parsed = JSON.parse(persistRaw);
      if (Array.isArray(parsed?.data) && Date.now() - (parsed.updatedAt || 0) < 24 * 60 * 60 * 1000) {
        memoryLeadsCache = { scope, data: parsed.data, updatedAt: parsed.updatedAt || 0 };
        return parsed.data;
      }
    }
  } catch { /* ignore parse errors */ }
  return null;
}

export function setCachedLeads(leadsArray) {
  if (!Array.isArray(leadsArray)) return;
  const scope = getTokenScope();
  const now = Date.now();
  memoryLeadsCache = { scope, data: leadsArray, updatedAt: now };
  try {
    // Keep snapshots bounded so large multi-thousand datasets never exceed storage quota
    if (leadsArray.length <= 1500) {
      const serialized = JSON.stringify({ updatedAt: now, data: leadsArray });
      sessionStorage.setItem(LEADS_CACHE_KEY_PREFIX + scope, serialized);
      if (serialized.length < 3500000) {
        localStorage.setItem(LEADS_PERSIST_KEY_PREFIX + scope, serialized);
      }
    }
  } catch { /* ignore quota errors */ }
}

function patchLeadInCache(updatedLead) {
  if (!updatedLead || !updatedLead._id) return;
  const key = `${getTokenScope()}:${updatedLead._id}`;
  const existing = leadByIdCache.get(key);
  const merged = existing?._fullLoaded
    ? {
      ...existing,
      ...updatedLead,
      socials: { ...(existing.socials || {}), ...(updatedLead.socials || {}) },
      _fullLoaded: Boolean(updatedLead._fullLoaded ?? existing._fullLoaded),
    }
    : updatedLead;
  leadByIdCache.set(key, merged);
  leadByIdFetchedAt.set(key, Date.now());
  const current = getCachedLeads();
  if (!current) return;
  const idx = current.findIndex(l => l._id === updatedLead._id);
  if (idx !== -1) {
    const next = [...current];
    next[idx] = merged;
    setCachedLeads(next);
  }
}

function prependLeadInCache(newLead) {
  if (!newLead || !newLead._id) return;
  const key = `${getTokenScope()}:${newLead._id}`;
  leadByIdCache.set(key, newLead);
  leadByIdFetchedAt.set(key, Date.now());
  const current = getCachedLeads();
  if (!current) return;
  setCachedLeads([newLead, ...current.filter(l => l._id !== newLead._id)]);
}

function removeLeadFromCache(leadId) {
  if (!leadId) return;
  const key = `${getTokenScope()}:${leadId}`;
  leadByIdCache.delete(key);
  leadByIdFetchedAt.delete(key);
  const current = getCachedLeads();
  if (!current) return;
  setCachedLeads(current.filter(l => l._id !== leadId));
}

export function getCachedLeadById(id) {
  if (!id) return null;
  const scope = getTokenScope();
  const hit = leadByIdCache.get(`${scope}:${id}`);
  if (hit) return hit;
  const list = getCachedLeads();
  if (Array.isArray(list)) {
    const match = list.find(l => l._id === id || l.id === id);
    if (match) {
      leadByIdCache.set(`${scope}:${id}`, match);
      return match;
    }
  }
  return null;
}

apiClient.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

apiClient.interceptors.response.use(
  (response) => {
    // If an API route fell back to SPA index.html, reject instead of returning raw HTML
    const contentType = response.headers?.['content-type'] || '';
    if (
      typeof response.data === 'string' &&
      (contentType.includes('text/html') || response.data.trim().startsWith('<!doctype html') || response.data.trim().startsWith('<html'))
    ) {
      const err = new Error(`API endpoint ${response.config.url} returned HTML instead of JSON. Check API baseURL or deployment routing.`);
      err.response = response;
      return Promise.reject(err);
    }
    return response;
  },
  (error) => {
    if (error.response?.status === 401) {
      clearApiCaches();
      if (typeof window !== 'undefined' && window.location.pathname !== '/login') {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        window.location.href = '/login';
      }
    }
    console.error('API Client Error Response Data:', error.response?.data || error.message);
    return Promise.reject(error);
  }
);


export const getLeads = ({ force = false, full = false } = {}) => {
  const scope = getTokenScope();
  const cached = getCachedLeads();
  if (
    !force &&
    !full &&
    Array.isArray(cached) &&
    memoryLeadsCache.scope === scope &&
    Date.now() - (memoryLeadsCache.updatedAt || 0) < LEADS_FRESH_TTL_MS
  ) {
    return Promise.resolve({ data: cached, fromCache: true });
  }
  if (!full && inFlightLeadsReq && inFlightLeadsReq.scope === scope) {
    return inFlightLeadsReq.promise;
  }
  const url = full ? '/leads' : '/leads?lite=1';
  const promise = apiClient.get(url).then((res) => {
    const list = Array.isArray(res.data) ? res.data : (res.data?.leads || []);
    if (!full) {
      setCachedLeads(list);
    }
    return res;
  }).finally(() => {
    if (!full && inFlightLeadsReq?.scope === scope) {
      inFlightLeadsReq = null;
    }
  });
  if (!full) {
    inFlightLeadsReq = { scope, promise };
  }
  return promise;
};

export const getLead = (id, { force = false } = {}) => {
  const scope = getTokenScope();
  const cacheKey = `${scope}:${id}`;
  const cached = leadByIdCache.get(cacheKey);
  const lastFetched = leadByIdFetchedAt.get(cacheKey) || 0;
  if (!force && cached?._fullLoaded && Date.now() - lastFetched < LEAD_DETAIL_FRESH_TTL_MS) {
    return Promise.resolve({ data: cached, fromCache: true });
  }
  if (inFlightLeadById.has(cacheKey)) {
    return inFlightLeadById.get(cacheKey);
  }
  const promise = apiClient.get(`/leads/${id}`).then((res) => {
    if (res.data?._id) {
      const fullLead = { ...res.data, _fullLoaded: true };
      res.data = fullLead;
      leadByIdCache.set(cacheKey, fullLead);
      leadByIdFetchedAt.set(cacheKey, Date.now());
      patchLeadInCache(fullLead);
    }
    return res;
  }).finally(() => {
    inFlightLeadById.delete(cacheKey);
  });
  inFlightLeadById.set(cacheKey, promise);
  return promise;
};

export const prefetchLeadById = (id) => {
  if (!id) return;
  getLead(id).catch(() => { });
};

export const createLead = async (data) => {
  const res = await apiClient.post('/leads', data);
  prependLeadInCache(res.data);
  return res;
};

export const bulkImportLeads = async (data) => {
  const res = await apiClient.post('/leads/bulk-import', data);
  clearApiCaches();
  return res;
};

export const updateLead = async (id, data) => {
  const res = await apiClient.patch(`/leads/${id}`, data);
  patchLeadInCache(res.data);
  return res;
};

export const addCallLog = async (id, data) => {
  const res = await apiClient.post(`/leads/${id}/call-logs`, data);
  patchLeadInCache(res.data);
  return res;
};

export const updateCallLog = async (id, logId, data) => {
  const res = await apiClient.put(`/leads/${id}/call-logs/${logId}`, data);
  patchLeadInCache(res.data);
  return res;
};

export const deleteCallLog = async (id, logId) => {
  const res = await apiClient.delete(`/leads/${id}/call-logs/${logId}`);
  patchLeadInCache(res.data);
  return res;
};

export const bulkActionLeads = async (payload) => {
  const res = await apiClient.post('/leads/bulk-action', payload);
  clearApiCaches();
  return res;
};

export const getLeadAiInsight = (id, refresh = false) =>
  apiClient.get(`/leads/${id}/ai-insight${refresh ? '?refresh=true' : ''}`);

export const generateLeadAiReply = (id, clientReply) =>
  apiClient.post(`/leads/${id}/ai-reply`, { clientReply });

export const generateCallFollowupWhatsApp = (
  id,
  callDiscussion = '',
  selectedTopics = [],
  customLinks = [],
  extraOptions = {}
) =>
  apiClient.post(`/leads/${id}/ai-whatsapp-from-call`, {
    callDiscussion,
    selectedTopics,
    customLinks,
    ...(extraOptions && typeof extraOptions === 'object' ? extraOptions : {}),
  });

export const generateLeadCallingKit = async (id) => {
  const res = await apiClient.post(`/leads/${id}/ai-calling-kit`);
  if (res.data?._id) patchLeadInCache(res.data);
  return res;
};

export const autoCleanLead = async (id) => {
  const res = await apiClient.post(`/leads/${id}/auto-clean`);
  patchLeadInCache(res.data);
  return res;
};

export const extractSocialProfiles = async (id) => {
  const res = await apiClient.post(`/leads/${id}/ai-social-extract`);
  patchLeadInCache(res.data);
  return res;
};

export const extractLeadFromText = (text, imageBase64, mimeType) => apiClient.post('/leads/ai-extract', { text, imageBase64, mimeType });
export const extractLogFromText = (text, imageBase64, mimeType) => apiClient.post('/leads/ai-extract-log', { text, imageBase64, mimeType });

export const deleteLead = async (id) => {
  const res = await apiClient.delete(`/leads/${id}`);
  removeLeadFromCache(id);
  return res;
};

export const getSettings = async () => {
  const res = await apiClient.get('/settings');
  if (res.data?.portfolioLibrary?.categories?.length) {
    setCachedPortfolioLibrary(res.data.portfolioLibrary);
  }
  return res;
};

export const updateSettings = async (data) => {
  const res = await apiClient.put('/settings', data);
  if (res.data?.portfolioLibrary?.categories?.length) {
    setCachedPortfolioLibrary(res.data.portfolioLibrary);
  }
  return res;
};

export const sendRemoteCallHandoff = (payload) =>
  apiClient.post('/settings/remote-call', payload);

export const fetchRemoteCallHandoff = (role = '') =>
  apiClient.get(`/settings/remote-call${role ? `?role=${encodeURIComponent(role)}` : ''}`);

export const clearRemoteCallHandoff = (callId = '') =>
  apiClient.delete(`/settings/remote-call${callId ? `?callId=${encodeURIComponent(callId)}` : ''}`);

// LinkedIn Endpoints
export const getLinkedInContacts = (params) => apiClient.get('/linkedin', { params });
export const getLinkedInStats = () => apiClient.get('/linkedin/stats');
export const getLinkedInContact = (id) => apiClient.get(`/linkedin/${id}`);
export const createLinkedInContact = (data) => apiClient.post('/linkedin', data);
export const updateLinkedInContact = (id, data) => apiClient.patch(`/linkedin/${id}`, data);
export const deleteLinkedInContact = (id) => apiClient.delete(`/linkedin/${id}`);
export const extractLinkedInData = (text) => apiClient.post('/linkedin/extract', { text });
export const convertLinkedInToLead = async (id) => {
  const res = await apiClient.post(`/linkedin/${id}/convert-to-lead`);
  clearApiCaches();
  return res;
};
export const smartUpdateLinkedInContact = (id, prompt) => apiClient.post(`/linkedin/${id}/smart-update`, { prompt });
export const getLinkedInBackup = () => apiClient.get('/linkedin/backup');
export const restoreLinkedInBackup = (data) => apiClient.post('/linkedin/restore', data);

// Google Leads Direct Search Endpoints
export const liveSearchGoogleLeads = (data) => apiClient.post('/google-leads/live-search', data);
export const saveDirectGoogleLeads = async (leads) => {
  const res = await apiClient.post('/google-leads/save-direct', { leads });
  clearApiCaches();
  return res;
};

export default apiClient;
