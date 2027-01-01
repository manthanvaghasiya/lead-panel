import { useState, useEffect, useContext, useMemo, useRef, useDeferredValue } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { AuthContext } from '../context/AuthContext';
import { getLeads, createLead, updateLead, extractLeadFromText, addCallLog, extractLogFromText, deleteLead, getCachedLeads, prefetchLeadById } from '../api/apiClient';
import { useScrollRestore, saveScrollNow, setLastActiveLeadId, getLastActiveLeadId } from '../hooks/useScrollRestore';
import { extractMobileNumbers, getLeadWhatsAppMessage, openWhatsAppChat, dialPhoneNumber, getOffsetDateStr, shouldShowDeptBadge, getCleanOwnerName, isNoWebsiteLead, formatReminderTimeDisplay, countNoPickupLogs, isLostNotPickupLead, resolveNotPickupLostPrompt, parseScheduleFromNoteText } from '../utils/contactUtils';
import SelectContactModal from '../components/Modals/SelectContactModal';
import CallScriptModal from '../components/Modals/CallScriptModal';
import WhatsAppAutoLogToast from '../components/WhatsAppAutoLogToast';
import WhatsAppSentTickButton from '../components/WhatsAppSentTickButton';
import CallOutcomeQuickBar from '../components/CallOutcomeQuickBar';
import ReminderScheduleFields from '../components/ReminderScheduleFields';
import LeadOriginField, { LEAD_ORIGIN_OPTIONS } from '../components/LeadOriginField';
import VoiceDictateButton from '../components/VoiceDictateButton';
import { prepareImageForAI, clientHeuristicLeadExtract, mergeMagicFillLeadData } from '../utils/magicFillUtils';
import { Search, Plus, Filter, Eye, FileText, MessageSquarePlus, X, Sparkles, ImagePlus, ChevronDown, Trash2, Calendar, Star, MapPin, Globe, User, BellRing, ScrollText } from 'lucide-react';
import { FaWhatsapp, FaPhoneAlt, FaInstagram, FaYoutube, FaFacebook, FaLinkedin } from 'react-icons/fa';

const toExternalUrl = (raw, platform = '') => {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || /^(none|na|n\/a|-|—)$/i.test(trimmed)) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (platform === 'instagram' && trimmed.startsWith('@')) {
    return `https://www.instagram.com/${trimmed.slice(1).replace(/^\/+/, '')}`;
  }
  if (/^[a-z0-9.-]+\.[a-z]{2,}(\/|$)/i.test(trimmed)) {
    return `https://${trimmed}`;
  }
  if (platform === 'instagram' && !trimmed.includes(' ')) {
    return `https://www.instagram.com/${trimmed.replace(/^\/+/, '')}`;
  }
  return '';
};

const findPlatformLink = (platforms, keyword) => {
  if (!Array.isArray(platforms)) return '';
  const match = platforms.find((p) => String(p?.platform || '').toLowerCase().includes(keyword));
  return match?.url || '';
};

const getLeadSocialSnapshot = (lead) => {
  const platforms = Array.isArray(lead?.socials?.platforms) ? lead.socials.platforms : [];
  const firstPlatform = platforms[0] || null;
  const rawRating = lead?.socials?.rating || firstPlatform?.rating || '';
  const rating = rawRating ? String(rawRating).replace(/(\/.*|out of.*)/gi, '').trim() : '';
  const reviews = lead?.socials?.reviews || firstPlatform?.reviews || '';

  const instagramUrl = toExternalUrl(lead?.socials?.instagram || findPlatformLink(platforms, 'instagram'), 'instagram');
  const rawIgFollowers = lead?.socials?.instagramFollowers ? String(lead.socials.instagramFollowers).trim() : '';
  const instagramFollowers = /unverified|ig blocked|ig link/i.test(rawIgFollowers) ? '' : rawIgFollowers;

  const facebookUrl = toExternalUrl(lead?.socials?.facebook || findPlatformLink(platforms, 'facebook'));
  const facebookFollowers = lead?.socials?.facebookFollowers ? String(lead.socials.facebookFollowers).trim() : '';
  const youtubeUrl = toExternalUrl(lead?.socials?.youtube || findPlatformLink(platforms, 'youtube'));
  const youtubeSubscribers = lead?.socials?.youtubeSubscribers ? String(lead.socials.youtubeSubscribers).trim() : '';
  const linkedinUrl = toExternalUrl(lead?.socials?.linkedin || findPlatformLink(platforms, 'linkedin'));
  const mapsUrl = toExternalUrl(lead?.mapsUrl);
  const websiteUrl = toExternalUrl(lead?.website);

  return {
    rating,
    reviews,
    instagramUrl,
    instagramFollowers,
    facebookUrl,
    facebookFollowers,
    youtubeUrl,
    youtubeSubscribers,
    linkedinUrl,
    mapsUrl,
    websiteUrl,
  };
};

const prefetchLeadDetail = () => {
  import('./LeadDetail').catch(() => { });
};

export const getLeadId = (lead) => {
  if (!lead) return '';
  if (typeof lead === 'string') return lead;
  if (typeof lead._id === 'string') return lead._id;
  if (lead._id?.$oid) return lead._id.$oid;
  if (lead._id && typeof lead._id === 'object') {
    if (lead._id.buffer) {
      const values = Object.values(lead._id.buffer);
      if (values.length === 12) {
        return values.map(b => b.toString(16).padStart(2, '0')).join('');
      }
    }
  }
  return lead.id || String(lead._id || '');
};

const extractCity = (address) => {
  if (!address) return '-';
  const parts = address.split(/[,|]/);
  return parts[0].trim().substring(0, 20) + (parts[0].length > 20 ? '...' : '');
};

const LEADS_VIEW_STATE_KEY = 'webiox_leads_view_state_v1';
const LEADS_VIEW_LOCAL_KEY = 'webiox_leads_view_state_local_v1';

function readSavedLeadsViewState() {
  try {
    const raw = sessionStorage.getItem(LEADS_VIEW_STATE_KEY);
    if (raw) return JSON.parse(raw);
    const localRaw = localStorage.getItem(LEADS_VIEW_LOCAL_KEY);
    if (localRaw) {
      const parsed = JSON.parse(localRaw);
      if (parsed?.ts && Date.now() - parsed.ts < 12 * 60 * 60 * 1000) {
        // Restore list tab & loaded count on cold boot without trapping user in a hidden filter
        return {
          quickTab: parsed.state?.quickTab || 'all',
          visibleCount: parsed.state?.visibleCount || 50,
        };
      }
    }
    return null;
  } catch {
    return null;
  }
}

