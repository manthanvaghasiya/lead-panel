import { useEffect, useRef } from 'react';

const LAST_LEAD_STORAGE_KEY = 'webiox_last_active_lead_v1';
const LAST_ROUTE_STORAGE_KEY = 'webiox_last_route_v1';
const SCROLL_LOCAL_PREFIX = 'webiox_scroll_v1:';
const SCROLL_TTL_MS = 12 * 60 * 60 * 1000;
const ROUTE_RESUME_TTL_MS = 60 * 60 * 1000;

export function setLastActiveLeadId(leadId) {
  if (!leadId) return;
  try {
    const val = String(leadId);
    sessionStorage.setItem(LAST_LEAD_STORAGE_KEY, val);
    localStorage.setItem(LAST_LEAD_STORAGE_KEY, JSON.stringify({ id: val, ts: Date.now() }));
  } catch {
    // ignore storage errors
  }
}

export function getLastActiveLeadId() {
  try {
    const sess = sessionStorage.getItem(LAST_LEAD_STORAGE_KEY);
    if (sess) return sess;
    const raw = localStorage.getItem(LAST_LEAD_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.id && Date.now() - (parsed.ts || 0) < SCROLL_TTL_MS) {
        return String(parsed.id);
      }
    }
    return '';
  } catch {
    return '';
  }
}

export function saveAppResumeRoute(routeStr = '') {
  if (typeof window === 'undefined') return;
  try {
    const route = routeStr || `${window.location.pathname}${window.location.search}`;
    if (!route || route === '/login') return;
    localStorage.setItem(LAST_ROUTE_STORAGE_KEY, JSON.stringify({ route, ts: Date.now() }));
  } catch {
    // ignore storage errors
  }
}

export function getRecentResumeRoute() {
  try {
    const raw = localStorage.getItem(LAST_ROUTE_STORAGE_KEY);
    if (!raw) return '';
    const parsed = JSON.parse(raw);
    if (parsed?.route && Date.now() - (parsed.ts || 0) < ROUTE_RESUME_TTL_MS) {
      return String(parsed.route);
    }
  } catch {
    // ignore storage errors
  }
  return '';
}

function readPersistedScrollTop(containerId, routeKey) {
  const sessionKey = `scroll-${containerId}-${routeKey}`;
  try {
    const sessRaw = sessionStorage.getItem(sessionKey);
    if (sessRaw !== null) {
      const n = parseInt(sessRaw, 10);
      if (!isNaN(n) && n >= 0) return n;
    }
  } catch {
    // ignore
  }
  try {
    const localRaw = localStorage.getItem(`${SCROLL_LOCAL_PREFIX}${containerId}:${routeKey}`);
    if (localRaw) {
      const parsed = JSON.parse(localRaw);
      if (parsed && typeof parsed.top === 'number' && Date.now() - (parsed.ts || 0) < SCROLL_TTL_MS) {
        return parsed.top;
      }
    }
  } catch {
    // ignore
  }
  return 0;
}

function writePersistedScrollTop(containerId, routeKey, top) {
  const val = Math.max(0, Math.round(top || 0));
  const sessionKey = `scroll-${containerId}-${routeKey}`;
  try {
    sessionStorage.setItem(sessionKey, String(val));
  } catch {
    // ignore
  }
  try {
    localStorage.setItem(
      `${SCROLL_LOCAL_PREFIX}${containerId}:${routeKey}`,
      JSON.stringify({ top: val, ts: Date.now() })
    );
  } catch {
    // ignore
  }
}

export function hasSavedScrollPosition(containerId, routeKey) {
  return readPersistedScrollTop(containerId, routeKey) > 0;
}

export function saveScrollNow(containerId) {
  if (!containerId || typeof document === 'undefined') return;
  const container = document.getElementById(containerId);
  if (!container) return;
  const top = Math.round(container.scrollTop || 0);
  const routeKey = window.location.pathname;
  if (top > 0 || document.visibilityState === 'visible') {
    writePersistedScrollTop(containerId, routeKey, top);
  }
  saveAppResumeRoute();
}

