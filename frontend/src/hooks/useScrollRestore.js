import { useEffect, useRef } from 'react';

const LAST_LEAD_STORAGE_KEY = 'webiox_last_active_lead_v1';

export function setLastActiveLeadId(leadId) {
  if (!leadId) return;
  try {
    sessionStorage.setItem(LAST_LEAD_STORAGE_KEY, String(leadId));
  } catch {
    // ignore storage errors
  }
}

export function getLastActiveLeadId() {
  try {
    return sessionStorage.getItem(LAST_LEAD_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function saveScrollNow(containerId) {
  if (!containerId || typeof document === 'undefined') return;
  const container = document.getElementById(containerId);
  if (!container) return;
  try {
    const storageKey = `scroll-${containerId}-${window.location.pathname}`;
    sessionStorage.setItem(storageKey, String(Math.round(container.scrollTop || 0)));
  } catch {
    // ignore storage errors
  }
}

export function useScrollRestore(containerId, dependency = null, extraReadyDep = null) {
  const restoredForKeyRef = useRef('');

  useEffect(() => {
    const container = document.getElementById(containerId);
    if (!container) return;

    const routeKey = window.location.pathname;
    const storageKey = `scroll-${containerId}-${routeKey}`;

    const persistNow = () => {
      try {
        sessionStorage.setItem(storageKey, String(Math.round(container.scrollTop || 0)));
      } catch {
        // ignore storage errors
      }
    };

    // Restore scroll position once content is ready
    const savedRaw = sessionStorage.getItem(storageKey);
    const savedTop = savedRaw ? parseInt(savedRaw, 10) : 0;
    const restoreSig = `${storageKey}:${Boolean(dependency)}:${String(extraReadyDep ?? '')}`;

    let t1 = null;
    let t2 = null;
    let rafId = null;

    if (savedTop > 0 && !dependency && restoredForKeyRef.current !== restoreSig) {
      restoredForKeyRef.current = restoreSig;
      const applyScroll = () => {
        const el = document.getElementById(containerId);
        if (el && el.scrollHeight >= savedTop) {
          el.scrollTop = savedTop;
        } else if (el) {
          el.scrollTop = savedTop;
        }
      };
      rafId = window.requestAnimationFrame(() => {
        applyScroll();
        t1 = setTimeout(applyScroll, 40);
        t2 = setTimeout(applyScroll, 140);
      });
    }

    let scrollRaf = null;
    const handleScroll = () => {
      if (scrollRaf) return;
      scrollRaf = window.requestAnimationFrame(() => {
        scrollRaf = null;
        persistNow();
      });
    };

    const handleVisibilityOrHide = () => {
      if (document.visibilityState === 'hidden') {
        persistNow();
      }
    };

    container.addEventListener('scroll', handleScroll, { passive: true });
    container.addEventListener('pointerdown', persistNow, { passive: true });
    window.addEventListener('pagehide', persistNow);
    document.addEventListener('visibilitychange', handleVisibilityOrHide);

    return () => {
      persistNow();
      container.removeEventListener('scroll', handleScroll);
      container.removeEventListener('pointerdown', persistNow);
      window.removeEventListener('pagehide', persistNow);
      document.removeEventListener('visibilitychange', handleVisibilityOrHide);
      if (scrollRaf) window.cancelAnimationFrame(scrollRaf);
      if (rafId) window.cancelAnimationFrame(rafId);
      if (t1) clearTimeout(t1);
      if (t2) clearTimeout(t2);
    };
  }, [containerId, dependency, extraReadyDep]);
}