function LeadsList() {
  const { user } = useContext(AuthContext);
  const location = useLocation();
  const searchParams = new URLSearchParams(location.search);
  const urlStatus = searchParams.get('status') || '';
  const urlType = searchParams.get('type') || '';
  const hasExplicitUrlFilter = Boolean(urlStatus || urlType);
  const savedView = useMemo(() => (hasExplicitUrlFilter ? null : readSavedLeadsViewState()), [hasExplicitUrlFilter]);

  const [leads, setLeads] = useState(() => getCachedLeads() || []);
  const [loading, setLoading] = useState(() => !getCachedLeads());
  const [visibleCount, setVisibleCount] = useState(() => savedView?.visibleCount || 50);
  const [search, setSearch] = useState(() => savedView?.search || '');
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [viewLogsLead, setViewLogsLead] = useState(null);
  const [logModalLead, setLogModalLead] = useState(null);
  const [scriptModalLead, setScriptModalLead] = useState(null);
  const [contactActionLead, setContactActionLead] = useState(null);
  const [contactActionType, setContactActionType] = useState(null);
  const [whatsappToastLead, setWhatsappToastLead] = useState(null);
  const [lastActiveId, setLastActiveId] = useState(() => getLastActiveLeadId());
  const [quickTab, setQuickTab] = useState(() => savedView?.quickTab || 'all'); // 'all' | 'new' | 'hot' | 'today' | 'no_website' | 'top_rated'

  const [filters, setFilters] = useState(() => ({
    status: urlStatus || savedView?.filters?.status || '',
    type: urlType || savedView?.filters?.type || '',
    businessType: savedView?.filters?.businessType || '',
    city: savedView?.filters?.city || '',
    source: savedView?.filters?.source || '',
    leadOrigin: savedView?.filters?.leadOrigin || '',
    hasLogs: savedView?.filters?.hasLogs || '',
    hasFollowup: savedView?.filters?.hasFollowup || '',
    department: savedView?.filters?.department || '',
    era: savedView?.filters?.era || '',
    whatsappSent: savedView?.filters?.whatsappSent || '',
  }));

  const [isFilterPanelOpen, setIsFilterPanelOpen] = useState(
    () => Boolean(urlStatus || urlType || savedView?.isFilterPanelOpen)
  );

  const markLeadInteracted = (leadId) => {
    if (leadId) {
      setLastActiveLeadId(leadId);
      setLastActiveId(String(leadId));
    }
    saveScrollNow('leads-desktop-scroll');
    saveScrollNow('leads-mobile-scroll');
  };

  useEffect(() => {
    if (hasExplicitUrlFilter) return;
    const stateObj = { quickTab, search, filters, visibleCount, isFilterPanelOpen };
    try {
      sessionStorage.setItem(LEADS_VIEW_STATE_KEY, JSON.stringify(stateObj));
      localStorage.setItem(
        LEADS_VIEW_LOCAL_KEY,
        JSON.stringify({ state: { quickTab, visibleCount }, ts: Date.now() })
      );
    } catch {
      // ignore storage errors
    }
  }, [quickTab, search, filters, visibleCount, isFilterPanelOpen, hasExplicitUrlFilter]);

  const resetAllFiltersAndSearch = () => {
    setSearch('');
    setQuickTab('all');
    setFilters({ status: '', type: '', businessType: '', city: '', source: '', leadOrigin: '', hasLogs: '', hasFollowup: '', department: '', era: '', whatsappSent: '' });
  };

  useEffect(() => {
    fetchLeads();
    const timer = setTimeout(prefetchLeadDetail, 400);
    return () => clearTimeout(timer);
  }, []);

  const fetchLeads = async () => {
    try {
      const { data } = await getLeads();
      setLeads(Array.isArray(data) ? data : (data?.leads || []));
    } catch (err) {
      console.error('Error fetching leads:', err);
      setLeads([]);
    } finally {
      setLoading(false);
    }
  };

  const markWhatsAppSent = (leadObj, sentVal = true) => {
    const lid = getLeadId(leadObj);
    if (!lid) return;
    handleInlinePatch(lid, { whatsappSent: Boolean(sentVal) });
  };

  const handleContactClick = (e, lead, type) => {
    e.preventDefault();
    markLeadInteracted(getLeadId(lead));
    const numbers = extractMobileNumbers(lead.mobile);
    if (numbers.length === 0) {
      alert('No valid mobile number found.');
      return;
    }
    if (type === 'whatsapp') {
      setContactActionLead(lead);
      setContactActionType('whatsapp');
      return;
    }
    if (numbers.length > 1) {
      setContactActionLead(lead);
      setContactActionType(type);
    } else if (type === 'call') {
      dialPhoneNumber(numbers[0], { leadName: lead.name, leadId: getLeadId(lead) });
    }
  };

  const handleInlinePatch = async (leadId, patch) => {
    setLeads((prev) =>
      (Array.isArray(prev) ? prev : []).map((l) =>
        getLeadId(l) === leadId ? { ...l, ...patch } : l
      )
    );
    try {
      const { data } = await updateLead(leadId, patch);
      if (data?._id) {
        setLeads((prev) =>
          (Array.isArray(prev) ? prev : []).map((l) =>
            getLeadId(l) === leadId ? data : l
          )
        );
      }
    } catch (err) {
      console.error('Inline update failed:', err);
      fetchLeads();
    }
  };

  const handleDeleteLead = async (id) => {
    if (window.confirm('Are you sure you want to permanently delete this lead? This action cannot be undone.')) {
      try {
        await deleteLead(id);
        setLeads(prev => (Array.isArray(prev) ? prev : []).filter(l => l._id !== id));
      } catch (err) {
        console.error(err);
        alert('Failed to delete lead');
      }
    }
  };

  const safeLeads = Array.isArray(leads) ? leads : [];

  // Extract unique values dynamically for filters (memoized for snappy keystrokes)
  const uniqueStatuses = useMemo(() => [...new Set(safeLeads.map(lead => lead.status).filter(Boolean))].sort(), [safeLeads]);
  const uniqueTypes = ['Hot', 'Warm', 'Cold'];
  const uniqueBusinessTypes = useMemo(() => [...new Set(safeLeads.map(lead => lead.businessType).filter(Boolean))].sort(), [safeLeads]);
  const uniqueCities = useMemo(() => [...new Set(safeLeads.map(lead => lead.city).filter(Boolean))].sort(), [safeLeads]);
  const uniqueSources = useMemo(() => [...new Set(safeLeads.map(lead => lead.source).filter(Boolean))].sort(), [safeLeads]);
  const uniqueLeadOrigins = useMemo(() => {
    const merged = new Set([...LEAD_ORIGIN_OPTIONS, ...safeLeads.map(l => l.leadOrigin).filter(Boolean)]);
    return [...merged];
  }, [safeLeads]);

  const activeFilterCount = Object.values(filters).filter(Boolean).length;
  const deferredSearch = useDeferredValue(search);

  const filteredLeads = useMemo(() => {
    const searchLower = deferredSearch.toLowerCase();
    const isOldDataAccount = user?.role === 'oldata' || (user?.role === 'admin' && filters.era === 'old');

    return safeLeads.filter(lead => {
      // 1. Search Query
      const matchesSearch = !deferredSearch ||
        lead.name.toLowerCase().includes(searchLower) ||
        (lead.mobile || '').includes(deferredSearch) ||
        (lead.city || '').toLowerCase().includes(searchLower) ||
        (lead.businessType || '').toLowerCase().includes(searchLower);

      if (!matchesSearch) return false;

      // 2. Status Filter
      if (!filters.status) {
        if (!isOldDataAccount) {
          if (lead.status === 'Lost' || lead.status === 'Permanently Lost' || lead.status === 'Won') return false;
        }
      } else if (lead.status !== filters.status) {
        return false;
      }

      // 3. Lead Type Filter
      if (filters.type && lead.type !== filters.type) return false;

      // 4. Business Type Filter
      if (filters.businessType && lead.businessType !== filters.businessType) return false;

      // 5. City Filter
      if (filters.city && lead.city !== filters.city) return false;

      // 6. Source Filter
      if (filters.source && lead.source !== filters.source) return false;

      // 6b. Lead Came From Filter
      if (filters.leadOrigin && (lead.leadOrigin || '').toLowerCase() !== filters.leadOrigin.toLowerCase()) return false;

      // 7. Has Logs Filter
      if (filters.hasLogs === 'yes' && (!lead.callLogs || lead.callLogs.length === 0)) return false;
      if (filters.hasLogs === 'no' && lead.callLogs && lead.callLogs.length > 0) return false;

      // 8. Has Follow-up Filter
      if (filters.hasFollowup === 'yes' && !lead.followupDate) return false;
      if (filters.hasFollowup === 'no' && lead.followupDate) return false;

      // 9. Department Filter
      if (filters.department && lead.department !== filters.department) return false;

      // 10. Data Era Filter (New vs Old)
      if (filters.era === 'new' && (lead.isOldData || lead.status?.trim().toLowerCase() !== 'new')) return false;
      if (filters.era === 'old' && !lead.isOldData) return false;

      // 10b. WhatsApp Sent Filter
      if (filters.whatsappSent === 'yes' && !lead.whatsappSent) return false;
      if (filters.whatsappSent === 'no' && lead.whatsappSent) return false;

      // 11. Quick Tab Filter
      if (quickTab === 'new' && (lead.isOldData || lead.status?.trim().toLowerCase() !== 'new')) return false;
      if (quickTab === 'hot' && lead.type !== 'Hot') return false;
      if (quickTab === 'today') {
        if (!lead.followupDate || lead.status === 'Won' || lead.status === 'Lost' || lead.status === 'Permanently Lost') return false;
        const d = new Date(lead.followupDate);
        const endOfToday = new Date();
        endOfToday.setHours(23, 59, 59, 999);
        if (isNaN(d.getTime()) || d > endOfToday) return false;
      }
      if (quickTab === 'top_rated') {
        const { rating } = getLeadSocialSnapshot(lead);
        if (!rating || parseFloat(rating) < 4.5) return false;
      }
      if (quickTab === 'no_website') {
        if (!isNoWebsiteLead(lead)) return false;
      }

      return true;
    });
  }, [safeLeads, deferredSearch, filters, user?.role, quickTab]);

  const quickTabCounts = useMemo(() => {
    const endOfToday = new Date();
    endOfToday.setHours(23, 59, 59, 999);
    const active = safeLeads.filter((l) => l.status !== 'Won' && l.status !== 'Lost' && l.status !== 'Permanently Lost');
    return {
      all: active.length,
      new: active.filter((l) => !l.isOldData && l.status?.trim().toLowerCase() === 'new').length,
      hot: active.filter((l) => l.type === 'Hot').length,
      today: active.filter((l) => l.followupDate && new Date(l.followupDate) <= endOfToday).length,
      no_website: active.filter((l) => isNoWebsiteLead(l)).length,
      top_rated: active.filter((l) => parseFloat(getLeadSocialSnapshot(l).rating) >= 4.5).length,
    };
  }, [safeLeads]);

  const filterSignatureRef = useRef(JSON.stringify({ search, filters, quickTab }));
  useEffect(() => {
    const nextSig = JSON.stringify({ search, filters, quickTab });
    if (filterSignatureRef.current !== nextSig) {
      filterSignatureRef.current = nextSig;
      setVisibleCount(50);
    }
  }, [search, filters, quickTab]);

  const visibleLeads = useMemo(() => filteredLeads.slice(0, visibleCount), [filteredLeads, visibleCount]);

  useScrollRestore('leads-desktop-scroll', loading, visibleLeads.length);
  useScrollRestore('leads-mobile-scroll', loading, visibleLeads.length);
  useScrollRestore('main-scroll-container', loading, visibleLeads.length);

  return (
    <div className="flex flex-col h-full min-h-0 overflow-hidden">
      {/* Ultra-compact Header Actions */}
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <div className="relative flex-1 min-w-[150px]">
          <div className="absolute inset-y-0 left-0 pl-2.5 flex items-center pointer-events-none">
            <Search size={16} className="text-slate-400" />
          </div>
          <input
            type="text"
            className="w-full pl-8 pr-3 py-1.5 text-sm bg-white border border-slate-200 rounded-lg focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500 outline-none transition-all shadow-sm"
            placeholder="Search leads..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <button
          onClick={() => setIsFilterPanelOpen(!isFilterPanelOpen)}
          className={`flex items-center gap-1.5 px-3 py-1.5 text-sm font-semibold rounded-lg border transition-all duration-200 shadow-sm whitespace-nowrap
            ${isFilterPanelOpen || activeFilterCount > 0
              ? 'bg-cyan-50 border-cyan-300 text-cyan-700 hover:bg-cyan-100'
              : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'}`}
        >
          <Filter size={14} />
          <span className="hidden sm:inline">Filter</span>
          {activeFilterCount > 0 && (
            <span className="bg-cyan-600 text-white rounded-full text-[10px] px-1.5 py-0.5 leading-none font-bold">
              {activeFilterCount}
            </span>
          )}
        </button>

        {(activeFilterCount > 0 || search) && (
          <button
            type="button"
            onClick={resetAllFiltersAndSearch}
            className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold rounded-lg border border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-100 transition-colors whitespace-nowrap"
            title="Clear active filters"
          >
            <X size={13} />
            <span>Clear</span>
          </button>
        )}

        <button
          onClick={() => setIsAddModalOpen(true)}
          className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 text-white text-sm font-semibold rounded-lg shadow-sm hover:bg-slate-800 transition-colors whitespace-nowrap"
        >
          <Plus size={16} />
          <span className="hidden sm:inline">Add</span>
        </button>
      </div>

      {/* Expandable Filter Panel */}
      <div
        className={`transition-all duration-300 ease-in-out bg-white rounded-xl shadow-sm border border-slate-200 mb-4 overflow-hidden
          ${isFilterPanelOpen ? 'max-h-[500px] p-3 opacity-100 visible' : 'max-h-0 p-0 opacity-0 invisible border-none'}`}
      >
        <div className="flex items-center justify-between mb-3">
          <h4 className="text-xs font-bold text-slate-800 flex items-center gap-1.5 uppercase tracking-wider">
            <Filter size={14} className="text-cyan-600" />
            Filters
          </h4>
          {activeFilterCount > 0 && (
            <button
              onClick={() => setFilters({ status: '', type: '', businessType: '', city: '', source: '', leadOrigin: '', hasLogs: '', hasFollowup: '', department: '', era: '', whatsappSent: '' })}
              className="text-xs font-bold text-rose-500 bg-rose-50 px-2.5 py-1 rounded-md hover:bg-rose-100 transition-colors"
            >
              Reset All
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5">
          <select
            className="w-full text-xs font-bold bg-amber-50/70 border border-amber-200 text-amber-900 rounded-lg px-2.5 py-2 outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500"
            value={filters.era}
            onChange={(e) => setFilters({ ...filters, era: e.target.value })}
          >
            <option value="">Data: All Eras</option>
            <option value="new">✨ New Leads</option>
            <option value="old">📦 Old Data</option>
          </select>

          <select
            className="w-full text-xs font-bold bg-indigo-50/70 border border-indigo-200 text-indigo-900 rounded-lg px-2.5 py-2 outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
            value={filters.department}
            onChange={(e) => setFilters({ ...filters, department: e.target.value })}
          >
            <option value="">Dept: All</option>
            <option value="tech">💻 Tech Dept</option>
            <option value="marketing">📢 Marketing Dept</option>
            <option value="google">📍 Google Dept</option>
          </select>

          <select
            className="w-full text-xs font-semibold bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-2 outline-none focus:ring-2 focus:ring-cyan-500/20 focus:border-cyan-500 text-slate-700"
            value={filters.status}
            onChange={(e) => setFilters({ ...filters, status: e.target.value })}
          >
            <option value="">{user?.role === 'oldata' ? 'Status: All (Show Everything)' : 'Status: All (Active Leads)'}</option>
            {uniqueStatuses.map(status => <option key={status} value={status}>{status}</option>)}
          </select>

          <select
            className="w-full text-xs font-semibold bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-2 outline-none focus:ring-2 focus:ring-cyan-500/20 focus:border-cyan-500 text-slate-700"
            value={filters.type}
            onChange={(e) => setFilters({ ...filters, type: e.target.value })}
          >
            <option value="">Type: All</option>
            {uniqueTypes.map(type => <option key={type} value={type}>{type}</option>)}
          </select>

          <select
            className="w-full text-xs font-semibold bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-2 outline-none focus:ring-2 focus:ring-cyan-500/20 focus:border-cyan-500 text-slate-700"
            value={filters.businessType}
            onChange={(e) => setFilters({ ...filters, businessType: e.target.value })}
          >
            <option value="">Business: All</option>
            {uniqueBusinessTypes.map(bType => <option key={bType} value={bType}>{bType}</option>)}
          </select>

          <select
            className="w-full text-xs font-semibold bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-2 outline-none focus:ring-2 focus:ring-cyan-500/20 focus:border-cyan-500 text-slate-700"
            value={filters.city}
            onChange={(e) => setFilters({ ...filters, city: e.target.value })}
          >
            <option value="">City: All</option>
            {uniqueCities.map(city => <option key={city} value={city}>{city}</option>)}
          </select>

          <select
            className="w-full text-xs font-semibold bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-2 outline-none focus:ring-2 focus:ring-cyan-500/20 focus:border-cyan-500 text-slate-700"
            value={filters.source}
            onChange={(e) => setFilters({ ...filters, source: e.target.value })}
          >
            <option value="">Ask For: All</option>
            {uniqueSources.map(src => <option key={src} value={src}>{src}</option>)}
          </select>

          <select
            className="w-full text-xs font-semibold bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-2 outline-none focus:ring-2 focus:ring-cyan-500/20 focus:border-cyan-500 text-slate-700"
            value={filters.leadOrigin}
            onChange={(e) => setFilters({ ...filters, leadOrigin: e.target.value })}
          >
            <option value="">Came From: All</option>
            {uniqueLeadOrigins.map(org => <option key={org} value={org}>{org}</option>)}
          </select>

          <select
            className="w-full text-xs font-semibold bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-2 outline-none focus:ring-2 focus:ring-cyan-500/20 focus:border-cyan-500 text-slate-700"
            value={filters.hasLogs}
            onChange={(e) => setFilters({ ...filters, hasLogs: e.target.value })}
          >
            <option value="">Logs: All</option>
            <option value="yes">With Logs</option>
            <option value="no">Without Logs</option>
          </select>

          <select
            className="w-full text-xs font-semibold bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-2 outline-none focus:ring-2 focus:ring-cyan-500/20 focus:border-cyan-500 text-slate-700"
            value={filters.hasFollowup}
            onChange={(e) => setFilters({ ...filters, hasFollowup: e.target.value })}
          >
            <option value="">Follow-up: All</option>
            <option value="yes">Scheduled</option>
            <option value="no">Not Scheduled</option>
          </select>

          <select
            className="w-full text-xs font-semibold bg-emerald-50/70 border border-emerald-200 rounded-lg px-2.5 py-2 outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 text-emerald-900"
            value={filters.whatsappSent}
            onChange={(e) => setFilters({ ...filters, whatsappSent: e.target.value })}
          >
            <option value="">WhatsApp: All</option>
            <option value="yes">✓ WA Sent</option>
            <option value="no">Not Sent Yet</option>
          </select>
        </div>
      </div>



      {/* Quick Calling Filter Tabs */}
      <div className="flex items-center gap-1.5 mb-3 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible">
        {[
          { key: 'all', label: 'All Active', count: quickTabCounts.all },
          { key: 'new', label: '✨ New To Call', count: quickTabCounts.new },
          { key: 'hot', label: '🔥 Hot Priority', count: quickTabCounts.hot },
          { key: 'today', label: '📅 Due Today', count: quickTabCounts.today },
          { key: 'no_website', label: '🚫 No Website', count: quickTabCounts.no_website },
          { key: 'top_rated', label: '⭐ 4.5★+', count: quickTabCounts.top_rated },
        ].map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setQuickTab(tab.key)}
            className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border transition-all ${quickTab === tab.key
                ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50 hover:text-slate-900'
              }`}
          >
            <span>{tab.label}</span>
            <span className={`px-1.5 py-0.2 rounded-full text-[10px] ${quickTab === tab.key ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
              }`}>
              {tab.count}
            </span>
          </button>
        ))}
      </div>

      {/* Leads Table (Desktop) */}
      <div className="hidden md:flex flex-1 flex-col -mx-4 sm:mx-0 overflow-hidden">
        <div id="leads-desktop-scroll" className="overflow-y-auto overflow-x-auto flex-1 bg-white sm:rounded-xl sm:border sm:border-slate-200 shadow-sm">
          <table className="w-full text-left border-collapse table-fixed min-w-[1120px]">
            <thead className="sticky top-0 z-10">
              <tr className="border-b border-border bg-slate-50 text-xs uppercase tracking-wider text-slate-500 shadow-sm">
                <th className="px-4 py-4 font-semibold w-[21%]">Lead Profile</th>
                <th className="px-3 py-4 font-semibold w-[13%]">Contact Info</th>
                <th className="px-3 py-4 font-semibold w-[13%]">Rating & IG</th>
                <th className="px-2 py-4 font-semibold w-[8%]">Type</th>
                <th className="px-2 py-4 font-semibold w-[13%]">Status</th>
                <th className="px-3 py-4 font-semibold w-[17%]">Latest Activity</th>
                <th className="px-3 py-4 font-semibold w-[15%] text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {loading ? (
                <tr>
                  <td colSpan="7" className="p-12 text-center text-slate-500 font-medium">Loading leads...</td>
                </tr>
              ) : filteredLeads.length === 0 ? (
                <tr>
                  <td colSpan="7" className="p-12 text-center">
                    {(activeFilterCount > 0 || search || quickTab !== 'all') && safeLeads.length > 0 ? (
                      <div className="flex flex-col items-center gap-3">
                        <p className="text-slate-600 font-semibold">
                          No leads match your current {activeFilterCount > 0 ? `filter (${activeFilterCount} active)` : 'search/tab'}.
                        </p>
                        <button
                          type="button"
                          onClick={resetAllFiltersAndSearch}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shadow-sm transition-colors"
                        >
                          <X size={14} />
                          Show All {quickTabCounts.all} Active Leads
                        </button>
                      </div>
                    ) : (
                      <span className="text-slate-500 font-medium">No leads found. Add one!</span>
                    )}
                  </td>
                </tr>
              ) : (
                visibleLeads.map((lead) => {
                  const leadId = getLeadId(lead);
                  const {
                    rating,
                    reviews,
                    instagramUrl,
                    instagramFollowers,
                    facebookUrl,
                    facebookFollowers,
                    youtubeUrl,
                    youtubeSubscribers,
                    linkedinUrl,
                    mapsUrl,
                    websiteUrl,
                  } = getLeadSocialSnapshot(lead);
                  const hasAnySocialOrWeb = Boolean(
                    rating || reviews || instagramFollowers || instagramUrl || facebookUrl || youtubeUrl || youtubeSubscribers || linkedinUrl || mapsUrl || websiteUrl
                  );
                  const ownerName = getCleanOwnerName(lead.ownerName);
                  const showDept = shouldShowDeptBadge(user?.role, lead.department);
                  const isLastActive = Boolean(lastActiveId && String(leadId) === String(lastActiveId));
                  const noPickupCount = countNoPickupLogs(lead.callLogs);
                  const lostNotPickup = isLostNotPickupLead(lead);
                  const isClosedRow = ['won', 'lost', 'permanently lost'].includes(String(lead.status || '').toLowerCase());
                  return (
                    <tr key={leadId || lead._id} data-lead-id={leadId} className={`transition-all duration-200 group ${isLastActive ? 'bg-indigo-50/70 ring-1 ring-inset ring-indigo-300' : 'hover:bg-slate-50/80'}`}>
                      {/* 1. Lead Profile */}
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-3">
                          <div className="flex flex-col min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <Link
                                to={`/leads/${leadId}`}
                                onClick={() => markLeadInteracted(leadId)}
                                onMouseEnter={() => { prefetchLeadDetail(); prefetchLeadById(leadId); }}
                                onTouchStart={() => { prefetchLeadDetail(); prefetchLeadById(leadId); }}
                                className="font-semibold text-slate-900 truncate hover:text-indigo-600 transition-colors"
                              >
                                {lead.name}
                              </Link>
                              {isLastActive && (
                                <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-indigo-600 text-white">
                                  Last Opened
                                </span>
                              )}
                              {lead.isOldData ? (
                                <span className="text-[10px] font-bold px-1.5 py-0.2 rounded border bg-amber-50 text-amber-700 border-amber-200">
                                  📦 Old Data
                                </span>
                              ) : lead.status?.trim().toLowerCase() === 'new' ? (
                                <span className="text-[10px] font-bold px-1.5 py-0.2 rounded border bg-emerald-50 text-emerald-700 border-emerald-200">
                                  ✨ New Data
                                </span>
                              ) : null}
                              {showDept && (
                                <span className={`text-[10px] font-bold px-1.5 py-0.2 rounded border ${lead.department === 'marketing'
                                    ? 'bg-purple-50 text-purple-700 border-purple-200'
                                    : lead.department === 'google'
                                      ? 'bg-rose-50 text-rose-700 border-rose-200'
                                      : 'bg-blue-50 text-blue-700 border-blue-200'
                                  }`}>
                                  {lead.department === 'marketing' ? '📢 Marketing' : lead.department === 'google' ? '📍 Google' : '💻 Tech'}
                                </span>
                              )}
                              {lostNotPickup ? (
                                <span className="text-[10px] font-bold px-1.5 py-0.2 rounded border bg-rose-50 text-rose-700 border-rose-200">
                                  📵 Lost (Not Pickup)
                                </span>
                              ) : noPickupCount >= 3 && !isClosedRow ? (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (!window.confirm(`📵 ${lead.name} has ${noPickupCount} "No Response / Not Pickup" attempts.\n\nMark this lead as Lost (Not Pickup)?`)) return;
                                    addCallLog(leadId, {
                                      note: `Lost (Not Pickup) — Called ${noPickupCount} times, no response.`,
                                      typeAtTime: 'Lost',
                                      statusAtTime: 'Lost',
                                      nextFollowup: null,
                                      outcome: 'Lost (Not Pickup)',
                                    }).then((res) => {
                                      if (res?.data?._id) {
                                        setLeads((prev) => (Array.isArray(prev) ? prev : []).map((l) => (getLeadId(l) === leadId ? res.data : l)));
                                      }
                                    }).catch(() => handleInlinePatch(leadId, { status: 'Lost', type: 'Lost', followupDate: null }));
                                  }}
                                  className="text-[10px] font-bold px-1.5 py-0.2 rounded border bg-amber-50 hover:bg-rose-50 text-amber-800 hover:text-rose-700 border-amber-300 hover:border-rose-300 transition-colors"
                                  title="3+ no response calls — click to mark Lost (Not Pickup)"
                                >
                                  📵 {noPickupCount}x Not Pickup • Mark Lost?
                                </button>
                              ) : null}
                            </div>
                            {ownerName && (
                              <span className="text-[11px] font-medium text-slate-600 truncate flex items-center gap-1 mt-0.5">
                                <User size={11} className="text-slate-400 shrink-0" />
                                <span className="truncate">{ownerName}</span>
                              </span>
                            )}
                            <span className="text-xs text-slate-500 truncate flex items-center gap-1 mt-0.5">
                              {lead.source}
                              {lead.leadOrigin && (
                                <>
                                  <span className="mx-1 text-slate-300">•</span>
                                  <span className="text-indigo-600 font-medium truncate">{lead.leadOrigin}</span>
                                </>
                              )}
                              {lead.followupDate && (
                                <>
                                  <span className="mx-1 text-slate-300">•</span>
                                  <span className="text-orange-500 flex items-center gap-1 font-medium">
                                    <Calendar size={10} className="mb-0.5" />
                                    {new Date(lead.followupDate).toLocaleDateString()}
                                  </span>
                                </>
                              )}
                            </span>
                          </div>
                        </div>
                      </td>

                      {/* 2. Contact Info */}
                      <td className="px-3 py-3">
                        <div className="flex flex-col">
                          <span className="font-medium text-slate-700">
                            {lead.mobile?.length > 10 ? lead.mobile.match(/.{1,10}/g).join(', ') : lead.mobile}
                          </span>
                          <span className="text-xs text-slate-500 truncate max-w-[150px] flex items-center gap-1 mt-0.5">
                            {lead.city || 'No City'}
                          </span>
                        </div>
                      </td>

                      {/* 3. Rating, IG Followers & Direct Social Links */}
                      <td className="px-3 py-3">
                        <div className="flex flex-col items-start gap-1.5 min-w-0">
                          {(rating || reviews) && (
                            mapsUrl ? (
                              <a
                                href={mapsUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                title="Open Google Maps Listing"
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 transition-colors max-w-full"
                              >
                                <Star size={11} className="fill-amber-400 text-amber-500 shrink-0" />
                                <span>{rating || '-'}</span>
                                {reviews && <span className="text-amber-600 font-semibold">({reviews})</span>}
                              </a>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200 max-w-full">
                                <Star size={11} className="fill-amber-400 text-amber-500 shrink-0" />
                                <span>{rating || '-'}</span>
                                {reviews && <span className="text-amber-600 font-semibold">({reviews})</span>}
                              </span>
                            )
                          )}

                          {instagramFollowers && (
                            instagramUrl ? (
                              <a
                                href={instagramUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                title={`Open Instagram (${instagramFollowers})`}
                                className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-bold bg-fuchsia-50 text-fuchsia-700 border border-fuchsia-200 hover:bg-fuchsia-100 transition-colors max-w-full truncate"
                              >
                                <FaInstagram size={12} className="shrink-0 text-fuchsia-600" />
                                <span className="truncate">{instagramFollowers}</span>
                              </a>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-bold bg-fuchsia-50 text-fuchsia-700 border border-fuchsia-200 max-w-full truncate">
                                <FaInstagram size={12} className="shrink-0 text-fuchsia-600" />
                                <span className="truncate">{instagramFollowers}</span>
                              </span>
                            )
                          )}

                          {((instagramUrl && !instagramFollowers) || facebookUrl || youtubeUrl || youtubeSubscribers || linkedinUrl || mapsUrl || websiteUrl) && (
                            <div className="flex items-center flex-wrap gap-1">
                              {instagramUrl && !instagramFollowers && (
                                <a
                                  href={instagramUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  title={`Open Instagram (${instagramUrl})`}
                                  className="inline-flex items-center p-1 rounded bg-fuchsia-50 text-fuchsia-600 border border-fuchsia-200 hover:bg-fuchsia-100 transition-colors"
                                >
                                  <FaInstagram size={12} />
                                </a>
                              )}
                              {facebookUrl && (
                                <a
                                  href={facebookUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  title={facebookFollowers ? `Facebook (${facebookFollowers})` : facebookUrl}
                                  className="inline-flex items-center gap-1 px-1.5 py-1 rounded bg-blue-50 text-blue-600 border border-blue-200 hover:bg-blue-100 transition-colors text-[10px] font-bold"
                                >
                                  <FaFacebook size={12} />
                                  {facebookFollowers && <span>{facebookFollowers}</span>}
                                </a>
                              )}
                              {(youtubeUrl || youtubeSubscribers) && (
                                youtubeUrl ? (
                                  <a
                                    href={youtubeUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={(e) => e.stopPropagation()}
                                    title={youtubeSubscribers ? `YouTube (${youtubeSubscribers})` : youtubeUrl}
                                    className="inline-flex items-center gap-1 px-1.5 py-1 rounded bg-red-50 text-red-600 border border-red-200 hover:bg-red-100 transition-colors text-[10px] font-bold"
                                  >
                                    <FaYoutube size={12} />
                                    {youtubeSubscribers && <span>{youtubeSubscribers}</span>}
                                  </a>
                                ) : (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-1 rounded bg-red-50 text-red-600 border border-red-200 text-[10px] font-bold">
                                    <FaYoutube size={12} />
                                    <span>{youtubeSubscribers}</span>
                                  </span>
                                )
                              )}
                              {linkedinUrl && (
                                <a
                                  href={linkedinUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  title={linkedinUrl}
                                  className="inline-flex items-center p-1 rounded bg-sky-50 text-sky-700 border border-sky-200 hover:bg-sky-100 transition-colors"
                                >
                                  <FaLinkedin size={12} />
                                </a>
                              )}
                              {mapsUrl && (
                                <a
                                  href={mapsUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  title="Open Google Maps"
                                  className="inline-flex items-center p-1 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 transition-colors"
                                >
                                  <MapPin size={12} />
                                </a>
                              )}
                              {websiteUrl && (
                                <a
                                  href={websiteUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  title={websiteUrl}
                                  className="inline-flex items-center p-1 rounded bg-cyan-50 text-cyan-700 border border-cyan-200 hover:bg-cyan-100 transition-colors"
                                >
                                  <Globe size={12} />
                                </a>
                              )}
                            </div>
                          )}

                          {!hasAnySocialOrWeb && (
                            <span className="text-xs text-slate-300 font-medium">—</span>
                          )}
                        </div>
                      </td>

                      {/* 4. Type (1-Click Inline Dropdown) */}
                      <td className="px-2 py-3">
                        <select
                          value={lead.type || 'Cold'}
                          onChange={(e) => handleInlinePatch(leadId, { type: e.target.value })}
                          className={`px-2 py-1 rounded-md text-xs font-bold border cursor-pointer outline-none transition-colors ${lead.type?.toLowerCase() === 'hot'
                              ? 'bg-red-50 text-red-600 border-red-200'
                              : lead.type?.toLowerCase() === 'warm'
                                ? 'bg-orange-50 text-orange-600 border-orange-200'
                                : lead.type?.toLowerCase() === 'won'
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : lead.type?.toLowerCase() === 'lost'
                                    ? 'bg-slate-100 text-slate-600 border-slate-200'
                                    : 'bg-blue-50 text-blue-600 border-blue-200'
                            }`}
                        >
                          <option value="Hot">Hot</option>
                          <option value="Warm">Warm</option>
                          <option value="Cold">Cold</option>
                          <option value="Won">Won</option>
                          <option value="Lost">Lost</option>
                        </select>
                      </td>

                      {/* 5. Status (1-Click Inline Dropdown) */}
                      <td className="px-2 py-3 whitespace-nowrap">
                        <select
                          value={lead.status || 'Pending'}
                          onChange={(e) => handleInlinePatch(leadId, { status: e.target.value })}
                          className={`w-full max-w-[148px] px-2.5 py-1 rounded-full text-xs font-semibold border cursor-pointer outline-none transition-colors ${lead.status?.toLowerCase() === 'won'
                              ? 'bg-green-50 text-green-700 border-green-200'
                              : lead.status?.toLowerCase().includes('lost')
                                ? 'bg-slate-100 text-slate-600 border-slate-200'
                                : lead.status?.toLowerCase() === 'new'
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : 'bg-cyan-50 text-cyan-700 border-cyan-200'
                            }`}
                        >
                          <option value="New">New</option>
                          <option value="Pending">Pending</option>
                          <option value="In Process">In Process</option>
                          <option value="Send Detail">Send Detail</option>
                          <option value="Follow-up Letter">Follow-up Letter</option>
                          <option value="Contacted">Contacted</option>
                          <option value="Won">Won</option>
                          <option value="Lost">Lost</option>
                          <option value="Permanently Lost">Permanently Lost</option>
                        </select>
                      </td>

                      {/* 6. Latest Activity */}
                      <td className="px-3 py-3 overflow-hidden align-top">
                        <div className="flex flex-col items-start gap-1 max-w-full min-w-0">
                          <span className="text-xs text-slate-500 line-clamp-2 leading-relaxed break-words max-w-full">
                            {lead.callLogs && lead.callLogs.length > 0
                              ? lead.callLogs[lead.callLogs.length - 1].note
                              : 'No recent notes.'}
                          </span>
                          <button
                            onClick={() => setViewLogsLead(lead)}
                            className="text-[10px] uppercase tracking-wider font-semibold text-cyan-600 hover:text-cyan-700 mt-1 flex items-center gap-1 transition-colors whitespace-nowrap"
                          >
                            <FileText size={12} className="shrink-0" />
                            <span>View Logs ({lead.callLogs ? lead.callLogs.length : 0})</span>
                          </button>
                        </div>
                      </td>

                      {/* 7. Actions (Always Visible for 1-Click Speed) */}
                      <td className="px-3 py-3 text-right">
                        <div className="flex items-center justify-end gap-1 flex-wrap">
                          <button
                            onClick={(e) => {
                              e.preventDefault();
                              const query = encodeURIComponent(`${lead.name} ${lead.city || ''} ${lead.mobile || ''}`.trim());
                              window.open(`https://www.google.com/search?q=${query}`, '_blank', 'noopener,noreferrer');
                            }}
                            className="p-1.5 bg-cyan-50 text-cyan-600 rounded-md hover:bg-cyan-100 transition-colors border border-cyan-200 shadow-sm"
                            title="Google Search"
                          >
                            <Search size={13} />
                          </button>
                          <button
                            onClick={(e) => handleContactClick(e, lead, 'call')}
                            className="p-1.5 bg-blue-50 text-blue-600 rounded-md hover:bg-blue-100 transition-colors border border-blue-200 shadow-sm"
                            title="Call"
                          >
                            <FaPhoneAlt size={12} />
                          </button>
                          <button
                            onClick={(e) => handleContactClick(e, lead, 'whatsapp')}
                            className="p-1.5 bg-green-50 text-green-600 rounded-md hover:bg-green-100 transition-colors border border-green-200 shadow-sm"
                            title="WhatsApp"
                          >
                            <FaWhatsapp size={14} />
                          </button>
                          <WhatsAppSentTickButton
                            compact
                            sent={lead.whatsappSent}
                            onToggle={() => {
                              markLeadInteracted(leadId);
                              markWhatsAppSent(lead, !lead.whatsappSent);
                            }}
                          />
                          <button
                            onClick={() => {
                              markLeadInteracted(leadId);
                              setScriptModalLead(lead);
                            }}
                            className="p-1.5 bg-slate-900 text-white rounded-md hover:bg-slate-800 transition-colors shadow-sm"
                            title="Show Full Call Script"
                          >
                            <ScrollText size={13} />
                          </button>
                          <button
                            onClick={() => {
                              markLeadInteracted(leadId);
                              setLogModalLead(lead);
                            }}
                            className="p-1.5 bg-indigo-50 text-indigo-600 rounded-md hover:bg-indigo-100 transition-colors border border-indigo-200 shadow-sm"
                            title="Add Follow-up"
                          >
                            <MessageSquarePlus size={14} />
                          </button>
                          <Link
                            to={`/leads/${leadId}`}
                            onClick={() => markLeadInteracted(leadId)}
                            onMouseEnter={prefetchLeadDetail}
                            onTouchStart={prefetchLeadDetail}
                            className="p-1.5 bg-slate-50 text-slate-600 rounded-md hover:bg-slate-100 transition-colors border border-slate-200 shadow-sm"
                            title="View Lead Details"
                          >
                            <Eye size={14} />
                          </Link>
                          <button
                            onClick={() => handleDeleteLead(lead._id)}
                            className="p-1.5 bg-red-50 text-red-600 rounded-md hover:bg-red-100 transition-colors border border-red-200 shadow-sm opacity-75 hover:opacity-100"
                            title="Delete Lead"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
          {filteredLeads.length > visibleCount && (
            <div className="p-3 border-t border-slate-100 bg-slate-50/70 flex items-center justify-between text-xs text-slate-600">
              <span>Showing <strong>{visibleLeads.length}</strong> of <strong>{filteredLeads.length}</strong> leads</span>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setVisibleCount(c => c + 50)}
                  className="px-3 py-1.5 bg-white border border-slate-200 hover:bg-slate-100 font-semibold rounded-lg transition-colors"
                >
                  Load 50 More
                </button>
                <button
                  onClick={() => setVisibleCount(filteredLeads.length)}
                  className="px-3 py-1.5 bg-slate-900 text-white hover:bg-slate-800 font-semibold rounded-lg transition-colors"
                >
                  Show All ({filteredLeads.length})
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Leads List (Mobile Card View) */}
      <div id="leads-mobile-scroll" className="md:hidden flex-1 overflow-y-auto pb-20 space-y-3">
        {loading ? (
          <div className="p-12 text-center text-slate-500 font-medium">Loading leads...</div>
        ) : filteredLeads.length === 0 ? (
          <div className="p-10 text-center bg-white rounded-xl border border-slate-200">
            {(activeFilterCount > 0 || search || quickTab !== 'all') && safeLeads.length > 0 ? (
              <div className="flex flex-col items-center gap-3">
                <p className="text-sm text-slate-600 font-semibold">
                  No leads match your current {activeFilterCount > 0 ? `filter (${activeFilterCount} active)` : 'search/tab'}.
                </p>
                <button
                  type="button"
                  onClick={resetAllFiltersAndSearch}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shadow-sm transition-colors"
                >
                  <X size={14} />
                  Show All {quickTabCounts.all} Active Leads
                </button>
              </div>
            ) : (
              <span className="text-slate-500 font-medium">No leads found. Add one!</span>
            )}
          </div>
        ) : (
          visibleLeads.map((lead) => {
            const leadId = getLeadId(lead);
            const {
              rating,
              reviews,
              instagramUrl,
              instagramFollowers,
              facebookUrl,
              youtubeUrl,
              youtubeSubscribers,
              linkedinUrl,
              mapsUrl,
              websiteUrl,
            } = getLeadSocialSnapshot(lead);
            const hasMobileSocialOrWeb = Boolean(
              rating || reviews || instagramFollowers || instagramUrl || facebookUrl || youtubeUrl || youtubeSubscribers || linkedinUrl || mapsUrl || websiteUrl
            );
            const ownerName = getCleanOwnerName(lead.ownerName);
            const showDept = shouldShowDeptBadge(user?.role, lead.department);
            const isLastActive = Boolean(lastActiveId && String(leadId) === String(lastActiveId));
            const noPickupCount = countNoPickupLogs(lead.callLogs);
            const lostNotPickup = isLostNotPickupLead(lead);
            const isClosedRow = ['won', 'lost', 'permanently lost'].includes(String(lead.status || '').toLowerCase());
            return (
              <div key={leadId || lead._id} data-lead-id={leadId} className={`p-4 border rounded-xl shadow-sm flex flex-col gap-3 transition-colors ${isLastActive ? 'bg-indigo-50/60 border-indigo-300 ring-2 ring-indigo-400/50' : 'bg-white border-slate-100'}`}>
                <div className="flex justify-between items-start gap-2">
                  <div className="flex flex-col min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <Link
                        to={`/leads/${leadId}`}
                        onClick={() => markLeadInteracted(leadId)}
                        onMouseEnter={prefetchLeadDetail}
                        onTouchStart={prefetchLeadDetail}
                        className="font-bold text-slate-900 truncate hover:text-indigo-600 transition-colors"
                      >
                        {lead.name}
                      </Link>
                      {isLastActive && (
                        <span className="shrink-0 text-[9px] font-bold px-1.5 py-0.5 rounded bg-indigo-600 text-white">
                          Last
                        </span>
                      )}
                    </div>
                    {ownerName && (
                      <span className="text-[11px] font-medium text-slate-600 truncate flex items-center gap-1 mt-0.5">
                        <User size={11} className="text-slate-400 shrink-0" />
                        <span className="truncate">{ownerName}</span>
                      </span>
                    )}
                    <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                      {lead.isOldData ? (
                        <span className="text-[9px] font-bold px-1.5 py-0.2 rounded border bg-amber-50 text-amber-700 border-amber-200">
                          📦 Old
                        </span>
                      ) : lead.status?.trim().toLowerCase() === 'new' ? (
                        <span className="text-[9px] font-bold px-1.5 py-0.2 rounded border bg-emerald-50 text-emerald-700 border-emerald-200">
                          ✨ New Data
                        </span>
                      ) : null}
                      {showDept && (
                        <span className={`text-[9px] font-bold px-1.5 py-0.2 rounded border ${lead.department === 'marketing'
                            ? 'bg-purple-50 text-purple-700 border-purple-200'
                            : lead.department === 'google'
                              ? 'bg-rose-50 text-rose-700 border-rose-200'
                              : 'bg-blue-50 text-blue-700 border-blue-200'
                          }`}>
                          {lead.department === 'marketing' ? '📢 Marketing' : lead.department === 'google' ? '📍 Google' : '💻 Tech'}
                        </span>
                      )}
                      {lead.leadOrigin && (
                        <span className="text-[9px] font-bold px-1.5 py-0.2 rounded border bg-indigo-50 text-indigo-700 border-indigo-200">
                          {lead.leadOrigin}
                        </span>
                      )}
                      {lostNotPickup ? (
                        <span className="text-[9px] font-bold px-1.5 py-0.2 rounded border bg-rose-50 text-rose-700 border-rose-200">
                          📵 Lost (Not Pickup)
                        </span>
                      ) : noPickupCount >= 3 && !isClosedRow ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (!window.confirm(`📵 ${lead.name} has ${noPickupCount} "No Response / Not Pickup" attempts.\n\nMark this lead as Lost (Not Pickup)?`)) return;
                            addCallLog(leadId, {
                              note: `Lost (Not Pickup) — Called ${noPickupCount} times, no response.`,
                              typeAtTime: 'Lost',
                              statusAtTime: 'Lost',
                              nextFollowup: null,
                              outcome: 'Lost (Not Pickup)',
                            }).then((res) => {
                              if (res?.data?._id) {
                                setLeads((prev) => (Array.isArray(prev) ? prev : []).map((l) => (getLeadId(l) === leadId ? res.data : l)));
                              }
                            }).catch(() => handleInlinePatch(leadId, { status: 'Lost', type: 'Lost', followupDate: null }));
                          }}
                          className="text-[9px] font-bold px-1.5 py-0.2 rounded border bg-amber-50 hover:bg-rose-50 text-amber-800 hover:text-rose-700 border-amber-300 hover:border-rose-300 transition-colors"
                        >
                          📵 {noPickupCount}x Not Pickup • Mark Lost?
                        </button>
                      ) : null}
                    </div>
                    <div className="text-xs text-slate-500 mt-1 flex flex-wrap items-center gap-1.5">
                      <span className="font-medium text-slate-700">{lead.mobile}</span>
                      <span className="text-slate-300">•</span>
                      <span className="truncate">{lead.city || 'No City'}</span>
                    </div>
                    {hasMobileSocialOrWeb && (
                      <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                        {(rating || reviews) && (
                          mapsUrl ? (
                            <a
                              href={mapsUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200"
                            >
                              <Star size={10} className="fill-amber-400 text-amber-500 shrink-0" />
                              <span>{rating || '-'}</span>
                              {reviews && <span className="text-amber-600">({reviews})</span>}
                            </a>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                              <Star size={10} className="fill-amber-400 text-amber-500 shrink-0" />
                              <span>{rating || '-'}</span>
                              {reviews && <span className="text-amber-600">({reviews})</span>}
                            </span>
                          )
                        )}
                        {(instagramFollowers || instagramUrl) && (
                          instagramUrl ? (
                            <a
                              href={instagramUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              title={instagramFollowers ? `Open Instagram (${instagramFollowers})` : `Open Instagram (${instagramUrl})`}
                              className={`inline-flex items-center rounded bg-fuchsia-50 text-fuchsia-700 border border-fuchsia-200 ${instagramFollowers ? 'gap-1 px-1.5 py-0.5 text-[10px] font-bold' : 'p-1'
                                }`}
                            >
                              <FaInstagram size={10} className="shrink-0 text-fuchsia-600" />
                              {instagramFollowers ? <span>{instagramFollowers}</span> : null}
                            </a>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-fuchsia-50 text-fuchsia-700 border border-fuchsia-200">
                              <FaInstagram size={10} className="shrink-0 text-fuchsia-600" />
                              <span>{instagramFollowers}</span>
                            </span>
                          )
                        )}
                        {facebookUrl && (
                          <a href={facebookUrl} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} className="p-1 rounded bg-blue-50 text-blue-600 border border-blue-200">
                            <FaFacebook size={10} />
                          </a>
                        )}
                        {(youtubeUrl || youtubeSubscribers) && (
                          youtubeUrl ? (
                            <a href={youtubeUrl} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-red-50 text-red-700 border border-red-200">
                              <FaYoutube size={10} className="shrink-0 text-red-600" />
                              {youtubeSubscribers && <span>{youtubeSubscribers}</span>}
                            </a>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-red-50 text-red-700 border border-red-200">
                              <FaYoutube size={10} className="shrink-0 text-red-600" />
                              <span>{youtubeSubscribers}</span>
                            </span>
                          )
                        )}
                        {linkedinUrl && (
                          <a href={linkedinUrl} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} className="p-1 rounded bg-sky-50 text-sky-700 border border-sky-200">
                            <FaLinkedin size={10} />
                          </a>
                        )}
                        {mapsUrl && (
                          <a href={mapsUrl} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} className="p-1 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <MapPin size={10} />
                          </a>
                        )}
                        {websiteUrl && (
                          <a href={websiteUrl} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} className="p-1 rounded bg-cyan-50 text-cyan-700 border border-cyan-200">
                            <Globe size={10} />
                          </a>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-col items-end gap-1.5 shrink-0">
                    <select
                      value={lead.status || 'Pending'}
                      onChange={(e) => handleInlinePatch(leadId, { status: e.target.value })}
                      onClick={(e) => e.stopPropagation()}
                      className={`px-2 py-1 rounded-full text-[11px] font-bold border outline-none max-w-[125px] ${lead.status?.toLowerCase() === 'won'
                          ? 'bg-green-50 text-green-700 border-green-200'
                          : lead.status?.toLowerCase().includes('lost')
                            ? 'bg-slate-100 text-slate-600 border-slate-200'
                            : lead.status?.toLowerCase() === 'new'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-cyan-50 text-cyan-700 border-cyan-200'
                        }`}
                    >
                      <option value="New">New</option>
                      <option value="Pending">Pending</option>
                      <option value="In Process">In Process</option>
                      <option value="Send Detail">Send Detail</option>
                      <option value="Follow-up Letter">Follow-up Letter</option>
                      <option value="Contacted">Contacted</option>
                      <option value="Won">Won</option>
                      <option value="Lost">Lost</option>
                      <option value="Permanently Lost">Permanently Lost</option>
                    </select>
                    <select
                      value={lead.type || 'Cold'}
                      onChange={(e) => handleInlinePatch(leadId, { type: e.target.value })}
                      onClick={(e) => e.stopPropagation()}
                      className={`px-2 py-0.5 rounded text-[11px] font-bold border outline-none ${lead.type?.toLowerCase() === 'hot'
                          ? 'bg-red-50 text-red-600 border-red-200'
                          : lead.type?.toLowerCase() === 'warm'
                            ? 'bg-orange-50 text-orange-600 border-orange-200'
                            : lead.type?.toLowerCase() === 'won'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : lead.type?.toLowerCase() === 'lost'
                                ? 'bg-slate-100 text-slate-600 border-slate-200'
                                : 'bg-blue-50 text-blue-600 border-blue-200'
                        }`}
                    >
                      <option value="Hot">Hot</option>
                      <option value="Warm">Warm</option>
                      <option value="Cold">Cold</option>
                      <option value="Won">Won</option>
                      <option value="Lost">Lost</option>
                    </select>
                  </div>
                </div>

                <div className="text-xs text-slate-500 bg-slate-50/80 border border-slate-100 p-2.5 rounded-lg line-clamp-2 leading-relaxed">
                  {lead.callLogs && lead.callLogs.length > 0
                    ? lead.callLogs[lead.callLogs.length - 1].note
                    : <span className="italic text-slate-400">No notes recorded yet.</span>}
                </div>

                <div className="flex flex-wrap justify-between items-center gap-2 pt-2 border-t border-slate-100 mt-1">
                  <button
                    onClick={() => setViewLogsLead(lead)}
                    className="text-xs uppercase tracking-wider font-bold text-cyan-600 flex items-center gap-1.5 py-1.5"
                  >
                    <FileText size={14} />
                    Logs ({lead.callLogs ? lead.callLogs.length : 0})
                  </button>
                  <div className="flex flex-wrap gap-1.5">
                    <button onClick={(e) => {
                      e.preventDefault();
                      const query = encodeURIComponent(`${lead.name} ${lead.city || ''} ${lead.mobile || ''}`.trim());
                      window.open(`https://www.google.com/search?q=${query}`, '_blank', 'noopener,noreferrer');
                    }} className="min-w-[38px] min-h-[38px] flex items-center justify-center p-2 bg-cyan-50 text-cyan-600 rounded-lg border border-cyan-200 shadow-sm" title="Google Search"><Search size={15} /></button>
                    <button onClick={(e) => handleContactClick(e, lead, 'call')} className="min-w-[38px] min-h-[38px] flex items-center justify-center p-2 bg-blue-50 text-blue-600 rounded-lg border border-blue-200 shadow-sm" title="Call"><FaPhoneAlt size={14} /></button>
                    <button onClick={(e) => handleContactClick(e, lead, 'whatsapp')} className="min-w-[38px] min-h-[38px] flex items-center justify-center p-2 bg-green-50 text-green-600 rounded-lg border border-green-200 shadow-sm" title="WhatsApp"><FaWhatsapp size={17} /></button>
                    <WhatsAppSentTickButton
                      sent={lead.whatsappSent}
                      onToggle={() => {
                        markLeadInteracted(leadId);
                        markWhatsAppSent(lead, !lead.whatsappSent);
                      }}
                      className="min-h-[38px]"
                    />
                    <button onClick={() => { markLeadInteracted(leadId); setScriptModalLead(lead); }} className="min-w-[38px] min-h-[38px] flex items-center justify-center px-2.5 py-2 bg-slate-900 text-white rounded-lg shadow-sm text-[11px] font-bold gap-1" title="Show Full Call Script"><ScrollText size={13} /> Script</button>
                    <button onClick={() => { markLeadInteracted(leadId); setLogModalLead(lead); }} className="min-w-[38px] min-h-[38px] flex items-center justify-center p-2 bg-indigo-50 text-indigo-600 rounded-lg border border-indigo-200 shadow-sm" title="Add Follow-up"><MessageSquarePlus size={16} /></button>
                    <Link
                      to={`/leads/${leadId}`}
                      onClick={() => markLeadInteracted(leadId)}
                      onMouseEnter={prefetchLeadDetail}
                      onTouchStart={prefetchLeadDetail}
                      className="min-w-[38px] min-h-[38px] flex items-center justify-center p-2 bg-slate-800 text-white rounded-lg shadow-sm"
                      title="View Lead Details"
                    >
                      <Eye size={16} />
                    </Link>
                    <button onClick={() => handleDeleteLead(lead._id)} className="min-w-[38px] min-h-[38px] flex items-center justify-center p-2 bg-red-50 text-red-600 rounded-lg border border-red-200 shadow-sm" title="Delete Lead"><Trash2 size={15} /></button>
                  </div>
                </div>
              </div>
            );
          })
        )}
        {filteredLeads.length > visibleCount && (
          <div className="flex items-center justify-center gap-2 pt-2">
            <button
              onClick={() => setVisibleCount(c => c + 50)}
              className="px-4 py-2 bg-white border border-slate-200 text-slate-700 text-xs font-bold rounded-lg shadow-sm"
            >
              Load 50 More ({filteredLeads.length - visibleCount} left)
            </button>
          </div>
        )}
      </div>

      {/* Add Lead Modal */}
      {isAddModalOpen && (
        <AddLeadModal
          onClose={() => setIsAddModalOpen(false)}
          onSuccess={(newLead) => {
            setIsAddModalOpen(false);
            if (newLead) {
              setLeads(prev => [newLead, ...prev]);
            } else {
              fetchLeads();
            }
          }}
        />
      )}

      {/* View Logs Modal */}
      {viewLogsLead && (
        <ViewLogsModal
          lead={viewLogsLead}
          onClose={() => setViewLogsLead(null)}
        />
      )}

      {/* Add Call Log Modal */}
      {logModalLead && (
        <AddCallLogModal
          lead={logModalLead}
          onClose={() => setLogModalLead(null)}
          onSuccess={(updatedLead) => {
            setLogModalLead(null);
            if (updatedLead) {
              setLeads(prev => prev.map(l => l._id === updatedLead._id ? updatedLead : l));
            } else {
              fetchLeads();
            }
          }}
        />
      )}

      {/* Select Contact Modal */}
      {contactActionLead && (
        <SelectContactModal
          lead={contactActionLead}
          actionType={contactActionType}
          onWhatsAppOpened={(targetLead) => {
            markWhatsAppSent(targetLead, true);
            setWhatsappToastLead({ ...targetLead, whatsappSent: true });
          }}
          onClose={() => {
            setContactActionLead(null);
            setContactActionType(null);
          }}
        />
      )}

      {/* Full Call Script Modal */}
      {scriptModalLead && (
        <CallScriptModal
          lead={scriptModalLead}
          onClose={() => setScriptModalLead(null)}
          onLeadUpdated={(updatedLead) => {
            if (updatedLead?._id) {
              setLeads(prev => prev.map(l => getLeadId(l) === getLeadId(updatedLead) ? updatedLead : l));
              setScriptModalLead(updatedLead);
            }
          }}
        />
      )}

      {/* 1-Click WhatsApp Auto-Log Toast */}
      <WhatsAppAutoLogToast
        lead={whatsappToastLead}
        onLogged={(updatedLead) => {
          if (updatedLead?._id) {
            setLeads((prev) => prev.map((l) => (getLeadId(l) === updatedLead._id ? updatedLead : l)));
          }
          setWhatsappToastLead(null);
        }}
        onDismiss={() => setWhatsappToastLead(null)}
      />
    </div>
  );
}