export function useScrollRestore(containerId, dependency = null, extraReadyDep = null) {
  const restoredForKeyRef = useRef('');
  const lastKnownTopRef = useRef(0);

  useEffect(() => {
    const container = document.getElementById(containerId);
    if (!container) return;

    const routeKey = window.location.pathname;

    const persistNow = (force = false) => {
      const currentTop = Math.round(container.scrollTop || 0);
      // Guard against browser transiently reporting 0 when WebView hides or resizes during a phone call
      if (currentTop === 0 && !force && lastKnownTopRef.current > 40 && document.visibilityState !== 'visible') {
        return;
      }
      if (currentTop > 0 || force) {
        lastKnownTopRef.current = currentTop;
        writePersistedScrollTop(containerId, routeKey, currentTop);
      }
      saveAppResumeRoute();
    };

    const applySavedScroll = (allowLeadFallback = false) => {
      const savedTop = readPersistedScrollTop(containerId, routeKey);
      const el = document.getElementById(containerId);
      if (!el) return;
      if (savedTop > 0) {
        el.scrollTop = savedTop;
        lastKnownTopRef.current = savedTop;
      }
      if (allowLeadFallback) {
        const activeLeadId = getLastActiveLeadId();
        if (activeLeadId && savedTop === 0 && el.scrollTop === 0) {
          const targetCard = el.querySelector(`[data-lead-id="${activeLeadId}"]`);
          if (targetCard && typeof targetCard.scrollIntoView === 'function') {
            targetCard.scrollIntoView({ block: 'center', behavior: 'instant' });
          }
        }
      }
    };

    // Restore scroll position once content is ready
    const savedTop = readPersistedScrollTop(containerId, routeKey);
    const restoreSig = `${containerId}:${routeKey}:${Boolean(dependency)}:${String(extraReadyDep ?? '')}`;

    let t1 = null;
    let t2 = null;
    let rafId = null;

    if (!dependency && restoredForKeyRef.current !== restoreSig && (savedTop > 0 || getLastActiveLeadId())) {
      restoredForKeyRef.current = restoreSig;
      rafId = window.requestAnimationFrame(() => {
        applySavedScroll(true);
        t1 = setTimeout(() => applySavedScroll(true), 60);
        t2 = setTimeout(() => applySavedScroll(false), 200);
      });
    }

    let scrollRaf = null;
    const handleScroll = () => {
      if (scrollRaf) return;
      scrollRaf = window.requestAnimationFrame(() => {
        scrollRaf = null;
        persistNow(true);
      });
    };

    const handleVisibilityOrHide = () => {
      if (document.visibilityState === 'hidden') {
        persistNow(false);
      } else if (document.visibilityState === 'visible') {
        const el = document.getElementById(containerId);
        const persisted = readPersistedScrollTop(containerId, routeKey);
        if (el && persisted > 40 && el.scrollTop < 15) {
          window.requestAnimationFrame(() => {
            applySavedScroll(true);
            setTimeout(() => applySavedScroll(false), 80);
          });
        }
      }
    };

    const handleResumeRestore = () => {
      const el = document.getElementById(containerId);
      const persisted = readPersistedScrollTop(containerId, routeKey);
      if (el && persisted > 40 && el.scrollTop < 15) {
        window.requestAnimationFrame(() => applySavedScroll(true));
      }
    };

    container.addEventListener('scroll', handleScroll, { passive: true });
    container.addEventListener('pointerdown', () => persistNow(false), { passive: true });
    window.addEventListener('pagehide', () => persistNow(false));
    window.addEventListener('pageshow', handleResumeRestore);
    window.addEventListener('focus', handleResumeRestore);
    document.addEventListener('visibilitychange', handleVisibilityOrHide);

    return () => {
      persistNow(false);
      container.removeEventListener('scroll', handleScroll);
      window.removeEventListener('pageshow', handleResumeRestore);
      window.removeEventListener('focus', handleResumeRestore);
      document.removeEventListener('visibilitychange', handleVisibilityOrHide);
      if (scrollRaf) window.cancelAnimationFrame(scrollRaf);
      if (rafId) window.cancelAnimationFrame(rafId);
      if (t1) clearTimeout(t1);
      if (t2) clearTimeout(t2);
    };
  }, [containerId, dependency, extraReadyDep]);
}