function AddLeadModal({ onClose, onSuccess }) {

  const [step, setStep] = useState(1);
  const modalBodyRef = useRef(null);
  const [formData, setFormData] = useState({
    name: '', ownerName: '', mobile: '', address: '', mapsUrl: '', website: '', city: '', businessType: '', source: 'Website', leadOrigin: '', type: 'Cold', status: 'Pending',
    department: 'tech', isOldData: false,
    followupDate: '', followupNote: '', followupOutcome: '',
    socials: { instagram: '', facebook: '', youtube: '', linkedin: '' }
  });
  const isFollowUpSelected = (formData.status || '').toLowerCase().includes('follow');
  const [loading, setLoading] = useState(false);

  // Step 1 Lead AI Magic Fill states
  const [magicText, setMagicText] = useState('');
  const [extracting, setExtracting] = useState(false);
  const [imagePayload, setImagePayload] = useState(null);
  const [magicFeedback, setMagicFeedback] = useState(null);

  // Step 2 Follow-up AI Call Logger states
  const [followupMagicText, setFollowupMagicText] = useState('');
  const [extractingFollowup, setExtractingFollowup] = useState(false);
  const [followupImagePayload, setFollowupImagePayload] = useState(null);
  const [followupMagicFeedback, setFollowupMagicFeedback] = useState(null);

  const handleImageChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (step === 2) {
      setFollowupMagicFeedback(null);
      try {
        const prepared = await prepareImageForAI(file);
        setFollowupImagePayload(prepared);
      } catch (err) {
        console.error(err);
        setFollowupMagicFeedback({ type: 'error', text: 'Could not read image file.' });
      }
    } else {
      setMagicFeedback(null);
      try {
        const prepared = await prepareImageForAI(file);
        setImagePayload(prepared);
      } catch (err) {
        console.error(err);
        setMagicFeedback({ type: 'error', text: 'Could not read image file. Please try another photo.' });
      }
    }
    e.target.value = '';
  };

  useEffect(() => {
    const handlePaste = async (e) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
        if (items[i].type.indexOf('image') !== -1) {
          const file = items[i].getAsFile();
          if (file) {
            try {
              const prepared = await prepareImageForAI(file);
              if (step === 2) {
                setFollowupMagicFeedback(null);
                setFollowupImagePayload(prepared);
              } else {
                setMagicFeedback(null);
                setImagePayload(prepared);
              }
            } catch (err) {
              console.error(err);
              const errState = { type: 'error', text: 'Failed to read pasted image.' };
              if (step === 2) setFollowupMagicFeedback(errState);
              else setMagicFeedback(errState);
            }
          }
          break;
        }
      }
    };
    document.addEventListener('paste', handlePaste);
    return () => document.removeEventListener('paste', handlePaste);
  }, [step]);

  useEffect(() => {
    if (modalBodyRef.current) {
      modalBodyRef.current.scrollTop = 0;
    }
  }, [step]);

  const handleMagicFill = async () => {
    if (!magicText.trim() && !imagePayload) return;

    // Instant 0ms local text extraction before waiting for Gemini
    let localBase = formData;
    let localFilled = [];
    if (magicText.trim() && !imagePayload) {
      const quickData = clientHeuristicLeadExtract(magicText);
      const quickMerged = mergeMagicFillLeadData(formData, quickData, false);
      localBase = quickMerged.nextFormData;
      localFilled = quickMerged.filledFields;
      if (localFilled.length > 0) {
        setFormData(localBase);
        setMagicFeedback({
          type: 'success',
          text: `Instant-filled ${localFilled.join(', ')}${(!localBase.ownerName || !localBase.businessType) ? ' — enriching remaining details...' : '.'}`
        });
        if (localBase.name && localBase.mobile && localBase.businessType && localBase.ownerName) {
          return;
        }
      }
    }

    setExtracting(true);
    if (localFilled.length === 0) setMagicFeedback(null);
    try {
      const { data } = await extractLeadFromText(
        magicText,
        imagePayload?.base64 || null,
        imagePayload?.mimeType || null
      );

      const { nextFormData, filledFields } = mergeMagicFillLeadData(localBase, data, false);
      const totalFilled = Array.from(new Set([...localFilled, ...filledFields]));
      setFormData(nextFormData);

      if (totalFilled.length > 0) {
        setMagicFeedback({
          type: 'success',
          text: `Auto-filled ${totalFilled.length} field${totalFilled.length > 1 ? 's' : ''}: ${totalFilled.join(', ')}. Review below & Save.`
        });
      } else {
        setMagicFeedback({
          type: 'warning',
          text: 'No clear lead details detected. Try pasting clearer text or a sharper photo.'
        });
      }
    } catch (err) {
      console.error(err);
      if (localFilled.length > 0) {
        setMagicFeedback({
          type: 'warning',
          text: `Instant parser filled (${localFilled.join(', ')}). Review fields below.`
        });
        return;
      }
      const msg = err.response?.data?.message || err.message || 'Failed to extract data. Make sure AI is configured properly.';
      setMagicFeedback({ type: 'error', text: msg });
    } finally {
      setExtracting(false);
    }
  };

  const handleFollowupMagicFill = async () => {
    if (!followupMagicText.trim() && !followupImagePayload) return;
    setExtractingFollowup(true);
    setFollowupMagicFeedback(null);
    try {
      const { data } = await extractLogFromText(
        followupMagicText,
        followupImagePayload?.base64 || null,
        followupImagePayload?.mimeType || null
      );
      const localSched = parseScheduleFromNoteText(followupMagicText || data.note || '');

      const filled = [];
      setFormData(prev => {
        const next = { ...prev };
        if (data.note) {
          next.followupNote = data.note;
          filled.push('Notes');
        }
        if (data.outcome) {
          next.followupOutcome = data.outcome;
          filled.push('Outcome');
        }
        if (['Hot', 'Warm', 'Cold', 'Won', 'Lost'].includes(data.typeAtTime)) {
          next.type = data.typeAtTime;
          filled.push('Type');
        }
        if (['New', 'Pending', 'In Process', 'Send Detail', 'Follow-up Letter', 'Contacted', 'Won', 'Lost', 'Permanently Lost'].includes(data.statusAtTime)) {
          next.status = data.statusAtTime;
          filled.push('Status');
        }
        const resolvedDate = data.nextFollowup || localSched.followupDate;
        const resolvedTime = data.followupTime || localSched.followupTime;
        const resolvedLabel = data.followupLabel || localSched.followupLabel;
        const resolvedImp = Boolean(data.followupImportant || localSched.followupImportant);
        if (resolvedDate) {
          next.followupDate = resolvedDate;
          filled.push('Follow-up Date');
        }
        if (resolvedTime) {
          next.followupTime = resolvedTime;
          filled.push('Time');
        }
        if (resolvedLabel) {
          next.followupLabel = resolvedLabel;
        }
        if (resolvedImp) {
          next.followupImportant = true;
          filled.push('Alarm 🔔');
        }
        return next;
      });

      if (filled.length > 0) {
        setFollowupMagicFeedback({
          type: 'success',
          text: `AI Auto-filled: ${filled.join(', ')}. Review below & Save Lead.`
        });
      } else {
        setFollowupMagicFeedback({
          type: 'warning',
          text: 'Could not extract clear follow-up details. Try dictating clearer notes or dates.'
        });
      }
    } catch (err) {
      console.error(err);
      if (followupMagicText.trim() && !followupImagePayload) {
        const txt = followupMagicText.trim();
        setFormData(prev => ({
          ...prev,
          followupNote: txt,
          type: /\bhot\b/i.test(txt) ? 'Hot' : /\bwarm\b/i.test(txt) ? 'Warm' : prev.type,
        }));
        setFollowupMagicFeedback({
          type: 'warning',
          text: 'AI offline — copied dictated text into Follow-up Notes.'
        });
        return;
      }
      setFollowupMagicFeedback({
        type: 'error',
        text: err.response?.data?.message || 'Failed to extract follow-up details.'
      });
    } finally {
      setExtractingFollowup(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (step === 1 && isFollowUpSelected) {
      setFormData(prev => ({
        ...prev,
        followupDate: prev.followupDate || getOffsetDateStr(1)
      }));
      setStep(2);
      return;
    }

    setLoading(true);
    try {
      const hasFollowupDetails = isFollowUpSelected || Boolean(formData.followupDate || formData.followupNote.trim() || formData.followupOutcome.trim());
      const payload = {
        ...formData,
        followupDate: hasFollowupDetails && formData.followupDate ? formData.followupDate : null,
        followupNote: hasFollowupDetails ? formData.followupNote : '',
        followupOutcome: hasFollowupDetails ? formData.followupOutcome : '',
      };
      const { data } = await createLead(payload);
      onSuccess(data);
    } catch (err) {
      console.error(err);
      alert(err.response?.data?.message || 'Error creating lead');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-50">
      <div className="bg-white border border-border rounded-xl shadow-2xl w-full max-w-md overflow-hidden flex flex-col max-h-[90vh]">
        <div className="flex justify-between items-center p-4 border-b border-border bg-white/50 shrink-0">
          <div>
            <h3 className="font-medium text-lg">
              {step === 2 ? 'Follow-up Form (AI Assist)' : 'Add New Lead'}
            </h3>
            {isFollowUpSelected && (
              <div className="flex items-center gap-1.5 text-[11px] font-semibold mt-0.5">
                <span className={step === 1 ? 'text-purple-700' : 'text-emerald-600'}>
                  {step === 1 ? '1. Lead Details' : '✓ 1. Lead Details'}
                </span>
                <span className="text-slate-300">→</span>
                <span className={step === 2 ? 'text-indigo-700' : 'text-slate-400'}>
                  2. Follow-up &amp; AI Log
                </span>
              </div>
            )}
          </div>
          <button onClick={onClose} className="text-slate-500 hover:text-slate-900 transition-colors">
            <X size={20} />
          </button>
        </div>
        <div ref={modalBodyRef} className="p-5 flex flex-col gap-4 overflow-y-auto custom-scrollbar">
          {step === 1 ? (
            <>

              {/* AI Magic Fill Section */}
              <div className="bg-purple-50 border border-purple-100 rounded-lg p-3">
                <div className="flex justify-between items-center mb-2">
                  <label className="text-xs uppercase tracking-wider text-purple-700 font-bold flex items-center gap-1">
                    <Sparkles size={14} /> AI Magic Fill
                  </label>

                  <div className="flex items-center gap-3">
                    {(magicText || imagePayload) && (
                      <button
                        type="button"
                        onClick={() => { setMagicText(''); setImagePayload(null); setMagicFeedback(null); }}
                        className="text-xs text-slate-500 hover:text-slate-700 font-medium"
                      >
                        Clear
                      </button>
                    )}

                    {/* Image Upload Button */}
                    <label className="cursor-pointer text-purple-600 hover:text-purple-800 transition-colors flex items-center gap-1 text-xs font-semibold">
                      <ImagePlus size={16} />
                      <span>Upload Photo</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={handleImageChange}
                      />
                    </label>
                  </div>
                </div>

                {/* Image Preview */}
                {imagePayload?.preview && (
                  <div className="relative inline-block mb-2">
                    <img src={imagePayload.preview} alt="Preview" className="h-16 rounded border border-purple-500/30 object-cover" />
                    <button
                      type="button"
                      onClick={() => setImagePayload(null)}
                      className="absolute -top-2 -right-2 bg-red-500 text-white rounded-full p-0.5 hover:bg-red-600 shadow-md"
                    >
                      <X size={12} />
                    </button>
                  </div>
                )}

                <div className="flex flex-col sm:flex-row gap-2">
                  <textarea
                    rows="2"
                    className="input-field text-sm resize-none flex-1"
                    placeholder="Paste business info, Google Maps text, WhatsApp message, or image (Ctrl+V)..."
                    value={magicText}
                    onChange={e => setMagicText(e.target.value)}
                  />
                  <button
                    type="button"
                    onClick={handleMagicFill}
                    disabled={extracting || (!magicText.trim() && !imagePayload)}
                    className="bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white rounded-lg px-4 py-2 text-sm font-medium transition-colors flex items-center justify-center shrink-0"
                  >
                    {extracting ? 'Extracting...' : '✨ Fill Form'}
                  </button>
                </div>

                {magicFeedback && (
                  <div className={`mt-2 text-xs px-2.5 py-1.5 rounded-md font-medium ${magicFeedback.type === 'success'
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      : magicFeedback.type === 'warning'
                        ? 'bg-amber-50 text-amber-800 border border-amber-200'
                        : 'bg-red-50 text-red-700 border border-red-200'
                    }`}>
                    {magicFeedback.text}
                  </div>
                )}
              </div>

              <div className="relative py-1">
                <div className="absolute inset-0 flex items-center"><div className="w-full border-t border-border"></div></div>
                <div className="relative flex justify-center text-xs"><span className="bg-white px-2 text-slate-400 uppercase tracking-wider">Review & Edit</span></div>
              </div>

              <form onSubmit={handleSubmit} className="flex flex-col gap-4">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs uppercase tracking-wider text-slate-500 mb-1.5">Business Name</label>
                    <input required type="text" className="input-field" value={formData.name} onChange={e => setFormData({ ...formData, name: e.target.value })} />
                  </div>
                  <div>
                    <label className="block text-xs uppercase tracking-wider text-slate-500 mb-1.5">Mobile</label>
                    <input required type="text" className="input-field" value={formData.mobile} onChange={e => setFormData({ ...formData, mobile: e.target.value })} />
                  </div>
                </div>
                <div>
                  <label className="block text-xs uppercase tracking-wider text-slate-500 mb-1.5">Owner / Contact Name</label>
                  <input type="text" className="input-field" value={formData.ownerName} onChange={e => setFormData({ ...formData, ownerName: e.target.value })} placeholder="e.g. Sandeep Bhai" />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs uppercase tracking-wider text-slate-500 mb-1.5">Business Type</label>
                    <input type="text" className="input-field" value={formData.businessType} onChange={e => setFormData({ ...formData, businessType: e.target.value })} />
                  </div>
                  <div>
                    <label className="block text-xs uppercase tracking-wider text-slate-500 mb-1.5">City</label>
                    <input type="text" className="input-field" value={formData.city} onChange={e => setFormData({ ...formData, city: e.target.value })} placeholder="e.g. Surat" />
                  </div>
                </div>
                <div>
                  <label className="block text-xs uppercase tracking-wider text-slate-500 mb-1.5">Full Address</label>
                  <input type="text" className="input-field" value={formData.address} onChange={e => setFormData({ ...formData, address: e.target.value })} placeholder="e.g. 123 Main G.T Road" />
                </div>
                <div>
                  <label className="block text-xs uppercase tracking-wider text-slate-500 mb-1.5">Google Maps URL</label>
                  <input type="text" className="input-field" value={formData.mapsUrl} onChange={e => setFormData({ ...formData, mapsUrl: e.target.value })} placeholder="e.g. https://google.com/maps/..." />
                </div>
                <div>
                  <label className="block text-xs uppercase tracking-wider text-slate-500 mb-1.5">Website Link</label>
                  <input type="text" className="input-field" value={formData.website} onChange={e => setFormData({ ...formData, website: e.target.value })} placeholder="e.g. https://example.com" />
                </div>

                <details className="group border border-slate-200 rounded-lg bg-slate-50 open:bg-white transition-colors">
                  <summary className="flex items-center justify-between cursor-pointer p-3 font-medium text-slate-700 select-none">
                    <span className="flex items-center gap-2 text-sm"><Sparkles size={16} className="text-purple-500" /> Social Media Links (Optional)</span>
                    <ChevronDown size={18} className="text-slate-400 group-open:-rotate-180 transition-transform duration-200" />
                  </summary>
                  <div className="p-4 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs uppercase tracking-wider text-slate-500 mb-1.5">Instagram</label>
                      <input type="text" className="input-field" value={formData.socials.instagram} onChange={e => setFormData({ ...formData, socials: { ...formData.socials, instagram: e.target.value } })} placeholder="URL or handle" />
                    </div>
                    <div>
                      <label className="block text-xs uppercase tracking-wider text-slate-500 mb-1.5">Facebook</label>
                      <input type="text" className="input-field" value={formData.socials.facebook} onChange={e => setFormData({ ...formData, socials: { ...formData.socials, facebook: e.target.value } })} placeholder="URL or handle" />
                    </div>
                    <div>
                      <label className="block text-xs uppercase tracking-wider text-slate-500 mb-1.5">LinkedIn</label>
                      <input type="text" className="input-field" value={formData.socials.linkedin} onChange={e => setFormData({ ...formData, socials: { ...formData.socials, linkedin: e.target.value } })} placeholder="URL or handle" />
                    </div>
                    <div>
                      <label className="block text-xs uppercase tracking-wider text-slate-500 mb-1.5">YouTube</label>
                      <input type="text" className="input-field" value={formData.socials.youtube} onChange={e => setFormData({ ...formData, socials: { ...formData.socials, youtube: e.target.value } })} placeholder="URL or channel" />
                    </div>
                  </div>
                </details>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs uppercase tracking-wider text-slate-500 mb-1.5">Type</label>
                    <select className="input-field" value={formData.type} onChange={e => setFormData({ ...formData, type: e.target.value })}>
                      <option value="Hot">Hot</option>
                      <option value="Warm">Warm</option>
                      <option value="Cold">Cold</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs uppercase tracking-wider text-slate-500 mb-1.5">Ask For</label>
                    <input
                      type="text"
                      list="ask-for-options-add"
                      className="input-field"
                      value={formData.source}
                      onChange={e => setFormData({ ...formData, source: e.target.value })}
                      placeholder="e.g. Website, Booking Portal, CRM..."
                    />
                    <datalist id="ask-for-options-add">
                      <option value="Website" />
                      <option value="CRM" />
                      <option value="Website+CRM" />
                      <option value="Booking Website" />
                      <option value="E-Commerce Catalog" />
                    </datalist>
                  </div>
                </div>

                <LeadOriginField
                  value={formData.leadOrigin}
                  onChange={(val) => setFormData({ ...formData, leadOrigin: val })}
                />

                <div className="grid grid-cols-2 gap-4 bg-slate-50 p-2.5 rounded-lg border border-slate-200">
                  <div>
                    <label className="block text-xs uppercase tracking-wider text-slate-700 font-bold mb-1.5">Department</label>
                    <select className="input-field bg-white font-semibold" value={formData.department} onChange={e => setFormData({ ...formData, department: e.target.value })}>
                      <option value="tech">💻 Tech Dept</option>
                      <option value="marketing">📢 Marketing Dept</option>
                      <option value="google">📍 Google Dept</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs uppercase tracking-wider text-slate-700 font-bold mb-1.5">Data Era</label>
                    <select className="input-field bg-white font-semibold" value={formData.isOldData ? 'old' : 'new'} onChange={e => setFormData({ ...formData, isOldData: e.target.value === 'old' })}>
                      <option value="new">✨ Active (New System)</option>
                      <option value="old">📦 Old Data Archive</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-xs uppercase tracking-wider text-slate-500 mb-1.5">Initial Status</label>
                  <select
                    className="input-field"
                    value={formData.status}
                    onChange={e => {
                      const newStatus = e.target.value;
                      const willBeFollowUp = newStatus.toLowerCase().includes('follow');
                      setFormData(prev => ({
                        ...prev,
                        status: newStatus,
                        followupDate: willBeFollowUp && !prev.followupDate ? getOffsetDateStr(1) : prev.followupDate
                      }));
                    }}
                  >
                    <option value="New">New</option>
                    <option value="Pending">Pending</option>
                    <option value="In Process">In Process</option>
                    <option value="Send Detail">Send Detail</option>
                    <option value="Follow-up Letter">Follow-up Letter</option>
                    <option value="Contacted">Contacted</option>
                    <option value="Won">Won</option>
                    <option value="Lost">Lost</option>
                    <option value="Permanently Lost">Permanently Lost</option>
                  </select>
                  {isFollowUpSelected && (
                    <p className="text-[11px] text-indigo-600 font-medium mt-1.5 flex items-center gap-1">
                      <Sparkles size={12} /> Click Next to fill out the AI Follow-up form before saving.
                    </p>
                  )}
                </div>

                <div className="mt-4 flex gap-3 justify-end">
                  <button type="button" onClick={onClose} className="btn-secondary">Cancel</button>
                  <button type="submit" disabled={loading} className="btn-primary min-w-[110px]">
                    {isFollowUpSelected ? 'Next →' : (loading ? 'Saving...' : 'Save Lead')}
                  </button>
                </div>
              </form>
            </>
          ) : (
            <>
              {/* Lead Summary Strip */}
              <div className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 truncate">{formData.name}</div>
                  <div className="text-[11px] text-slate-500 truncate">{formData.mobile}{formData.city ? ` • ${formData.city}` : ''}</div>
                </div>
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="text-[11px] font-semibold text-indigo-600 hover:text-indigo-800 shrink-0 px-2 py-1 rounded hover:bg-indigo-50 transition-colors"
                >
                  Edit Lead Info
                </button>
              </div>

              {/* AI Follow-up Auto-Fill Section (matching AI Call Logger) */}
              <div className="bg-indigo-50 border border-indigo-100 rounded-lg p-3">
                <div className="flex justify-between items-center gap-2 mb-2 flex-wrap">
                  <label className="text-xs uppercase tracking-wider text-indigo-700 font-bold flex items-center gap-1">
                    <Sparkles size={14} /> AI Follow-up Fill
                  </label>

                  <div className="flex items-center gap-2">
                    <VoiceDictateButton
                      compact
                      currentText={followupMagicText}
                      onChangeText={setFollowupMagicText}
                    />
                    {(followupMagicText || followupImagePayload) && (
                      <button
                        type="button"
                        onClick={() => { setFollowupMagicText(''); setFollowupImagePayload(null); setFollowupMagicFeedback(null); }}
                        className="text-xs text-slate-500 hover:text-slate-700 font-medium"
                      >
                        Clear
                      </button>
                    )}

                    <label className="cursor-pointer text-indigo-600 hover:text-indigo-800 transition-colors flex items-center gap-1 text-xs font-semibold">
                      <ImagePlus size={16} />
                      <span>Upload Note</span>
                      <input type="file" accept="image/*" className="hidden" onChange={handleImageChange} />
                    </label>
                  </div>
                </div>

                {followupImagePayload?.preview && (
                  <div className="relative inline-block mb-2">
                    <img src={followupImagePayload.preview} alt="Follow-up Note Preview" className="h-16 rounded border border-indigo-200 object-cover" />
                    <button
                      type="button"
                      onClick={() => setFollowupImagePayload(null)}
                      className="absolute -top-2 -right-2 bg-red-500 text-white rounded-full p-0.5 hover:bg-red-600 shadow-md"
                    >
                      <X size={12} />
                    </button>
                  </div>
                )}

                <div className="flex flex-col sm:flex-row gap-2">
                  <textarea
                    rows="2"
                    className="w-full border border-indigo-200 rounded-md p-2 text-sm focus:outline-none focus:ring-1 focus:ring-indigo-400 resize-none flex-1 bg-white placeholder:text-indigo-300"
                    placeholder="Dictate notes or paste WhatsApp/note image (Ctrl+V), e.g. 'Client is hot, send proposal tomorrow...'"
                    value={followupMagicText}
                    onChange={e => setFollowupMagicText(e.target.value)}
                  />
                  <button
                    type="button"
                    onClick={handleFollowupMagicFill}
                    disabled={extractingFollowup || (!followupMagicText.trim() && !followupImagePayload)}
                    className="bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-lg px-3 py-2 text-sm font-semibold transition-colors flex items-center justify-center shrink-0"
                  >
                    {extractingFollowup ? 'Processing...' : '✨ Auto-Fill'}
                  </button>
                </div>

                {followupMagicFeedback && (
                  <div className={`mt-2 text-xs px-2.5 py-1.5 rounded-md font-medium ${followupMagicFeedback.type === 'success'
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      : followupMagicFeedback.type === 'warning'
                        ? 'bg-amber-50 text-amber-800 border border-amber-200'
                        : 'bg-red-50 text-red-700 border border-red-200'
                    }`}>
                    {followupMagicFeedback.text}
                  </div>
                )}
              </div>

              <div className="relative py-0.5">
                <div className="absolute inset-0 flex items-center"><div className="w-full border-t border-border"></div></div>
                <div className="relative flex justify-center text-xs"><span className="bg-white px-2 text-slate-400 uppercase tracking-wider">Follow-up Details</span></div>
              </div>

              <form onSubmit={handleSubmit} className="flex flex-col gap-4">
                <div>
                  <label className="block text-[11px] uppercase tracking-wider font-semibold text-slate-500 mb-1.5">Notes</label>
                  <textarea
                    rows={3}
                    className="w-full border border-slate-200 rounded-md p-2.5 text-sm focus:border-primary focus:outline-none resize-none"
                    placeholder="What did you discuss or what should happen on the follow-up?"
                    value={formData.followupNote}
                    onChange={e => {
                      const val = e.target.value;
                      const updates = { followupNote: val };
                      if (val.toLowerCase().includes('lost') || val.toLowerCase().includes('close')) {
                        updates.status = 'Lost';
                        updates.followupDate = '';
                        updates.followupTime = '';
                        updates.followupImportant = false;
                      } else {
                        const parsedSched = parseScheduleFromNoteText(val);
                        if (parsedSched.matched) {
                          if (parsedSched.followupDate) updates.followupDate = parsedSched.followupDate;
                          if (parsedSched.followupTime) updates.followupTime = parsedSched.followupTime;
                          if (parsedSched.followupLabel) updates.followupLabel = parsedSched.followupLabel;
                          if (parsedSched.followupImportant) updates.followupImportant = true;
                        }
                      }
                      setFormData({ ...formData, ...updates });
                    }}
                  />
                </div>

                <div>
                  <label className="block text-[11px] uppercase tracking-wider font-semibold text-slate-500 mb-1.5">Purpose / Outcome</label>
                  <input
                    type="text"
                    className="w-full border border-slate-200 rounded-md p-2 text-sm bg-white focus:border-primary focus:outline-none"
                    placeholder="e.g. Send proposal, Call back for pricing, Demo sync"
                    value={formData.followupOutcome}
                    onChange={e => setFormData({ ...formData, followupOutcome: e.target.value })}
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] uppercase tracking-wider font-semibold text-slate-500 mb-1.5">Update Type</label>
                    <select
                      className="w-full border border-slate-200 rounded-md p-2 text-sm bg-white focus:border-primary focus:outline-none"
                      value={formData.type}
                      onChange={e => setFormData({ ...formData, type: e.target.value })}
                    >
                      <option value="Hot">Hot</option>
                      <option value="Warm">Warm</option>
                      <option value="Cold">Cold</option>
                      <option value="Won">Won</option>
                      <option value="Lost">Lost</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] uppercase tracking-wider font-semibold text-slate-500 mb-1.5">Update Status</label>
                    <select
                      className="w-full border border-slate-200 rounded-md p-2 text-sm bg-white focus:border-primary focus:outline-none"
                      value={formData.status}
                      onChange={e => setFormData({ ...formData, status: e.target.value })}
                    >
                      <option value="Follow-up Letter">Follow-up Letter</option>
                      <option value="Pending">Pending</option>
                      <option value="In Process">In Process</option>
                      <option value="Send Detail">Send Detail</option>
                      <option value="Contacted">Contacted</option>
                      <option value="Won">Won</option>
                      <option value="Lost">Lost</option>
                      <option value="Permanently Lost">Permanently Lost</option>
                    </select>
                  </div>
                </div>

                <ReminderScheduleFields
                  compact
                  followupDate={formData.followupDate || ''}
                  followupTime={formData.followupTime || ''}
                  followupLabel={formData.followupLabel || ''}
                  followupImportant={Boolean(formData.followupImportant)}
                  onChange={(patch) => setFormData((prev) => ({ ...prev, ...patch }))}
                />

                <div className="mt-2 flex gap-3 justify-between">
                  <button type="button" onClick={() => setStep(1)} className="btn-secondary">
                    ← Back
                  </button>
                  <div className="flex gap-2">
                    <button type="button" onClick={onClose} className="btn-secondary">Cancel</button>
                    <button type="submit" disabled={loading} className="btn-primary min-w-[110px]">
                      {loading ? 'Saving...' : 'Save Lead'}
                    </button>
                  </div>
                </div>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export function ViewLogsModal({ lead, onClose }) {
  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-50">
      <div className="bg-white border border-border rounded-xl shadow-2xl w-full max-w-2xl max-h-[80vh] flex flex-col overflow-hidden">
        <div className="flex justify-between items-center p-4 border-b border-border bg-white/50">
          <div>
            <h3 className="font-medium text-lg text-slate-900">Follow-up Logs</h3>
            <p className="text-xs text-cyan-400 mt-1">{lead.name} • {lead.mobile}</p>
          </div>
          <button onClick={onClose} className="text-slate-500 hover:text-slate-900 transition-colors">
            <X size={20} />
          </button>
        </div>

        <div className="p-5 overflow-y-auto flex-1">
          {(!lead.callLogs || lead.callLogs.length === 0) ? (
            <div className="text-center text-slate-400 py-8">
              No follow-ups recorded yet.
            </div>
          ) : (
            <div className="relative border-l border-slate-300 ml-3 space-y-6">
              {lead.callLogs.map((log, idx) => (
                <div key={idx} className="relative pl-6">
                  {/* Timeline dot */}
                  <div className="absolute w-3 h-3 bg-cyan-500 rounded-full -left-[6.5px] top-1.5 shadow-[0_0_10px_rgba(6,182,212,0.5)]"></div>

                  <div className="bg-white/50 border border-slate-300 rounded-lg p-4">
                    <div className="flex justify-between items-start mb-2">
                      <div className="text-xs text-slate-500 font-medium bg-slate-50 px-2 py-1 rounded">
                        {new Date(log.date).toLocaleString()}
                      </div>
                      <div className="flex gap-2">
                        {log.typeAtTime && <span className={`text-[10px] uppercase tracking-wider font-semibold px-2 py-0.5 rounded-full ${log.typeAtTime.toLowerCase() === 'hot' ? 'bg-red-500/20 text-red-400' : log.typeAtTime.toLowerCase() === 'warm' ? 'bg-orange-500/20 text-orange-400' : 'bg-blue-500/20 text-blue-400'}`}>{log.typeAtTime}</span>}
                        {log.statusAtTime && <span className="text-[10px] uppercase tracking-wider font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">{log.statusAtTime}</span>}
                      </div>
                    </div>
                    <p className="text-sm text-slate-800 mt-2 whitespace-pre-wrap leading-relaxed">
                      {log.note}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="p-4 border-t border-border bg-white/30 flex justify-end">
          <button onClick={onClose} className="btn-secondary">Close</button>
        </div>
      </div>
    </div>
  );
}

export default LeadsList;

export function AddCallLogModal({ lead, onClose, onSuccess }) {
  const [formData, setFormData] = useState({
    note: '',
    typeAtTime: lead.type || 'Cold',
    statusAtTime: lead.status || 'Pending',
    preferredLanguage: lead.preferredLanguage || '',
    nextFollowup: '',
    followupTime: lead.followupTime || '',
    followupLabel: lead.followupLabel || '',
    followupImportant: Boolean(lead.followupImportant),
  });

  const [loading, setLoading] = useState(false);
  const [magicText, setMagicText] = useState('');
  const [extracting, setExtracting] = useState(false);
  const [imagePayload, setImagePayload] = useState(null);
  const [savedLeadForWa, setSavedLeadForWa] = useState(null);
  const [savedNoteForWa, setSavedNoteForWa] = useState('');

  const handleImageChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const prepared = await prepareImageForAI(file);
      setImagePayload(prepared);
    } catch (err) {
      console.error(err);
    }
    e.target.value = '';
  };

  const handleMagicFill = async () => {
    if (!magicText.trim() && !imagePayload) return;
    setExtracting(true);
    try {
      const { data } = await extractLogFromText(
        magicText,
        imagePayload?.base64 || null,
        imagePayload?.mimeType || null
      );
      const localSched = parseScheduleFromNoteText(magicText || data.note || '');
      const resolvedDate = data.nextFollowup || localSched.followupDate;
      const resolvedTime = data.followupTime || localSched.followupTime;
      const resolvedLabel = data.followupLabel || localSched.followupLabel;
      const resolvedImp = Boolean(data.followupImportant || localSched.followupImportant);

      setFormData(prev => ({
        ...prev,
        note: data.note || prev.note,
        typeAtTime: ['Hot', 'Warm', 'Cold', 'Won', 'Lost'].includes(data.typeAtTime) ? data.typeAtTime : prev.typeAtTime,
        statusAtTime: ['Pending', 'In Process', 'Send Detail', 'Follow-up Letter', 'Contacted', 'Won', 'Lost'].includes(data.statusAtTime) ? data.statusAtTime : prev.statusAtTime,
        nextFollowup: resolvedDate || prev.nextFollowup,
        followupTime: resolvedTime || prev.followupTime,
        followupLabel: resolvedLabel || prev.followupLabel,
        followupImportant: resolvedImp || prev.followupImportant,
      }));
      setMagicText('');
      setImagePayload(null);
    } catch (err) {
      console.error(err);
      alert(err.response?.data?.message || 'Failed to extract data. Make sure AI is configured properly.');
    } finally {
      setExtracting(false);
    }
  };

  const existingNoPickupCount = countNoPickupLogs(lead?.callLogs);
  const isClosedModalLead = ['won', 'lost', 'permanently lost'].includes(String(lead?.status || '').toLowerCase());

  const handleMarkLostNotPickupNow = async () => {
    if (loading) return;
    if (
      !window.confirm(
        `📵 ${lead.name} has ${existingNoPickupCount} "No Response / Not Pickup" logs.\n\nMark this lead as Lost (Not Pickup)?`
      )
    ) {
      return;
    }
    setLoading(true);
    try {
      const { data } = await addCallLog(lead._id, {
        note: `Lost (Not Pickup) — Called ${existingNoPickupCount} times, no response.`,
        typeAtTime: 'Lost',
        statusAtTime: 'Lost',
        nextFollowup: null,
        outcome: 'Lost (Not Pickup)',
      });
      onSuccess(data);
    } catch (err) {
      console.error(err);
      alert(err.response?.data?.message || 'Error marking lead lost');
    } finally {
      setLoading(false);
    }
  };

  const saveCallLogAndMaybeWhatsApp = async (openWaAfter = false) => {
    if (!formData.note.trim()) return;
    setLoading(true);
    const submittedNote = formData.note.trim();
    try {
      const parsedSched = parseScheduleFromNoteText(submittedNote);
      const effectiveNextDate = formData.nextFollowup || parsedSched.followupDate || '';
      const effectiveTime = effectiveNextDate ? (formData.followupTime || parsedSched.followupTime || '') : '';
      const effectiveLabel = effectiveNextDate ? (formData.followupLabel || parsedSched.followupLabel || '') : '';
      const effectiveImp = effectiveNextDate ? Boolean(formData.followupImportant || parsedSched.followupImportant) : false;

      const resolved = resolveNotPickupLostPrompt({
        lead,
        note: submittedNote,
        status: formData.statusAtTime,
        type: formData.typeAtTime,
        nextFollowup: effectiveNextDate,
      });
      const { data } = await addCallLog(lead._id, {
        note: resolved.note,
        typeAtTime: resolved.type,
        statusAtTime: resolved.status,
        preferredLanguage: formData.preferredLanguage || '',
        outcome: resolved.outcome || '',
        nextFollowup: resolved.nextFollowup || null,
        followupTime: resolved.nextFollowup ? effectiveTime : '',
        followupLabel: resolved.nextFollowup ? effectiveLabel : '',
        followupImportant: resolved.nextFollowup ? effectiveImp : false,
      });
      if (openWaAfter && !resolved.markedLostNotPickup) {
        setSavedNoteForWa(resolved.note);
        setSavedLeadForWa(data);
      } else {
        onSuccess(data);
      }
    } catch (err) {
      console.error(err);
      alert(err.response?.data?.message || 'Error saving follow-up log');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    await saveCallLogAndMaybeWhatsApp(false);
  };

  if (savedLeadForWa) {
    return (
      <SelectContactModal
        lead={savedLeadForWa}
        actionType="whatsapp"
        messageType="call_based"
        initialCallNote={savedNoteForWa}
        onWhatsAppOpened={() => {
          updateLead(savedLeadForWa._id, { whatsappSent: true })
            .then((res) => onSuccess(res.data || { ...savedLeadForWa, whatsappSent: true }))
            .catch(() => onSuccess({ ...savedLeadForWa, whatsappSent: true }));
        }}
        onClose={() => onSuccess(savedLeadForWa)}
      />
    );
  }

  return (
    <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4 z-50">
      <div className="bg-white border border-slate-200 rounded-xl shadow-2xl w-full max-w-md overflow-hidden flex flex-col max-h-[90vh]">
        <div className="flex justify-between items-center p-4 border-b border-slate-100 bg-slate-50">
          <div>
            <h3 className="font-bold text-slate-800">Add Follow-up</h3>
            <p className="text-[11px] text-slate-500 font-medium">for {lead.name}</p>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-700 transition-colors">
            <X size={20} />
          </button>
        </div>

        <div className="p-5 flex flex-col gap-4 overflow-y-auto">
          {/* AI Magic Fill Section */}
          <div className="bg-indigo-50 border border-indigo-100 rounded-lg p-3">
            <div className="flex justify-between items-center gap-2 mb-2 flex-wrap">
              <label className="text-xs uppercase tracking-wider text-indigo-700 font-bold flex items-center gap-1">
                <Sparkles size={14} /> AI Call Logger
              </label>

              <div className="flex items-center gap-2">
                <VoiceDictateButton
                  compact
                  currentText={magicText}
                  onChangeText={setMagicText}
                />
                <label className="cursor-pointer text-indigo-600 hover:text-indigo-800 transition-colors flex items-center gap-1 text-xs font-semibold">
                  <ImagePlus size={16} />
                  <span>Upload Note</span>
                  <input type="file" accept="image/*" className="hidden" onChange={handleImageChange} />
                </label>
              </div>
            </div>

            {imagePayload?.preview && (
              <div className="relative inline-block mb-2">
                <img src={imagePayload.preview} alt="Preview" className="h-16 rounded border border-indigo-200 object-cover" />
                <button
                  type="button"
                  onClick={() => setImagePayload(null)}
                  className="absolute -top-2 -right-2 bg-red-500 text-white rounded-full p-0.5 hover:bg-red-600 shadow-md"
                >
                  <X size={12} />
                </button>
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2">
              <textarea
                rows="2"
                className="w-full border border-indigo-200 rounded-md p-2 text-sm focus:outline-none focus:ring-1 focus:ring-indigo-400 resize-none flex-1 bg-white placeholder:text-indigo-300"
                placeholder="Dictate your notes e.g. 'Client is hot, send details...'"
                value={magicText}
                onChange={e => setMagicText(e.target.value)}
              />
              <button
                type="button"
                onClick={handleMagicFill}
                disabled={extracting || (!magicText.trim() && !imagePayload)}
                className="bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-lg px-3 py-2 text-sm font-semibold transition-colors flex items-center justify-center shrink-0"
              >
                {extracting ? 'Processing...' : '✨ Auto-Fill'}
              </button>
            </div>
          </div>

          <form id="callLogForm" onSubmit={handleSubmit} className="flex flex-col gap-4">
            {existingNoPickupCount >= 2 && !isClosedModalLead && (
              <div className={`rounded-lg px-3 py-2 border flex items-center justify-between gap-2 text-xs ${
                existingNoPickupCount >= 3
                  ? 'bg-rose-50 border-rose-200 text-rose-800'
                  : 'bg-amber-50 border-amber-200 text-amber-800'
              }`}>
                <span className="font-semibold">
                  📵 {existingNoPickupCount} unanswered attempt{existingNoPickupCount > 1 ? 's' : ''} logged
                  {existingNoPickupCount >= 3 ? ' — mark Lost (Not Pickup)?' : ' (next = 3rd attempt)'}
                </span>
                {existingNoPickupCount >= 3 && (
                  <button
                    type="button"
                    onClick={handleMarkLostNotPickupNow}
                    className="shrink-0 px-2.5 py-1 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold transition-colors"
                  >
                    Mark Lost
                  </button>
                )}
              </div>
            )}
            <CallOutcomeQuickBar
              selectedDate={formData.nextFollowup}
              onSelectDate={(dateStr) => setFormData((prev) => ({ ...prev, nextFollowup: dateStr }))}
              onApplyPreset={(preset) =>
                setFormData((prev) => ({
                  ...prev,
                  note: preset.note,
                  statusAtTime: preset.status || prev.statusAtTime,
                  typeAtTime: preset.type || prev.typeAtTime,
                  nextFollowup: preset.days ? getOffsetDateStr(preset.days) : '',
                }))
              }
            />

            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label className="block text-[11px] uppercase tracking-wider font-semibold text-slate-500">Notes</label>
                <VoiceDictateButton
                  compact
                  currentText={formData.note}
                  onChangeText={(spoken) => {
                    const updates = { note: spoken };
                    const parsedSched = parseScheduleFromNoteText(spoken);
                    if (parsedSched.matched) {
                      if (parsedSched.followupDate) updates.nextFollowup = parsedSched.followupDate;
                      if (parsedSched.followupTime) updates.followupTime = parsedSched.followupTime;
                      if (parsedSched.followupLabel) updates.followupLabel = parsedSched.followupLabel;
                      if (parsedSched.followupImportant) updates.followupImportant = true;
                    }
                    setFormData((prev) => ({ ...prev, ...updates }));
                  }}
                />
              </div>
              <textarea
                required
                rows={3}
                className="w-full border border-slate-200 rounded-md p-2 text-sm focus:border-primary focus:outline-none resize-none"
                placeholder="What did you discuss?"
                value={formData.note}
                onChange={e => {
                  const val = e.target.value;
                  const updates = { note: val };
                  if (val.toLowerCase().includes('lost') || val.toLowerCase().includes('close')) {
                    updates.statusAtTime = 'Lost';
                    updates.nextFollowup = '';
                    updates.followupTime = '';
                    updates.followupImportant = false;
                  } else {
                    const parsedSched = parseScheduleFromNoteText(val);
                    if (parsedSched.matched) {
                      if (parsedSched.followupDate) updates.nextFollowup = parsedSched.followupDate;
                      if (parsedSched.followupTime) updates.followupTime = parsedSched.followupTime;
                      if (parsedSched.followupLabel) updates.followupLabel = parsedSched.followupLabel;
                      if (parsedSched.followupImportant) updates.followupImportant = true;
                    }
                  }
                  setFormData({ ...formData, ...updates });
                }}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] uppercase tracking-wider font-semibold text-slate-500 mb-1.5">Update Type</label>
                <select className="w-full border border-slate-200 rounded-md p-2 text-sm bg-white focus:border-primary focus:outline-none" value={formData.typeAtTime} onChange={e => {
                  const val = e.target.value;
                  const updates = { typeAtTime: val };
                  if (val === 'Lost' && !formData.note.trim()) {
                    updates.note = 'Lost - Future needs / Not interested';
                  }
                  setFormData({ ...formData, ...updates });
                }}>
                  <option value="Hot">Hot</option>
                  <option value="Warm">Warm</option>
                  <option value="Cold">Cold</option>
                  <option value="Won">Won</option>
                  <option value="Lost">Lost</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] uppercase tracking-wider font-semibold text-slate-500 mb-1.5">Update Status</label>
                <select
                  className="w-full border border-slate-200 rounded-md p-2 text-sm bg-white focus:border-primary focus:outline-none"
                  value={formData.statusAtTime}
                  onChange={e => {
                    const val = e.target.value;
                    const updates = { statusAtTime: val };
                    if ((val === 'Lost' || val === 'Permanently Lost') && !formData.note.trim()) {
                      updates.note = 'Lost - Future needs / Not interested';
                    }
                    setFormData({ ...formData, ...updates });
                  }}
                >
                  <option value="Pending">Pending</option>
                  <option value="In Process">In Process</option>
                  <option value="Send Detail">Send Detail</option>
                  <option value="Follow-up Letter">Follow-up Letter</option>
                  <option value="Contacted">Contacted</option>
                  <option value="Won">Won</option>
                  <option value="Lost">Lost</option>
                  <option value="Permanently Lost">Permanently Lost</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[11px] uppercase tracking-wider font-semibold text-slate-500 mb-1.5">Client Spoke In (WhatsApp Language)</label>
              <div className="grid grid-cols-3 gap-1.5">
                {[
                  { id: '', label: 'Auto' },
                  { id: 'gujarati', label: '🇮🇳 ગુજરાતી' },
                  { id: 'english', label: '🇬🇧 English' },
                ].map((opt) => (
                  <button
                    key={opt.id || 'auto'}
                    type="button"
                    onClick={() => setFormData((prev) => ({ ...prev, preferredLanguage: opt.id }))}
                    className={`py-1.5 px-2 rounded-lg text-xs font-bold border transition-all ${
                      (formData.preferredLanguage || '') === opt.id
                        ? opt.id === 'gujarati'
                          ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                          : opt.id === 'english'
                          ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                          : 'bg-slate-900 text-white border-slate-900 shadow-xs'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <ReminderScheduleFields
              compact
              followupDate={formData.nextFollowup}
              followupTime={formData.followupTime}
              followupLabel={formData.followupLabel}
              followupImportant={formData.followupImportant}
              onChange={(patch) => {
                setFormData((prev) => ({
                  ...prev,
                  ...(patch.followupDate !== undefined ? { nextFollowup: patch.followupDate } : {}),
                  ...(patch.followupTime !== undefined ? { followupTime: patch.followupTime } : {}),
                  ...(patch.followupLabel !== undefined ? { followupLabel: patch.followupLabel } : {}),
                  ...(patch.followupImportant !== undefined ? { followupImportant: Boolean(patch.followupImportant) } : {}),
                }));
              }}
            />
          </form>
        </div>

        <div className="p-4 border-t border-slate-100 bg-slate-50 flex flex-wrap gap-2 justify-end mt-auto">
          <button type="button" onClick={onClose} className="px-3.5 py-2 text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 font-medium text-sm transition-colors">Cancel</button>
          <button
            type="button"
            disabled={loading || !formData.note.trim()}
            onClick={() => saveCallLogAndMaybeWhatsApp(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#25D366] hover:bg-[#128C7E] text-white rounded-lg font-bold text-sm transition-colors disabled:opacity-50"
          >
            <FaWhatsapp size={15} />
            <span>{loading ? 'Saving...' : 'Save & WhatsApp'}</span>
          </button>
          <button type="submit" form="callLogForm" disabled={loading} className="px-4 py-2 bg-slate-900 text-white rounded-lg hover:bg-slate-800 font-medium text-sm transition-colors min-w-[95px]">
            {loading ? 'Saving...' : 'Save Log'}
          </button>
        </div>
      </div>
    </div>
  );
}
