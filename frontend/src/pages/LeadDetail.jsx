import { useState, useEffect, useMemo, useContext, lazy, Suspense } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { AuthContext } from '../context/AuthContext';
import { ArrowLeft, Phone, PhoneCall, PhoneMissed, Calendar, Clock, MapPin, Briefcase, Activity, Sparkles, BrainCircuit, MessageSquare, Target, Globe, Tags, X, Edit, Trash2, ImagePlus, Star, Search, ChevronDown, Copy, RefreshCw, Send, ArrowRight, User, Lightbulb, Wrench, Check, FileCheck2, BellRing, ScrollText } from 'lucide-react';
import { FaInstagram, FaFacebook, FaYoutube, FaLinkedin, FaWhatsapp } from 'react-icons/fa';
import { getLead, addCallLog, updateCallLog, deleteCallLog, updateLead, getLeadAiInsight, generateLeadAiReply, generateLeadCallingKit, extractLeadFromText, extractLogFromText, autoCleanLead, extractSocialProfiles, deleteLead, getCachedLeadById, getCachedLeads, prefetchLeadById } from '../api/apiClient';
import { useScrollRestore, saveScrollNow, setLastActiveLeadId } from '../hooks/useScrollRestore';
import { extractMobileNumbers, getLeadWhatsAppMessage, openWhatsAppChat, dialPhoneNumber, getOffsetDateStr, shouldShowDeptBadge, getCleanOwnerName, buildDefaultCallingKit, formatWhatsAppPointWise, formatCallScriptSections, formatCallScriptPointWiseText, buildGentleNudgeWhatsAppMessage, buildPostCallSummaryWhatsAppMessage, buildMiniProposalWhatsAppMessage, formatReminderTimeDisplay, countNoPickupLogs, isLostNotPickupLead, resolveNotPickupLostPrompt, parseScheduleFromNoteText } from '../utils/contactUtils';
import SelectContactModal from '../components/Modals/SelectContactModal';
import CallScriptModal from '../components/Modals/CallScriptModal';
import WhatsAppAutoLogToast from '../components/WhatsAppAutoLogToast';
import WhatsAppSentTickButton from '../components/WhatsAppSentTickButton';
import CallOutcomeQuickBar from '../components/CallOutcomeQuickBar';
import ReminderScheduleFields from '../components/ReminderScheduleFields';
import VoiceDictateButton from '../components/VoiceDictateButton';

const UpdateLeadModal = lazy(() => import('../components/Modals/UpdateLeadModal'));

function LeadDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useContext(AuthContext);
  const cachedMatch = getCachedLeadById(id);
  const [lead, setLead] = useState(cachedMatch);
  const [loading, setLoading] = useState(!cachedMatch);
  const [error, setError] = useState(null);
  const [isUpdateModalOpen, setIsUpdateModalOpen] = useState(false);
  const [isScriptModalOpen, setIsScriptModalOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  
  // Call Log Form
  const [note, setNote] = useState('');
  const [logType, setLogType] = useState(cachedMatch?.type || 'Cold');
  const [logStatus, setLogStatus] = useState(cachedMatch?.status || 'Pending');
  const [logPreferredLanguage, setLogPreferredLanguage] = useState(cachedMatch?.preferredLanguage || '');
  const [nextFollowup, setNextFollowup] = useState(() => {
    if (cachedMatch?.followupDate) {
      const d = new Date(cachedMatch.followupDate);
      if (!isNaN(d.getTime())) return d.toISOString().split('T')[0];
    }
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    return tomorrow.toISOString().split('T')[0];
  });
  const [followupTime, setFollowupTime] = useState(cachedMatch?.followupTime || '');
  const [followupLabel, setFollowupLabel] = useState(cachedMatch?.followupLabel || '');
  const [followupImportant, setFollowupImportant] = useState(Boolean(cachedMatch?.followupImportant));
  const [editingLogId, setEditingLogId] = useState(null);

  // Advanced Log Filters
  const [logSearch, setLogSearch] = useState('');
  const [logFilterType, setLogFilterType] = useState('');
  const [logFilterStatus, setLogFilterStatus] = useState('');

  // AI Call Logger
  const [magicLogText, setMagicLogText] = useState('');
  const [extractingLog, setExtractingLog] = useState(false);
  const [logImageFile, setLogImageFile] = useState(null);
  const [logImagePreview, setLogImagePreview] = useState(null);
  const [savingLog, setSavingLog] = useState(false);
  const [extractingSocials, setExtractingSocials] = useState(false);

  // Tags State
  const [tagInput, setTagInput] = useState('');

  const [contactActionType, setContactActionType] = useState(null);
  const [contactMessageType, setContactMessageType] = useState('auto');
  const [whatsappCallNote, setWhatsappCallNote] = useState('');
  const [whatsappToastLead, setWhatsappToastLead] = useState(null);

  useScrollRestore('main-scroll-container', loading, id);

  const handleAddTag = async (e) => {
    if (e.key === 'Enter' && tagInput.trim()) {
      e.preventDefault();
      const newTag = tagInput.trim();
      if (!lead.tags?.includes(newTag)) {
        const updatedTags = [...(lead.tags || []), newTag];
        try {
          const { data } = await updateLead(id, { tags: updatedTags });
          setLead(data);
          setTagInput('');
        } catch (err) {
          console.error(err);
          alert('Failed to add tag');
        }
      } else {
        setTagInput('');
      }
    }
  };

  const handleRemoveTag = async (tagToRemove) => {
    const updatedTags = lead.tags.filter(t => t !== tagToRemove);
    try {
      const { data } = await updateLead(id, { tags: updatedTags });
      setLead(data);
    } catch (err) {
      console.error(err);
      alert('Failed to remove tag');
    }
  };

  // AI Insight State
  const [aiInsight, setAiInsight] = useState(() => (cachedMatch?.lastAiInsight?.summary ? cachedMatch.lastAiInsight : null));
  const [loadingAi, setLoadingAi] = useState(false);

  // AI Reply Helper State
  const [clientReplyText, setClientReplyText] = useState('');
  const [aiReplyResult, setAiReplyResult] = useState(null);
  const [loadingReply, setLoadingReply] = useState(false);

  // Calling Playbook (IG Followers, Lead Facts, What We Build, Full Call Script)
  const [editingPlaybook, setEditingPlaybook] = useState(false);
  const [savingPlaybook, setSavingPlaybook] = useState(false);
  const [generatingCallingKit, setGeneratingCallingKit] = useState(false);
  const [scriptLang, setScriptLang] = useState(() => cachedMatch?.preferredLanguage || 'gujarati'); // 'gujarati' | 'english'
  const [playbookDraft, setPlaybookDraft] = useState({
    instagramFollowers: '',
    leadFacts: '',
    whatToBuild: '',
    callScriptEnglish: '',
    callScriptGujarati: '',
  });

  const generateAiInsight = async (forceRefresh = false) => {
    setLoadingAi(true);
    try {
      const { data } = await getLeadAiInsight(id, forceRefresh);
      setAiInsight(data);
    } catch (e) {
      console.error(e);
      const isRateLimit = e.response?.status === 429 || e.response?.data?.message?.includes('429') || e.response?.data?.message?.includes('quota');
      if (isRateLimit) {
        alert('Google API Rate Limit Reached! The free tier allows 15 requests per minute. Please wait 30 seconds and try again.');
      } else {
        alert('Failed to generate AI Insight. Make sure your API key is valid.');
      }
    } finally {
      setLoadingAi(false);
    }
  };

  const handleGenerateAiReply = async () => {
    if (!clientReplyText.trim() || loadingReply) return;
    setLoadingReply(true);
    try {
      const { data } = await generateLeadAiReply(id, clientReplyText.trim());
      setAiReplyResult(data);
    } catch (e) {
      console.error(e);
      const isRateLimit = e.response?.status === 429 || e.response?.data?.message?.includes('429') || e.response?.data?.message?.includes('quota');
      if (isRateLimit) {
        alert('AI rate limit reached — please wait a few seconds and try again.');
      } else {
        alert(e.response?.data?.message || 'Failed to draft reply.');
      }
    } finally {
      setLoadingReply(false);
    }
  };

  const markWhatsAppSent = async (sentVal = true) => {
    const nextVal = Boolean(sentVal);
    setLead((prev) => (prev ? { ...prev, whatsappSent: nextVal } : prev));
    try {
      const { data } = await updateLead(id, { whatsappSent: nextVal });
      if (data?._id) setLead(data);
    } catch (err) {
      console.error('Failed to update whatsappSent:', err);
    }
  };

  const handleSendCustomWhatsApp = (message) => {
    const numbers = extractMobileNumbers(lead?.mobile);
    if (numbers.length === 0) {
      alert('No valid mobile number found.');
      return;
    }
    if (openWhatsAppChat(numbers[0], message)) {
      markWhatsAppSent(true);
      setWhatsappToastLead({ ...lead, whatsappSent: true });
    }
  };

  const callCount = Array.isArray(lead?.callLogs) ? lead.callLogs.length : 0;
  const noPickupCount = useMemo(() => countNoPickupLogs(lead?.callLogs), [lead?.callLogs]);
  const lostByNotPickup = useMemo(() => isLostNotPickupLead(lead), [lead]);
  const isClosedLead = ['won', 'lost', 'permanently lost'].includes(String(lead?.status || '').toLowerCase());

  const handleMarkLostNotPickupDirect = async () => {
    if (!lead || savingLog) return;
    if (
      !window.confirm(
        `📵 ${lead.name} has ${noPickupCount} "No Response / Not Pickup" logs.\n\nMark this lead as Lost (Not Pickup)?`
      )
    ) {
      return;
    }
    setSavingLog(true);
    try {
      const { data } = await addCallLog(id, {
        note: `Lost (Not Pickup) — Called ${noPickupCount} times, no response.`,
        typeAtTime: 'Lost',
        statusAtTime: 'Lost',
        nextFollowup: null,
        outcome: 'Lost (Not Pickup)',
      });
      setLead(data);
      setLogType('Lost');
      setLogStatus('Lost');
      setNextFollowup('');
    } catch (err) {
      console.error(err);
      alert(err.response?.data?.message || 'Failed to mark lead as Lost (Not Pickup).');
    } finally {
      setSavingLog(false);
    }
  };
  const savedScriptLogCount = Number(lead?.socials?.callScriptLogCount || 0);
  const hasFreshSavedScript = callCount <= savedScriptLogCount;
  const defaultCallingKit = useMemo(() => buildDefaultCallingKit(lead), [lead]);
  const displayLeadFacts = (hasFreshSavedScript && lead?.socials?.leadFacts?.trim()) || defaultCallingKit.leadFacts;
  const displayWhatToBuild = lead?.socials?.whatToBuild?.trim() || defaultCallingKit.whatToBuild;
  const savedEn = hasFreshSavedScript ? (lead?.socials?.callScriptEnglish?.trim() || lead?.socials?.callScript?.trim()) : '';
  const savedGu = hasFreshSavedScript ? lead?.socials?.callScriptGujarati?.trim() : '';
  const englishScript = savedEn || defaultCallingKit.callScriptEnglish || defaultCallingKit.callScript;
  const gujaratiScript = savedGu || defaultCallingKit.callScriptGujarati || defaultCallingKit.callScript;
  const hasSavedEnglish = Boolean(savedEn);
  const hasSavedGujarati = Boolean(savedGu);
  const activeScriptTab = scriptLang === 'gujarati' || !hasSavedEnglish ? scriptLang : 'english';
  const displayCallScript = activeScriptTab === 'gujarati' ? gujaratiScript : englishScript;
  const parsedScriptSections = useMemo(() => formatCallScriptSections(displayCallScript), [displayCallScript]);
  const formattedSheetWhatsApp = useMemo(
    () => (lead?.socials?.whatsappMessage ? formatWhatsAppPointWise(lead.socials.whatsappMessage) : ''),
    [lead?.socials?.whatsappMessage]
  );
  const displayIgFollowers = lead?.socials?.instagramFollowers && !/unverified|ig blocked|ig link/i.test(lead.socials.instagramFollowers)
    ? lead.socials.instagramFollowers.trim()
    : '';

  const openPlaybookEditor = () => {
    setPlaybookDraft({
      instagramFollowers: lead?.socials?.instagramFollowers || '',
      leadFacts: displayLeadFacts || '',
      whatToBuild: displayWhatToBuild || '',
      callScriptEnglish: englishScript || '',
      callScriptGujarati: gujaratiScript || '',
    });
    setEditingPlaybook(true);
  };

  const handleSavePlaybook = async () => {
    if (savingPlaybook) return;
    setSavingPlaybook(true);
    try {
      const nextSocials = {
        ...(lead?.socials || {}),
        instagramFollowers: playbookDraft.instagramFollowers.trim(),
        leadFacts: playbookDraft.leadFacts.trim(),
        whatToBuild: playbookDraft.whatToBuild.trim(),
        callScriptEnglish: playbookDraft.callScriptEnglish.trim(),
        callScriptGujarati: playbookDraft.callScriptGujarati.trim(),
        callScript: playbookDraft.callScriptEnglish.trim() || playbookDraft.callScriptGujarati.trim(),
        callScriptLogCount: Array.isArray(lead?.callLogs) ? lead.callLogs.length : 0,
      };
      const { data } = await updateLead(id, { socials: nextSocials });
      setLead(data);
      setEditingPlaybook(false);
    } catch (err) {
      console.error(err);
      alert(err.response?.data?.message || 'Failed to save calling playbook.');
    } finally {
      setSavingPlaybook(false);
    }
  };

  const handleGenerateCallingKit = async () => {
    if (generatingCallingKit) return;
    setGeneratingCallingKit(true);
    try {
      const { data } = await generateLeadCallingKit(id);
      if (data) setLead(data);
    } catch (e) {
      console.error(e);
      const isRateLimit = e.response?.status === 429 || e.response?.data?.message?.includes('429') || e.response?.data?.message?.includes('quota');
      if (isRateLimit) {
        alert('AI rate limit reached — please wait 30 seconds and try again.');
      } else {
        alert(e.response?.data?.message || 'Failed to generate AI calling script.');
      }
    } finally {
      setGeneratingCallingKit(false);
    }
  };

  const handleExtractSocials = async () => {
    try {
      setExtractingSocials(true);
      const res = await extractSocialProfiles(id);
      setLead(res.data);
    } catch (e) {
      console.error(e);
      const isRateLimit = e.response?.status === 429 || e.response?.data?.message?.includes('429') || e.response?.data?.message?.includes('quota');
      if (isRateLimit) {
        alert('Google API Rate Limit Reached! The free tier allows 15 requests per minute. Please wait 30 seconds and try again.');
      } else {
        alert('Failed to extract social profiles. Make sure API key is valid.');
      }
    } finally {
      setExtractingSocials(false);
    }
  };

  useEffect(() => {
    const freshCached = getCachedLeadById(id);
    if (freshCached) {
      setLead(freshCached);
      setLogType(freshCached.type || 'Cold');
      setLogStatus(freshCached.status || 'Pending');
      setLogPreferredLanguage(freshCached.preferredLanguage || '');
      setAiInsight(freshCached.lastAiInsight?.summary ? freshCached.lastAiInsight : null);
      setLoading(false);
    } else {
      setAiInsight(null);
    }
    setAiReplyResult(null);
    setClientReplyText('');
    fetchLead(Boolean(freshCached));

    let lastFetchAt = Date.now();
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastFetchAt > 60000) {
        lastFetchAt = Date.now();
        fetchLead(true);
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [id]);

  const fetchLead = async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      setError(null);
      if (!id || id === '[object Object]' || id === 'undefined' || id === 'null') {
        setError('Invalid lead identifier. Please return to the leads list.');
        setLoading(false);
        return;
      }
      let { data } = await getLead(id);

      // Render lead data immediately to avoid holding user on loading screen
      setLead(data);
      if (!silent) {
        setLogType(data.type || 'Cold');
        setLogStatus(data.status || 'Pending');
        setLogPreferredLanguage(data.preferredLanguage || '');
        if (data.preferredLanguage) setScriptLang(data.preferredLanguage);
        if (data.followupDate) {
          const d = new Date(data.followupDate);
          if (!isNaN(d.getTime())) {
            setNextFollowup(d.toISOString().split('T')[0]);
          } else {
            setNextFollowup('');
          }
        } else {
          const tomorrow = new Date();
          tomorrow.setDate(tomorrow.getDate() + 1);
          setNextFollowup(tomorrow.toISOString().split('T')[0]);
        }
        setFollowupTime(data.followupTime || '');
        setFollowupLabel(data.followupLabel || '');
        setFollowupImportant(Boolean(data.followupImportant));
      }
      if (data.lastAiInsight?.summary) {
        setAiInsight(data.lastAiInsight);
      }

      setLoading(false);

      // Asynchronously trigger auto-clean in background without blocking the UI
      if (!data.city || !data.businessType) {
        const cooldown = localStorage.getItem('ai_cooldown_until');
        if (!cooldown || Date.now() > parseInt(cooldown)) {
          autoCleanLead(id)
            .then(cleanRes => {
              if (cleanRes?.data) {
                setLead(prev => ({ ...prev, ...cleanRes.data }));
              }
            })
            .catch(e => {
              console.error("Auto clean failed", e);
              if (e.response?.status === 429) {
                localStorage.setItem('ai_cooldown_until', Date.now() + 60000);
              }
            });
        }
      }
    } catch (err) {
      console.error('Error fetching lead:', err);
      setError(err.response?.data?.message || 'Failed to load enterprise profile. The lead could not be retrieved.');
      setLoading(false);
    }
  };

  const handleDelete = async () => {
    if (window.confirm('Are you sure you want to permanently delete this lead? This action cannot be undone.')) {
      try {
        setIsDeleting(true);
        await deleteLead(id);
        navigate('/leads');
      } catch (err) {
        console.error(err);
        alert('Failed to delete lead');
        setIsDeleting(false);
      }
    }
  };

  const handleContactClick = (e, type, msgType = 'auto', callNoteOverride = '') => {
    e.preventDefault();
    setLastActiveLeadId(id);
    saveScrollNow('main-scroll-container');
    const numbers = extractMobileNumbers(lead.mobile);
    if (numbers.length === 0) {
      alert('No valid mobile number found.');
      return;
    }
    if (type === 'whatsapp') {
      setWhatsappCallNote(callNoteOverride);
      setContactMessageType(msgType || 'auto');
      setContactActionType('whatsapp');
      return;
    }
    if (numbers.length > 1) {
      setContactActionType(type);
    } else if (type === 'call') {
      dialPhoneNumber(numbers[0], { leadName: lead?.name, leadId: id });
    }
  };

  const nextLeadCandidate = useMemo(() => {
    const cached = getCachedLeads() || [];
    const activePool = cached.filter((l) => {
      const lid = String(l._id || l.id || '');
      const statusLower = String(l.status || '').toLowerCase();
      return lid && lid !== String(id) && !l.isOldData && statusLower !== 'won' && statusLower !== 'lost' && statusLower !== 'permanently lost';
    });
    if (activePool.length === 0) return null;
    const newFirst = activePool.find((l) => String(l.status || '').toLowerCase() === 'new');
    return newFirst || activePool[0];
  }, [id]);

  const handleCopySummary = () => {
    const summary = `📌 *Lead Summary*
👤 *Name*: ${lead.name}
🏢 *Business*: ${lead.businessType || 'N/A'}
📞 *Mobile*: ${lead.mobile || 'N/A'}
📍 *City*: ${lead.city || 'N/A'}
🏠 *Address*: ${lead.address || 'N/A'}
🏷️ *Type*: ${lead.type || 'Cold'}
📝 *Status*: ${lead.status || 'Pending'}
🌐 *Ask For*: ${lead.source || 'N/A'}${lead.leadOrigin ? `\n🧭 *Came From*: ${lead.leadOrigin}` : ''}
📅 *Next Follow-up*: ${lead.followupDate ? new Date(lead.followupDate).toLocaleDateString() : 'Not Set'}`;

    navigator.clipboard.writeText(summary)
      .then(() => alert('Lead summary copied to clipboard!'))
      .catch(err => {
        console.error('Failed to copy text: ', err);
        alert('Failed to copy to clipboard.');
      });
  };

  const filteredLogs = useMemo(() => {
    return (lead?.callLogs || []).filter(log => {
      if (!log) return false;
      if (logSearch && !(log.note || '').toLowerCase().includes(logSearch.toLowerCase())) {
        return false;
      }
      if (logFilterType && log.typeAtTime !== logFilterType) {
        return false;
      }
      if (logFilterStatus && log.statusAtTime !== logFilterStatus) {
        return false;
      }
      return true;
    });
  }, [lead?.callLogs, logSearch, logFilterType, logFilterStatus]);

  if (loading) {
    return (
      <div className="p-16 flex flex-col items-center justify-center text-center">
        <div className="w-10 h-10 border-4 border-slate-800 border-t-transparent rounded-full animate-spin mb-4"></div>
        <div className="text-slate-700 font-semibold text-base">Loading Enterprise Profile...</div>
        <p className="text-slate-400 text-xs mt-1">Retrieving lead intelligence and call logs</p>
      </div>
    );
  }

  if (error || !lead) {
    return (
      <div className="max-w-md mx-auto my-16 p-8 bg-white border border-slate-200 rounded-2xl shadow-sm text-center flex flex-col items-center">
        <div className="w-12 h-12 rounded-full bg-red-50 text-red-500 flex items-center justify-center mb-4">
          <X size={24} />
        </div>
        <h3 className="text-lg font-bold text-slate-800 mb-2">Unable to Open Profile</h3>
        <p className="text-sm text-slate-500 mb-6">{error || 'The requested lead profile could not be found or access was restricted.'}</p>
        <div className="flex gap-3">
          <button 
            onClick={() => fetchLead()} 
            className="px-4 py-2 bg-indigo-50 text-indigo-600 hover:bg-indigo-100 font-semibold text-sm rounded-lg transition-colors cursor-pointer"
          >
            Retry
          </button>
          <button 
            onClick={() => navigate('/leads')} 
            className="px-4 py-2 bg-slate-900 text-white hover:bg-slate-800 font-semibold text-sm rounded-lg transition-colors cursor-pointer"
          >
            Back to Leads
          </button>
        </div>
      </div>
    );
  }

  const handleEditLog = (log) => {
    setEditingLogId(log._id);
    setNote(log.note || '');
    setLogType(log.typeAtTime || 'Cold');
    setLogStatus(log.statusAtTime || 'Pending');
    setLogPreferredLanguage(log.languageAtTime || lead?.preferredLanguage || '');
    if (log.nextFollowup) {
      const d = new Date(log.nextFollowup);
      if (!isNaN(d.getTime())) {
        setNextFollowup(d.toISOString().split('T')[0]);
      } else {
        setNextFollowup('');
      }
    } else {
      setNextFollowup('');
    }
    setFollowupTime(log.followupTime || '');
    setFollowupLabel(log.followupLabel || '');
    setFollowupImportant(Boolean(log.followupImportant));
    document.getElementById('log-form-container')?.scrollIntoView({ behavior: 'smooth' });
  };

  const cancelEditLog = () => {
    setEditingLogId(null);
    setNote('');
    setNextFollowup('');
    setFollowupTime('');
    setFollowupLabel('');
    setFollowupImportant(false);
    setLogType(lead.type || 'Cold');
    setLogStatus(lead.status || 'Pending');
    setLogPreferredLanguage(lead?.preferredLanguage || '');
  };

  const handleDeleteLog = async (logId) => {
    if (window.confirm('Are you sure you want to delete this interaction log?')) {
      try {
        const { data } = await deleteCallLog(id, logId);
        setLead(data);
      } catch (err) {
        console.error(err);
        alert('Failed to delete interaction log.');
      }
    }
  };

  return (
    <div className="max-w-7xl mx-auto flex flex-col gap-4 sm:gap-6 pb-24 md:pb-12">
      
      {/* 1. HERO HEADER */}
      <div className="bg-white border border-border rounded-xl shadow-sm p-4 sm:p-5 md:p-6 flex flex-col md:flex-row md:flex-wrap gap-4 md:gap-6 items-start md:items-center relative overflow-hidden">
        {/* Subtle Background Accent */}
        <div className="absolute top-0 right-0 w-64 h-64 bg-primary/5 blur-[80px] rounded-full pointer-events-none"></div>

        <div className="flex items-start md:items-center gap-3 sm:gap-4 w-full md:flex-1 min-w-0 z-10">
          <button onClick={() => navigate(-1)} className="mt-1 md:mt-0 p-2 bg-slate-50 border border-slate-200 text-slate-500 rounded-lg hover:bg-slate-100 hover:text-slate-800 transition-colors shrink-0">
            <ArrowLeft size={20} />
          </button>

          <div className="flex items-center gap-4 md:gap-5 flex-1 min-w-0">
            <div className="w-14 h-14 md:w-16 md:h-16 rounded-full bg-indigo-50 border border-indigo-100 text-primary flex items-center justify-center text-xl md:text-2xl font-bold shadow-sm shrink-0">
              {(lead?.name || 'Lead').charAt(0).toUpperCase()}
            </div>
            <div className="flex flex-col min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-xl md:text-2xl font-bold text-slate-900 tracking-tight truncate">{lead?.name || 'Untitled Lead'}</h1>
                {lead.isOldData ? (
                  <span className="text-xs font-bold px-2 py-0.5 rounded-md border bg-amber-50 text-amber-700 border-amber-200">
                    📦 Old Data
                  </span>
                ) : lead.status?.trim().toLowerCase() === 'new' ? (
                  <span className="text-xs font-bold px-2 py-0.5 rounded-md border bg-emerald-50 text-emerald-700 border-emerald-200">
                    ✨ New Data
                  </span>
                ) : null}
                {shouldShowDeptBadge(user?.role, lead.department) && (
                  <span className={`text-xs font-bold px-2 py-0.5 rounded-md border ${
                    lead.department === 'marketing'
                      ? 'bg-purple-50 text-purple-700 border-purple-200'
                      : lead.department === 'google'
                      ? 'bg-rose-50 text-rose-700 border-rose-200'
                      : 'bg-blue-50 text-blue-700 border-blue-200'
                  }`}>
                    {lead.department === 'marketing' ? '📢 Marketing Dept' : lead.department === 'google' ? '📍 Google Dept' : '💻 Tech Dept'}
                  </span>
                )}
                {lostByNotPickup ? (
                  <span className="text-xs font-bold px-2 py-0.5 rounded-md border bg-rose-50 text-rose-700 border-rose-200">
                    📵 Lost (Not Pickup)
                  </span>
                ) : noPickupCount >= 3 && !isClosedLead ? (
                  <button
                    type="button"
                    onClick={handleMarkLostNotPickupDirect}
                    className="text-xs font-bold px-2.5 py-0.5 rounded-md border bg-amber-50 hover:bg-rose-50 text-amber-800 hover:text-rose-700 border-amber-300 hover:border-rose-300 transition-colors"
                    title="3+ unanswered call logs — click to mark Lost (Not Pickup)"
                  >
                    📵 {noPickupCount}x Not Pickup • Mark Lost?
                  </button>
                ) : null}
              </div>
              <div className="flex items-center gap-2 md:gap-3 mt-1 text-xs md:text-sm font-medium text-slate-500 flex-wrap">
                {getCleanOwnerName(lead.ownerName) && (
                  <>
                    <span className="flex items-center gap-1 text-slate-700 truncate">
                      <User size={14} className="text-slate-400 shrink-0" />
                      <span className="truncate max-w-[140px] sm:max-w-none">{getCleanOwnerName(lead.ownerName)}</span>
                    </span>
                    <span className="text-slate-300 hidden sm:inline">•</span>
                  </>
                )}
                {lead.businessType && (
                  <>
                    <span className="flex items-center gap-1 text-slate-700 truncate">
                      <Briefcase size={14} className="text-slate-400 shrink-0" />
                      <span className="truncate max-w-[100px] sm:max-w-none">{lead.businessType}</span>
                    </span>
                    <span className="text-slate-300 hidden sm:inline">•</span>
                  </>
                )}
                <span className="flex items-center gap-1 text-slate-700 truncate">
                  <MapPin size={14} className="text-slate-400 shrink-0" />
                  <span className="truncate max-w-[120px] sm:max-w-none">{lead.city || (lead.address ? lead.address.split(/[,|]/)[0].trim() : 'Location Unknown')}</span>
                </span>
                {lead.createdAt && (
                  <>
                    <span className="text-slate-300 hidden sm:inline">•</span>
                    <span className="flex items-center gap-1 text-slate-700 truncate" title="Lead Added Date">
                      <Calendar size={14} className="text-slate-400 shrink-0" />
                      <span>Added {new Date(lead.createdAt).toLocaleDateString()}</span>
                    </span>
                  </>
                )}
                {displayIgFollowers && (
                  <>
                    <span className="text-slate-300 hidden sm:inline">•</span>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold bg-fuchsia-50 text-fuchsia-700 border border-fuchsia-200">
                      <FaInstagram size={12} className="text-fuchsia-600 shrink-0" />
                      <span>{displayIgFollowers} Followers</span>
                    </span>
                  </>
                )}
                {lead.socials?.rating && (
                  <>
                    <span className="text-slate-300 hidden sm:inline">•</span>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold bg-amber-50 text-amber-800 border border-amber-200">
                      <Star size={11} className="fill-amber-400 text-amber-500 shrink-0" />
                      <span>{String(lead.socials.rating).replace(/(\/.*|out of.*)/gi, '').trim()}</span>
                      {lead.socials?.reviews && <span className="text-amber-600">({lead.socials.reviews})</span>}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-3 md:flex md:flex-wrap md:items-center gap-2 md:gap-3 w-full md:w-auto z-10 border-t border-slate-100 pt-3.5 md:pt-0 md:border-none shrink-0">
          <button 
            onClick={handleDelete}
            disabled={isDeleting}
            className="md:flex-none flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-2.5 bg-red-50 text-red-600 rounded-lg text-xs sm:text-sm font-medium shadow-sm hover:bg-red-100 transition-colors"
            title="Delete Lead"
          >
            <X size={15} />
            <span className="md:hidden">Delete</span>
          </button>
          <button 
            onClick={() => setIsUpdateModalOpen(true)}
            className="md:flex-none flex items-center justify-center gap-1.5 px-2.5 sm:px-4 py-2.5 bg-slate-800 text-white rounded-lg text-xs sm:text-sm font-medium shadow-sm hover:bg-slate-900 transition-colors"
          >
            <Edit size={15} />
            <span>Edit</span>
          </button>
          <button 
            onClick={handleCopySummary}
            className="md:flex-none flex items-center justify-center gap-1.5 px-2.5 sm:px-4 py-2.5 bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-lg text-xs sm:text-sm font-medium shadow-sm hover:bg-indigo-100 transition-colors"
          >
            <Copy size={15} />
            <span className="truncate">Summary</span>
          </button>
          {/* Action Buttons */}
          <div className="col-span-3 md:col-span-1 grid grid-cols-3 md:flex gap-2 w-full md:w-auto">
            <button 
              onClick={(e) => {
                e.preventDefault();
                const query = encodeURIComponent(`${lead?.name || ''} ${lead?.mobile || ''}`);
                window.open(`https://www.google.com/search?q=${query}`, '_blank');
              }}
              className="flex items-center justify-center gap-1.5 px-2 sm:px-4 py-2.5 bg-blue-50 border border-blue-100 text-blue-600 rounded-lg text-xs sm:text-sm font-medium shadow-sm hover:bg-blue-100 transition-colors"
              title="Google Search"
            >
              <Search size={15} />
              <span>Search</span>
            </button>
            <button 
              onClick={(e) => handleContactClick(e, 'whatsapp')}
              className="flex items-center justify-center gap-1.5 px-2 sm:px-4 py-2.5 bg-[#25D366] text-white rounded-lg text-xs sm:text-sm font-semibold shadow-sm hover:bg-[#128C7E] transition-colors"
            >
              <FaWhatsapp size={16} />
              <span>WhatsApp</span>
            </button>
            <button 
              onClick={(e) => handleContactClick(e, 'call')}
              className="flex items-center justify-center gap-1.5 px-2 sm:px-4 py-2.5 bg-white border border-slate-200 text-slate-700 rounded-lg text-xs sm:text-sm font-semibold shadow-sm hover:bg-slate-50 transition-colors"
            >
              <Phone size={15} />
              <span>Call</span>
            </button>
          </div>
        </div>
      </div>

      <div className="flex flex-col lg:grid lg:grid-cols-3 gap-6">
        
        {/* LEFT COLUMN: 360 Data & Logging */}
        <div className="contents lg:flex lg:flex-col lg:col-span-1 gap-6">
          
          {/* Intelligence Panel */}
          <div className="bg-white border border-border rounded-xl shadow-sm overflow-hidden order-2 lg:order-none">
            <div className="p-4 border-b border-slate-100 bg-slate-50/50 flex justify-between items-center">
              <h3 className="font-semibold text-slate-800">Lead Intelligence</h3>
              <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border
                ${lead.status?.toLowerCase() === 'won' ? 'bg-green-50 text-green-700 border-green-200' : 
                  lead.status?.toLowerCase() === 'lost' ? 'bg-slate-100 text-slate-600 border-slate-200' : 
                  'bg-cyan-50 text-cyan-700 border-cyan-200'}`}>
                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${lead.status?.toLowerCase() === 'won' ? 'bg-green-500' : lead.status?.toLowerCase() === 'lost' ? 'bg-slate-400' : 'bg-cyan-500 animate-pulse'}`}></span>
                <span>{lead.status || 'Pending'}</span>
              </span>
            </div>
            <div className="p-5 flex flex-col gap-5">
              
              {/* Owner / Core Contact */}
              <div className="flex flex-col gap-4">
                
                {lead.ownerName && (
                  <div className="flex items-start gap-3 text-sm bg-indigo-50/50 p-3 rounded-lg border border-indigo-100/50">
                    <div className="w-8 h-8 rounded-lg bg-indigo-100 flex items-center justify-center shrink-0">
                      <Target size={14} className="text-indigo-600" />
                    </div>
                    <div className="flex flex-col pt-1">
                      <span className="text-xs font-semibold text-indigo-600 uppercase tracking-wider mb-0.5">Owner / Contact</span>
                      <span className="font-bold text-slate-900">{lead.ownerName}</span>
                    </div>
                  </div>
                )}

                <div className="flex items-start gap-3 text-sm">
                  <div className="w-8 h-8 rounded-lg bg-slate-50 border border-slate-100 flex items-center justify-center shrink-0">
                    <Phone size={14} className="text-slate-500" />
                  </div>
                  <div className="flex flex-col pt-1">
                    <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-0.5">Mobile Number</span>
                    <span className="font-bold text-slate-900">
                      {typeof lead.mobile === 'string' && lead.mobile.length > 10 ? (lead.mobile.match(/.{1,10}/g) || []).join(', ') : (lead.mobile || 'No mobile')}
                    </span>
                  </div>
                </div>

                <div className="flex items-start gap-3 text-sm">
                  <div className="w-8 h-8 rounded-lg bg-slate-50 border border-slate-100 flex items-center justify-center shrink-0">
                    <MapPin size={14} className="text-slate-500" />
                  </div>
                  <div className="flex flex-col pt-1">
                    <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-0.5">Full Address</span>
                    <span className="font-medium text-slate-900 leading-relaxed">
                      {lead.address || 'No address provided'}
                      {lead.mapsUrl && (
                        <a 
                          href={lead.mapsUrl} 
                          target="_blank" 
                          rel="noopener noreferrer"
                          className="ml-2 text-indigo-600 hover:text-indigo-800 text-xs font-bold underline inline-flex items-center gap-0.5"
                        >
                          Open Map
                        </a>
                      )}
                    </span>
                  </div>
                </div>

                {lead.website && (
                  <div className="flex items-start gap-3 text-sm mt-3">
                    <div className="w-8 h-8 rounded-lg bg-slate-50 border border-slate-100 flex items-center justify-center shrink-0">
                      <Globe size={14} className="text-slate-500" />
                    </div>
                    <div className="flex flex-col pt-1">
                      <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-0.5">Website</span>
                      <a href={lead.website.startsWith('http') ? lead.website : `https://${lead.website}`} target="_blank" rel="noopener noreferrer" className="font-bold text-indigo-600 hover:underline">
                        {lead.website}
                      </a>
                    </div>
                  </div>
                )}
              </div>

              <hr className="border-slate-100" />

              {/* CRM Metadata */}
              <div className="grid grid-cols-2 gap-4">
                <div className="flex flex-col gap-1">
                  <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Lead Type</span>
                  <span className={`inline-flex items-center justify-center px-2 py-1 rounded-md text-xs font-bold border w-max
                    ${lead.type?.toLowerCase() === 'hot' ? 'bg-red-50 text-red-600 border-red-200' :
                      lead.type?.toLowerCase() === 'warm' ? 'bg-orange-50 text-orange-600 border-orange-200' :
                      'bg-blue-50 text-blue-600 border-blue-200'}`}>
                    {lead.type || 'Cold'}
                  </span>
                </div>
                <div className="flex flex-col gap-1">
                  <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Ask For</span>
                  <span className="text-sm font-medium text-slate-800 flex items-center gap-1.5">
                    <Globe size={12} className="text-slate-400" />
                    {lead.source}
                  </span>
                </div>
                {lead.leadOrigin && (
                  <div className="flex flex-col gap-1 col-span-2">
                    <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Lead Came From</span>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 w-max">
                      {lead.leadOrigin}
                    </span>
                  </div>
                )}
              </div>

              {/* Tags */}
              <div className="flex flex-col gap-2 pt-2">
                <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1"><Tags size={12}/> Tags</span>
                <div className="flex flex-wrap gap-2 items-center">
                  {lead.tags && lead.tags.map((tag, i) => (
                    <span key={i} className="flex items-center gap-1 px-2 py-1 bg-indigo-50 border border-indigo-100 rounded-md text-xs font-bold text-indigo-700 group transition-colors hover:bg-indigo-100">
                      {tag}
                      <button onClick={() => handleRemoveTag(tag)} className="text-indigo-400 hover:text-indigo-700 opacity-50 group-hover:opacity-100 transition-opacity" title="Remove tag">
                        <X size={12} strokeWidth={3} />
                      </button>
                    </span>
                  ))}
                  <input 
                    type="text" 
                    placeholder="Type & press Enter..." 
                    className="text-xs font-medium border border-dashed border-slate-300 rounded-md px-2.5 py-1 w-32 focus:w-40 focus:outline-none focus:border-primary focus:bg-white bg-slate-50 transition-all text-slate-700 placeholder:text-slate-400 placeholder:font-normal"
                    value={tagInput}
                    onChange={(e) => setTagInput(e.target.value)}
                    onKeyDown={handleAddTag}
                  />
                </div>
              </div>

              {/* Next Followup Highlight */}
              {lead.followupDate && (
                <div className="mt-2 bg-orange-50 border border-orange-100 rounded-lg p-3 flex flex-col gap-1">
                  <span className="text-xs font-bold text-orange-400 uppercase tracking-wider">Next Follow-up</span>
                  <div className="flex items-center gap-2 text-orange-600 font-medium">
                    <Calendar size={14} />
                    {new Date(lead.followupDate).toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Web Presence Panel */}
          <div className="bg-white border border-border rounded-xl shadow-sm overflow-hidden order-5 lg:order-none">
            <div className="p-4 border-b border-slate-100 bg-slate-50/50 flex flex-col sm:flex-row sm:justify-between items-start sm:items-center gap-3 sm:gap-0">
              <h3 className="font-semibold text-slate-800 flex items-center gap-2">
                <Globe size={16} className="text-blue-500" />
                Web Presence
              </h3>
              <button 
                onClick={handleExtractSocials}
                disabled={extractingSocials}
                className="w-full sm:w-auto flex justify-center items-center gap-1.5 bg-blue-50 hover:bg-blue-100 text-blue-600 px-3 py-1.5 rounded border border-blue-200 text-[10px] font-bold uppercase tracking-wider transition-colors disabled:opacity-50"
              >
                {extractingSocials ? <Activity size={12} className="animate-spin" /> : <Sparkles size={12} />}
                {extractingSocials ? 'Scanning...' : 'AI Search Web'}
              </button>
            </div>
            <div className="p-5 flex flex-col gap-5">
              {/* Platform Ratings */}
              {lead.socials?.platforms && lead.socials.platforms.length > 0 ? (
                <div className="flex flex-col gap-3">
                  {lead.socials.platforms.map((platform, idx) => (
                    <div key={idx} className="bg-amber-50/50 border border-amber-100 rounded-lg p-3 flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-white border border-amber-200 flex items-center justify-center shrink-0 shadow-sm text-amber-500">
                          <Star size={20} className="fill-amber-400" />
                        </div>
                        <div className="flex flex-col">
                          <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">{platform.name} Rating</span>
                          {platform.rating != null ? (
                            <div className="flex items-baseline gap-1">
                              <span className="font-black text-xl text-slate-800">
                                {String(platform.rating).replace(/(\/.*|out of.*)/gi, '').trim()}
                              </span>
                              <span className="text-sm font-semibold text-amber-600">/ 5</span>
                            </div>
                          ) : (
                            <span className="text-sm font-medium text-slate-400 italic">No rating found</span>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-col items-end">
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Total Reviews</span>
                        <span className="font-bold text-slate-700">{platform.reviews || '0'}</span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="bg-amber-50/50 border border-amber-100 rounded-lg p-3 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-white border border-amber-200 flex items-center justify-center shrink-0 shadow-sm text-amber-500">
                      <Star size={20} className="fill-amber-400" />
                    </div>
                    <div className="flex flex-col">
                      <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Rating</span>
                      {lead.socials?.rating != null ? (
                        <div className="flex items-baseline gap-1">
                          <span className="font-black text-xl text-slate-800">
                            {String(lead.socials.rating).replace(/(\/.*|out of.*)/gi, '').trim()}
                          </span>
                          <span className="text-sm font-semibold text-amber-600">/ 5</span>
                        </div>
                      ) : (
                        <span className="text-sm font-medium text-slate-400 italic">No rating found</span>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-col items-end">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Total Reviews</span>
                    <span className="font-bold text-slate-700">{lead.socials?.reviews || '0'}</span>
                  </div>
                </div>
              )}

              {/* Web Summary */}
              {lead.socials?.summary && (
                <div className="text-sm text-slate-600 bg-blue-50/50 border border-blue-100 p-3 rounded-lg leading-relaxed shadow-sm">
                  <span className="font-bold text-blue-800 block mb-1 text-[10px] uppercase tracking-wider flex items-center gap-1"><Sparkles size={10} className="text-blue-600" /> AI Web Summary / Pitch Angle</span>
                  {lead.socials.summary}
                </div>
              )}

              {/* Saved WhatsApp Pitch */}
              {lead.socials?.whatsappMessage && (
                <div className="text-xs text-slate-700 bg-emerald-50/60 border border-emerald-200 p-3 rounded-lg leading-relaxed shadow-sm">
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="font-bold text-emerald-800 text-[10px] uppercase tracking-wider flex items-center gap-1">
                      <MessageSquare size={11} className="text-emerald-600" /> Personalized WhatsApp Pitch
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleSendCustomWhatsApp(formattedSheetWhatsApp)}
                        className="inline-flex items-center gap-1 text-[10px] font-bold text-white bg-emerald-600 hover:bg-emerald-500 px-2 py-0.5 rounded transition-colors"
                      >
                        <FaWhatsapp size={11} /> Send Now
                      </button>
                      <button
                        type="button"
                        onClick={() => navigator.clipboard.writeText(formattedSheetWhatsApp)}
                        className="text-[10px] font-bold text-emerald-700 hover:text-emerald-900 bg-white border border-emerald-200 px-2 py-0.5 rounded transition-colors"
                      >
                        Copy
                      </button>
                    </div>
                  </div>
                  <p className="whitespace-pre-wrap">{formattedSheetWhatsApp}</p>
                </div>
              )}
              
              {/* Extra Info */}
              {(lead.socials?.hours || lead.socials?.emails || lead.socials?.phones || lead.socials?.addressMatch) && (
                <div className="flex flex-col gap-2 bg-slate-50 border border-slate-100 p-3 rounded-lg text-sm">
                  {lead.socials?.hours && (
                    <div className="flex items-start gap-2">
                      <span className="font-bold text-slate-400 text-[10px] uppercase tracking-wider w-12 shrink-0 mt-0.5">Hours</span>
                      <span className="text-slate-700 font-medium">{lead.socials.hours}</span>
                    </div>
                  )}
                  {lead.socials?.emails && (
                    <div className="flex items-start gap-2">
                      <span className="font-bold text-slate-400 text-[10px] uppercase tracking-wider w-12 shrink-0 mt-0.5">Email</span>
                      <span className="text-blue-600 font-medium break-all">{lead.socials.emails}</span>
                    </div>
                  )}
                  {lead.socials?.phones && (
                    <div className="flex items-start gap-2">
                      <span className="font-bold text-slate-400 text-[10px] uppercase tracking-wider w-12 shrink-0 mt-0.5">Phones</span>
                      <span className="text-slate-700 font-medium break-all">{lead.socials.phones}</span>
                    </div>
                  )}
                  {lead.socials?.addressMatch && (
                    <div className="flex items-start gap-2 pt-1 border-t border-slate-200 mt-1">
                      <span className="font-bold text-slate-400 text-[10px] uppercase tracking-wider w-12 shrink-0 mt-0.5">Address</span>
                      <span className="text-slate-600 font-medium leading-tight">{lead.socials.addressMatch}</span>
                    </div>
                  )}
                </div>
              )}

              {/* Social Links */}
              <div className="grid grid-cols-2 gap-3">
                <div className="flex items-center gap-2 text-sm bg-slate-50 border border-slate-100 p-2 rounded-lg">
                  <div className="w-8 h-8 rounded bg-gradient-to-tr from-yellow-400 via-red-500 to-purple-500 text-white flex items-center justify-center shrink-0">
                    <FaInstagram size={16} />
                  </div>
                  <div className="flex flex-col min-w-0">
                    <span className="text-[10px] font-bold text-slate-400 uppercase">Instagram</span>
                    {typeof lead.socials?.instagram === 'string' && lead.socials.instagram.startsWith('http') ? (
                      <a href={lead.socials.instagram} target="_blank" rel="noreferrer" className="font-medium text-blue-600 hover:text-blue-800 hover:underline truncate" title={lead.socials.instagram}>{lead.socials.instagram.replace(/^https?:\/\/(www\.)?/, '')}</a>
                    ) : (
                      <span className="font-medium text-slate-700 truncate">{lead.socials?.instagram || '-'}</span>
                    )}
                    {lead.socials?.instagramFollowers && (
                      <span className="text-[10px] font-bold text-purple-600 bg-purple-50 px-1.5 py-0.5 rounded mt-0.5 w-max">
                        {lead.socials.instagramFollowers} Followers
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 text-sm bg-slate-50 border border-slate-100 p-2 rounded-lg">
                  <div className="w-8 h-8 rounded bg-[#1877F2] text-white flex items-center justify-center shrink-0">
                    <FaFacebook size={16} />
                  </div>
                  <div className="flex flex-col min-w-0">
                    <span className="text-[10px] font-bold text-slate-400 uppercase">Facebook</span>
                    {typeof lead.socials?.facebook === 'string' && lead.socials.facebook.startsWith('http') ? (
                      <a href={lead.socials.facebook} target="_blank" rel="noreferrer" className="font-medium text-blue-600 hover:text-blue-800 hover:underline truncate" title={lead.socials.facebook}>{lead.socials.facebook.replace(/^https?:\/\/(www\.)?/, '')}</a>
                    ) : (
                      <span className="font-medium text-slate-700 truncate">{lead.socials?.facebook || '-'}</span>
                    )}
                    {lead.socials?.facebookFollowers && (
                      <span className="text-[10px] font-bold text-blue-600 bg-blue-50 px-1.5 py-0.5 rounded mt-0.5 w-max">
                        {lead.socials.facebookFollowers} Followers
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 text-sm bg-slate-50 border border-slate-100 p-2 rounded-lg">
                  <div className="w-8 h-8 rounded bg-[#FF0000] text-white flex items-center justify-center shrink-0">
                    <FaYoutube size={16} />
                  </div>
                  <div className="flex flex-col min-w-0">
                    <span className="text-[10px] font-bold text-slate-400 uppercase">YouTube</span>
                    {typeof lead.socials?.youtube === 'string' && lead.socials.youtube.startsWith('http') ? (
                      <a href={lead.socials.youtube} target="_blank" rel="noreferrer" className="font-medium text-blue-600 hover:text-blue-800 hover:underline truncate" title={lead.socials.youtube}>{lead.socials.youtube.replace(/^https?:\/\/(www\.)?/, '')}</a>
                    ) : (
                      <span className="font-medium text-slate-700 truncate">{lead.socials?.youtube || '-'}</span>
                    )}
                    {lead.socials?.youtubeSubscribers && (
                      <span className="text-[10px] font-bold text-red-600 bg-red-50 px-1.5 py-0.5 rounded mt-0.5 w-max">
                        {lead.socials.youtubeSubscribers} Subs
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 text-sm bg-slate-50 border border-slate-100 p-2 rounded-lg">
                  <div className="w-8 h-8 rounded bg-[#0A66C2] text-white flex items-center justify-center shrink-0">
                    <FaLinkedin size={16} />
                  </div>
                  <div className="flex flex-col min-w-0">
                    <span className="text-[10px] font-bold text-slate-400 uppercase">LinkedIn</span>
                    {typeof lead.socials?.linkedin === 'string' && lead.socials.linkedin.startsWith('http') ? (
                      <a href={lead.socials.linkedin} target="_blank" rel="noreferrer" className="font-medium text-blue-600 hover:text-blue-800 hover:underline truncate" title={lead.socials.linkedin}>{lead.socials.linkedin.replace(/^https?:\/\/(www\.)?/, '')}</a>
                    ) : (
                      <span className="font-medium text-slate-700 truncate">{lead.socials?.linkedin || '-'}</span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>

        </div>

        {/* RIGHT COLUMN: Calling Playbook, AI & Timeline */}
        <div className="contents lg:flex lg:flex-col lg:col-span-2 gap-6">

          {/* Calling Playbook: IG Followers, Key Facts, What We Build & Full Call Script */}
          <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden order-1 lg:order-none">
            <div className="p-4 sm:p-5 border-b border-slate-100 bg-gradient-to-r from-slate-50 to-indigo-50/50 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-bold text-slate-900 flex items-center gap-2 text-base">
                  <PhoneCall size={17} className="text-indigo-600" />
                  Call Playbook & Talk Script
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Check followers, key facts, what Webiox can build, and exact words to speak on the call.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {!editingPlaybook && (
                  <>
                    <button
                      type="button"
                      onClick={handleGenerateCallingKit}
                      disabled={generatingCallingKit}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold shadow-xs transition-colors"
                    >
                      <Sparkles size={13} />
                      {generatingCallingKit ? 'Writing Script...' : callCount > 0 ? `✨ AI Follow-up #${callCount + 1} Script` : '✨ AI Write Script'}
                    </button>
                    <button
                      type="button"
                      onClick={openPlaybookEditor}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-semibold transition-colors"
                    >
                      <Edit size={12} /> Edit
                    </button>
                  </>
                )}
              </div>
            </div>

            {editingPlaybook ? (
              <div className="p-5 space-y-4 bg-slate-50/60">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                      Instagram Followers
                    </label>
                    <input
                      type="text"
                      value={playbookDraft.instagramFollowers}
                      onChange={(e) => setPlaybookDraft({ ...playbookDraft, instagramFollowers: e.target.value })}
                      placeholder="e.g. 18.9K"
                      className="w-full border border-slate-300 rounded-lg px-3 py-2 text-xs bg-white focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Key Facts to Mention on Call
                  </label>
                  <textarea
                    rows={3}
                    value={playbookDraft.leadFacts}
                    onChange={(e) => setPlaybookDraft({ ...playbookDraft, leadFacts: e.target.value })}
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-xs bg-white focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    What We Can Build For This Lead
                  </label>
                  <textarea
                    rows={3}
                    value={playbookDraft.whatToBuild}
                    onChange={(e) => setPlaybookDraft({ ...playbookDraft, whatToBuild: e.target.value })}
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-xs bg-white focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Call Script (English - VIP Business)
                  </label>
                  <textarea
                    rows={5}
                    value={playbookDraft.callScriptEnglish}
                    onChange={(e) => setPlaybookDraft({ ...playbookDraft, callScriptEnglish: e.target.value })}
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-xs bg-white focus:outline-none focus:border-indigo-500 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Call Script (Gujarati - Businessman)
                  </label>
                  <textarea
                    rows={5}
                    value={playbookDraft.callScriptGujarati}
                    onChange={(e) => setPlaybookDraft({ ...playbookDraft, callScriptGujarati: e.target.value })}
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-xs bg-white focus:outline-none focus:border-indigo-500 font-mono"
                  />
                </div>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingPlaybook(false)}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 text-xs font-semibold hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={savingPlaybook}
                    onClick={handleSavePlaybook}
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold disabled:opacity-50"
                  >
                    <Check size={13} />
                    {savingPlaybook ? 'Saving...' : 'Save Playbook'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="p-5 space-y-4">
                {/* Social Followers + Quick Proof Strip */}
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold bg-fuchsia-50 text-fuchsia-700 border border-fuchsia-200">
                    <FaInstagram size={13} className="text-fuchsia-600" />
                    IG Followers: {lead.socials?.instagramFollowers || 'Not checked yet'}
                  </span>
                  {lead.socials?.youtubeSubscribers && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold bg-red-50 text-red-700 border border-red-200">
                      <FaYoutube size={13} className="text-red-600" />
                      YouTube: {lead.socials.youtubeSubscribers}
                    </span>
                  )}
                  {lead.socials?.rating && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold bg-amber-50 text-amber-800 border border-amber-200">
                      <Star size={12} className="fill-amber-400 text-amber-500" />
                      {String(lead.socials.rating).replace(/(\/.*|out of.*)/gi, '').trim()}★ ({lead.socials?.reviews || '0'} reviews)
                    </span>
                  )}
                </div>

                {/* Facts & What We Build side by side */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="bg-amber-50/50 border border-amber-200/80 rounded-xl p-3.5">
                    <h4 className="text-[11px] font-bold uppercase tracking-wider text-amber-900 flex items-center gap-1.5 mb-2">
                      <Lightbulb size={13} className="text-amber-600" /> Key Facts to Catch Attention
                      {!lead.socials?.leadFacts && (
                        <span className="text-[9px] font-semibold bg-white text-amber-700 border border-amber-200 px-1.5 py-0.2 rounded">Auto</span>
                      )}
                    </h4>
                    <p className="text-xs text-slate-700 whitespace-pre-wrap leading-relaxed">
                      {displayLeadFacts || 'No facts recorded yet — click Edit or AI Write Script.'}
                    </p>
                  </div>

                  <div className="bg-indigo-50/50 border border-indigo-200/80 rounded-xl p-3.5">
                    <h4 className="text-[11px] font-bold uppercase tracking-wider text-indigo-900 flex items-center gap-1.5 mb-2">
                      <Wrench size={13} className="text-indigo-600" /> What We Build For This Lead
                      {!lead.socials?.whatToBuild && (
                        <span className="text-[9px] font-semibold bg-white text-indigo-700 border border-indigo-200 px-1.5 py-0.2 rounded">Auto</span>
                      )}
                    </h4>
                    <p className="text-xs text-slate-700 whitespace-pre-wrap leading-relaxed">
                      {displayWhatToBuild}
                    </p>
                  </div>
                </div>

                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <WhatsAppSentTickButton
                      sent={lead.whatsappSent}
                      onToggle={() => markWhatsAppSent(!lead.whatsappSent)}
                    />
                    <button
                      type="button"
                      onClick={() => setIsScriptModalOpen(true)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold shadow-xs transition-colors"
                    >
                      <ScrollText size={12} /> Full Call Script
                    </button>
                    <button
                      type="button"
                      onClick={(e) => handleContactClick(e, 'whatsapp', 'nudge')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-[11px] font-bold transition-colors"
                    >
                      <Clock size={11} /> 24h Nudge
                    </button>
                    <button
                      type="button"
                      onClick={(e) => handleContactClick(e, 'whatsapp', 'recap')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-cyan-50 hover:bg-cyan-100 text-cyan-800 border border-cyan-200 text-[11px] font-bold transition-colors"
                    >
                      <PhoneCall size={11} /> After-Call Recap
                    </button>
                    <button
                      type="button"
                      onClick={(e) => handleContactClick(e, 'whatsapp', 'proposal')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold shadow-xs transition-colors"
                    >
                      <FileCheck2 size={12} /> Send Proposal
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(buildMiniProposalWhatsAppMessage(lead));
                        alert('Webiox Mini-Proposal copied to clipboard!');
                      }}
                      className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-600 border border-slate-200 text-[11px] font-semibold transition-colors"
                      title="Copy Mini-Proposal text"
                    >
                      <Copy size={11} /> Copy Quote
                    </button>
                  </div>
                  {lead.followupDate && (
                    <span className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold border ${
                      lead.followupImportant
                        ? 'bg-amber-100 text-amber-900 border-amber-300'
                        : 'bg-white text-slate-700 border-slate-200'
                    }`}>
                      {lead.followupImportant ? <BellRing size={11} className="text-amber-700" /> : <Calendar size={11} className="text-indigo-500" />}
                      <span>
                        Next: {new Date(lead.followupDate).toLocaleDateString()}
                        {lead.followupTime ? ` ${formatReminderTimeDisplay(lead.followupTime)}` : ''}
                        {lead.followupLabel ? ` (${lead.followupLabel})` : ''}
                      </span>
                    </span>
                  )}
                </div>

                {/* Full Call Script with Language Tabs */}
                <div className="bg-slate-900 text-slate-100 rounded-xl p-4 border border-slate-800">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                    <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full sm:w-auto">
                      <h4 className="text-[11px] font-bold uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
                        <PhoneCall size={13} /> Full Call Script
                      </h4>
                      <div className="inline-flex w-full sm:w-auto bg-slate-800 p-0.5 rounded-lg border border-slate-700">
                        <button
                          type="button"
                          onClick={() => setScriptLang('gujarati')}
                          className={`flex-1 sm:flex-none px-2.5 py-1.5 sm:py-1 rounded-md text-[11px] font-bold transition-colors ${
                            activeScriptTab === 'gujarati'
                              ? 'bg-emerald-600 text-white shadow-xs'
                              : 'text-slate-300 hover:text-white'
                          }`}
                        >
                          Gujarati (Businessman)
                        </button>
                        <button
                          type="button"
                          onClick={() => setScriptLang('english')}
                          className={`flex-1 sm:flex-none px-2.5 py-1.5 sm:py-1 rounded-md text-[11px] font-bold transition-colors ${
                            activeScriptTab === 'english'
                              ? 'bg-indigo-600 text-white shadow-xs'
                              : 'text-slate-300 hover:text-white'
                          }`}
                        >
                          English (VIP Business)
                        </button>
                      </div>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded w-max ${
                        callCount > 0
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                          : 'bg-white/10 text-slate-300'
                      }`}>
                        {callCount > 0
                          ? `Follow-up Call #${callCount + 1}${(activeScriptTab === 'gujarati' ? hasSavedGujarati : hasSavedEnglish) ? ' • AI' : ' • Auto-Updated'}`
                          : ((activeScriptTab === 'gujarati' && !hasSavedGujarati) || (activeScriptTab === 'english' && !hasSavedEnglish))
                          ? 'Smart Script'
                          : 'Saved Script'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigator.clipboard.writeText(formatCallScriptPointWiseText(displayCallScript))}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold bg-white/10 hover:bg-white/20 text-white px-2.5 py-1 rounded-lg transition-colors"
                    >
                      <Copy size={11} /> Copy Script
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {parsedScriptSections.map((sec) => (
                      <div key={sec.step} className="bg-slate-800/80 border border-slate-700/80 rounded-lg p-3 flex flex-col gap-1.5">
                        <div className="flex items-center gap-2">
                          <span className={`w-5 h-5 rounded-full text-[11px] font-bold flex items-center justify-center shrink-0 ${
                            activeScriptTab === 'gujarati' ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40' : 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/40'
                          }`}>
                            {sec.step}
                          </span>
                          <span className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                            {sec.title}
                          </span>
                        </div>
                        <p className="text-xs sm:text-[13px] text-slate-100 whitespace-pre-wrap leading-relaxed">
                          {sec.body}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
          
          {/* AI Insight Section */}
          <div className="bg-gradient-to-br from-indigo-900 to-slate-900 rounded-xl shadow-lg border border-indigo-500/20 overflow-hidden relative order-4 lg:order-none">
            {/* Background Orbs */}
            <div className="absolute -top-20 -right-20 w-64 h-64 bg-purple-500/20 blur-[80px] rounded-full pointer-events-none"></div>
            <div className="absolute -bottom-20 -left-20 w-64 h-64 bg-cyan-500/10 blur-[80px] rounded-full pointer-events-none"></div>

            <div className="p-4 sm:p-5 border-b border-indigo-500/20 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 sm:gap-0 relative z-10 bg-black/10">
              <h3 className="font-medium text-indigo-50 flex items-center gap-2">
                <BrainCircuit size={18} className="text-purple-400"/> 
                Lead AI Copilot
                {aiInsight?.generatedAt && (
                  <span className="text-[10px] font-normal text-indigo-300/80 bg-white/5 px-2 py-0.5 rounded-full">
                    Cached Ready
                  </span>
                )}
              </h3>
              <div className="flex items-center gap-2 w-full sm:w-auto">
                <button 
                  onClick={() => generateAiInsight(Boolean(aiInsight))}
                  disabled={loadingAi}
                  className="w-full sm:w-auto flex justify-center items-center gap-2 bg-white/10 hover:bg-white/20 border border-white/10 text-white px-4 sm:px-3 py-2 sm:py-1.5 rounded-lg text-xs font-medium backdrop-blur-sm transition-all disabled:opacity-50"
                >
                  {aiInsight ? <RefreshCw size={13} className={`text-cyan-300 ${loadingAi ? 'animate-spin' : ''}`} /> : <Sparkles size={14} className="text-cyan-300" />}
                  {loadingAi ? 'Analyzing...' : aiInsight ? 'Refresh Insight' : 'Generate Insight'}
                </button>
              </div>
            </div>

            {aiInsight ? (
              <div className="p-6 relative z-10 grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-6">
                  <div>
                    <h4 className="text-[10px] uppercase tracking-widest text-purple-300 font-bold mb-2 flex items-center gap-1.5"><BrainCircuit size={12}/> Analysis Summary</h4>
                    <p className="text-sm text-indigo-50 leading-relaxed font-light">{aiInsight.summary}</p>
                  </div>
                  <div>
                    <h4 className="text-[10px] uppercase tracking-widest text-cyan-300 font-bold mb-2 flex items-center gap-1.5"><Target size={12}/> Recommended Action</h4>
                    <p className="text-sm text-indigo-50 font-medium bg-cyan-950/40 border border-cyan-500/20 p-3 rounded-lg">{aiInsight.nextAction}</p>
                  </div>
                </div>
                <div>
                  <div className="bg-black/40 border border-indigo-500/30 rounded-xl p-4 h-full flex flex-col justify-between gap-3">
                    <div>
                      <h4 className="text-[10px] uppercase tracking-widest text-green-400 font-bold mb-3 flex items-center gap-1.5"><MessageSquare size={12}/> AI WhatsApp Draft</h4>
                      <p className="text-sm text-indigo-100 font-mono whitespace-pre-wrap leading-relaxed">{formatWhatsAppPointWise(aiInsight.draftMessage)}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/10">
                      <button 
                        type="button"
                        onClick={() => handleSendCustomWhatsApp(formatWhatsAppPointWise(aiInsight.draftMessage))}
                        className="flex-1 min-w-[140px] flex items-center justify-center gap-1.5 text-xs bg-emerald-600 hover:bg-emerald-500 px-3 py-2 rounded-lg text-white font-semibold transition-all"
                      >
                        <FaWhatsapp size={14} /> Send Draft on WhatsApp
                      </button>
                      <button 
                        type="button"
                        onClick={() => navigator.clipboard.writeText(formatWhatsAppPointWise(aiInsight.draftMessage))}
                        className="text-xs bg-white/10 hover:bg-white/20 border border-white/10 px-3 py-2 rounded-lg text-white transition-all flex items-center gap-1.5"
                      >
                        <Copy size={12} /> Copy
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-6 text-center relative z-10 flex flex-col items-center justify-center">
                <div className="w-11 h-11 rounded-full bg-indigo-500/20 flex items-center justify-center mb-2.5 border border-indigo-500/30">
                  <Sparkles size={18} className="text-purple-300" />
                </div>
                <p className="text-sm text-indigo-200 max-w-sm font-light">Generate an AI insight to analyze this prospect and draft a WhatsApp pitch with matching Webiox demo links.</p>
              </div>
            )}

            {/* AI WhatsApp Reply Helper */}
            <div className="px-6 pb-5 pt-4 border-t border-indigo-500/20 relative z-10 bg-black/20">
              <h4 className="text-[11px] uppercase tracking-wider text-indigo-200 font-bold mb-2 flex items-center gap-1.5">
                <Send size={12} className="text-emerald-400" /> AI WhatsApp Reply Helper
              </h4>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={clientReplyText}
                  onChange={(e) => setClientReplyText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleGenerateAiReply();
                    }
                  }}
                  placeholder='Paste client reply here (e.g., "Price?", "Share details", "Call tomorrow")...'
                  className="flex-1 bg-white/10 border border-indigo-400/30 rounded-lg px-3 py-2 text-xs text-white placeholder-indigo-300/60 focus:outline-none focus:border-cyan-400"
                />
                <button
                  type="button"
                  onClick={handleGenerateAiReply}
                  disabled={loadingReply || !clientReplyText.trim()}
                  className="px-4 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-white text-xs font-semibold transition-colors shrink-0"
                >
                  {loadingReply ? 'Drafting...' : '✨ Draft Reply'}
                </button>
              </div>

              {aiReplyResult && (
                <div className="mt-3 bg-black/40 border border-emerald-500/30 rounded-xl p-3.5 space-y-2.5">
                  <p className="text-xs text-indigo-50 whitespace-pre-wrap leading-relaxed">{aiReplyResult.replyMessage}</p>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleSendCustomWhatsApp(aiReplyResult.replyMessage)}
                        className="inline-flex items-center gap-1.5 text-xs bg-emerald-600 hover:bg-emerald-500 text-white px-3 py-1.5 rounded-lg font-semibold transition-colors"
                      >
                        <FaWhatsapp size={13} /> Open WhatsApp
                      </button>
                      <button
                        type="button"
                        onClick={() => navigator.clipboard.writeText(aiReplyResult.replyMessage)}
                        className="inline-flex items-center gap-1 text-xs bg-white/10 hover:bg-white/20 text-white px-2.5 py-1.5 rounded-lg transition-colors"
                      >
                        <Copy size={12} /> Copy
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (aiReplyResult.suggestedStatus) setLogStatus(aiReplyResult.suggestedStatus);
                        if (aiReplyResult.suggestedType) setLogType(aiReplyResult.suggestedType);
                        if (aiReplyResult.suggestedFollowupDays) setNextFollowup(getOffsetDateStr(aiReplyResult.suggestedFollowupDays));
                        setNote((prev) => prev || `Replied to client ("${clientReplyText.trim().slice(0, 60)}")`);
                        document.getElementById('log-form-container')?.scrollIntoView({ behavior: 'smooth' });
                      }}
                      className="text-[11px] font-semibold text-cyan-300 hover:text-cyan-200 underline"
                    >
                      Apply: {aiReplyResult.suggestedType} • {aiReplyResult.suggestedStatus} (+{aiReplyResult.suggestedFollowupDays || 2}d)
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Activity Timeline */}
          <div className="bg-white border border-border rounded-xl shadow-sm flex-1 overflow-hidden flex flex-col order-2 lg:order-none">
            <div className="p-4 border-b border-slate-100 bg-slate-50/50 flex justify-between items-center">
              <h3 className="font-semibold text-slate-800">Interaction Timeline</h3>
              <span className="text-xs font-medium text-slate-500 bg-white border border-slate-200 px-2 py-1 rounded">
                {filteredLogs.length} of {lead.callLogs ? lead.callLogs.length : 0} Records
              </span>
            </div>


            <div className="p-6 flex-1 overflow-y-auto">
              {!lead.callLogs || lead.callLogs.length === 0 ? (
                <div className="text-center py-16 flex flex-col items-center">
                  <div className="w-16 h-16 rounded-full bg-slate-50 flex items-center justify-center mb-4 border border-slate-100">
                    <Clock size={24} className="text-slate-300" />
                  </div>
                  <h4 className="text-slate-700 font-medium mb-1">No interactions yet</h4>
                  <p className="text-sm text-slate-400 max-w-xs">Log a call, message, or note using the form on the left to start building the timeline.</p>
                </div>
              ) : filteredLogs.length === 0 ? (
                <div className="text-center py-16 flex flex-col items-center">
                  <div className="w-16 h-16 rounded-full bg-slate-50 flex items-center justify-center mb-4 border border-slate-100">
                    <Clock size={24} className="text-slate-300" />
                  </div>
                  <h4 className="text-slate-700 font-medium mb-1">No matching logs</h4>
                  <p className="text-sm text-slate-400 max-w-xs">Try clearing or adjusting your search filters to see all interactions.</p>
                </div>
              ) : (
                <div className="space-y-8 relative before:absolute before:inset-0 before:ml-5 before:-translate-x-px before:h-full before:w-0.5 before:bg-slate-100">
                  {[...filteredLogs].reverse().map((log, i) => (
                    <div key={log._id || i} className="relative flex items-start gap-4 group">
                      
                      {/* Timeline Node */}
                      <div className="relative z-10 w-10 h-10 rounded-full border-4 border-white bg-slate-100 text-slate-400 flex items-center justify-center shrink-0 shadow-sm group-hover:bg-primary group-hover:text-white transition-colors">
                        <MessageSquare size={14} />
                      </div>
                      
                      {/* Event Card */}
                      <div className="flex-1 bg-white border border-slate-100 p-4 rounded-xl shadow-sm hover:shadow-md transition-shadow group-hover:border-slate-200">
                        {/* Meta Header */}
                        <div className="flex justify-between items-start mb-3">
                          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                            <Clock size={12} />
                            {new Date(log.date).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
                          </span>
                          <div className="flex items-center gap-2">
                            {log.typeAtTime && (
                              <span className={`inline-flex items-center justify-center px-2 py-0.5 rounded text-[10px] font-bold border 
                                ${log.typeAtTime.toLowerCase() === 'hot' ? 'bg-red-50 text-red-600 border-red-200' :
                                  log.typeAtTime.toLowerCase() === 'warm' ? 'bg-orange-50 text-orange-600 border-orange-200' :
                                  'bg-blue-50 text-blue-600 border-blue-200'}`}>
                                {log.typeAtTime}
                              </span>
                            )}
                            <button onClick={() => handleEditLog(log)} className="text-slate-400 hover:text-primary transition-colors" title="Edit Interaction">
                              <Edit size={14} />
                            </button>
                            <button onClick={() => handleDeleteLog(log._id)} className="text-slate-400 hover:text-red-500 transition-colors" title="Delete Interaction">
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                        
                        {/* Note Content */}
                        <p className="text-slate-700 text-sm leading-relaxed mb-4 whitespace-pre-wrap">
                          {log.note}
                        </p>
                        
                        {/* State Changes footer */}
                        {(log.statusAtTime || log.nextFollowup) && (
                          <div className="pt-3 border-t border-slate-50 flex flex-wrap gap-4">
                            {log.statusAtTime && (
                              <div className="flex items-center gap-1.5">
                                <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">Status Updated</span>
                                <span className="text-xs font-semibold text-slate-700 bg-slate-100 px-1.5 py-0.5 rounded">{log.statusAtTime}</span>
                              </div>
                            )}
                            {log.nextFollowup && (
                              <div className="flex items-center gap-1.5">
                                <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">Follow-up set</span>
                                <span className="text-xs font-semibold text-orange-600 flex items-center gap-1 bg-orange-50 px-1.5 py-0.5 rounded">
                                  <Calendar size={10} />
                                  {new Date(log.nextFollowup).toLocaleDateString()}
                                </span>
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
          
          {/* Activity Logger */}
          <div id="log-form-container" className="bg-white border border-border rounded-xl shadow-sm overflow-hidden order-3 lg:order-none">
            <div className="p-4 border-b border-slate-100 bg-slate-50/50">
              <h3 className="font-semibold text-slate-800 flex items-center gap-2">
                <Activity size={16} className="text-primary" />
                Log Interaction
              </h3>
            </div>
            <div className="p-5 flex flex-col gap-4">
              
              {/* AI Magic Fill Section for Logs */}
              <div className="bg-indigo-50 border border-indigo-100 rounded-lg p-3">
                <div className="flex justify-between items-center gap-2 mb-2 flex-wrap">
                  <label className="text-[11px] uppercase tracking-wider text-indigo-700 font-bold flex items-center gap-1">
                    <Sparkles size={12}/> AI Call Logger
                  </label>

                  <div className="flex items-center gap-2">
                    <VoiceDictateButton
                      compact
                      currentText={magicLogText}
                      onChangeText={setMagicLogText}
                    />
                    <label className="cursor-pointer text-indigo-600 hover:text-indigo-800 transition-colors flex items-center gap-1 text-[11px] font-semibold">
                      <ImagePlus size={14} /> 
                      <span>Upload Note</span>
                      <input type="file" accept="image/*" className="hidden" onChange={handleLogImageChange} />
                    </label>
                  </div>
                </div>

                {logImagePreview && (
                  <div className="relative inline-block mb-2">
                    <img src={logImagePreview} alt="Preview" className="h-12 rounded border border-indigo-200 object-cover" />
                    <button 
                      type="button" 
                      onClick={() => { setLogImageFile(null); setLogImagePreview(null); }}
                      className="absolute -top-2 -right-2 bg-red-500 text-white rounded-full p-0.5 hover:bg-red-600 shadow-md"
                    >
                      <X size={10} />
                    </button>
                  </div>
                )}

                <div className="flex flex-col sm:flex-row gap-2">
                  <textarea 
                    rows="2"
                    className="w-full border border-indigo-200 rounded-md p-2 text-sm focus:outline-none focus:ring-1 focus:ring-indigo-400 resize-none flex-1 bg-white placeholder:text-indigo-300"
                    placeholder="Dictate your notes e.g. 'Client is hot...'"
                    value={magicLogText}
                    onChange={e => setMagicLogText(e.target.value)}
                  />
                  <button 
                    type="button"
                    onClick={handleMagicLogFill}
                    disabled={extractingLog || (!magicLogText.trim() && !logImageFile)}
                    className="bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-lg px-3 py-2 text-[11px] font-semibold transition-colors flex items-center justify-center shrink-0"
                  >
                    {extractingLog ? 'Processing...' : '✨ Auto-Fill'}
                  </button>
                </div>
              </div>

              <form onSubmit={(e) => handleCallLogSubmit(e, false)} className="flex flex-col gap-4">
                {!editingLogId && noPickupCount >= 2 && !isClosedLead && (
                  <div className={`rounded-lg px-3 py-2 border flex items-center justify-between gap-2 text-xs ${
                    noPickupCount >= 3
                      ? 'bg-rose-50 border-rose-200 text-rose-800'
                      : 'bg-amber-50 border-amber-200 text-amber-800'
                  }`}>
                    <span className="font-semibold">
                      📵 {noPickupCount} unanswered attempt{noPickupCount > 1 ? 's' : ''} logged
                      {noPickupCount >= 3 ? ' — mark Lost (Not Pickup)?' : ' (next unanswered = 3rd attempt)'}
                    </span>
                    {noPickupCount >= 3 && (
                      <button
                        type="button"
                        onClick={handleMarkLostNotPickupDirect}
                        className="shrink-0 px-2.5 py-1 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold transition-colors"
                      >
                        Mark Lost (Not Pickup)
                      </button>
                    )}
                  </div>
                )}
                <CallOutcomeQuickBar
                  selectedDate={nextFollowup}
                  onSelectDate={setNextFollowup}
                  onApplyPreset={(preset) => {
                    setNote(preset.note);
                    if (preset.status) setLogStatus(preset.status);
                    if (preset.type) setLogType(preset.type);
                    setNextFollowup(preset.days !== null ? getOffsetDateStr(preset.days) : '');
                  }}
                />
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <label className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Call Notes</label>
                    <VoiceDictateButton
                      compact
                      currentText={note}
                      onChangeText={(spoken) => {
                        setNote(spoken);
                        const parsedSched = parseScheduleFromNoteText(spoken);
                        if (parsedSched.matched) {
                          if (parsedSched.followupDate) setNextFollowup(parsedSched.followupDate);
                          if (parsedSched.followupTime) setFollowupTime(parsedSched.followupTime);
                          if (parsedSched.followupLabel) setFollowupLabel(parsedSched.followupLabel);
                          if (parsedSched.followupImportant) setFollowupImportant(true);
                        }
                      }}
                    />
                  </div>
                  <textarea 
                    required
                    rows={3} 
                    className="w-full border border-slate-200 rounded-lg p-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all resize-none bg-slate-50 focus:bg-white" 
                    placeholder="What did you discuss?"
                    value={note}
                    onChange={e => {
                      const val = e.target.value;
                      setNote(val);
                      if (val.toLowerCase().includes('lost') || val.toLowerCase().includes('close')) {
                        setLogStatus('Lost');
                        setNextFollowup('');
                        setFollowupTime('');
                        setFollowupImportant(false);
                        return;
                      }
                      const parsedSched = parseScheduleFromNoteText(val);
                      if (parsedSched.matched) {
                        if (parsedSched.followupDate) setNextFollowup(parsedSched.followupDate);
                        if (parsedSched.followupTime) setFollowupTime(parsedSched.followupTime);
                        if (parsedSched.followupLabel) setFollowupLabel(parsedSched.followupLabel);
                        if (parsedSched.followupImportant) setFollowupImportant(true);
                      }
                    }}
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="flex flex-col gap-1.5">
                    <label className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Type</label>
                    <select className="w-full border border-slate-200 rounded-md p-2 text-sm bg-white focus:outline-none focus:border-primary" value={logType} onChange={e => {
                      const val = e.target.value;
                      setLogType(val);
                      if (val === 'Lost' && !note.trim()) {
                        setNote('Lost - Future needs / Not interested');
                      }
                    }}>
                      <option value="Hot">Hot</option>
                      <option value="Warm">Warm</option>
                      <option value="Cold">Cold</option>
                      <option value="Won">Won</option>
                      <option value="Lost">Lost</option>
                    </select>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Status</label>
                    <select 
                      className="w-full border border-slate-200 rounded-md p-2 text-sm bg-white focus:outline-none focus:border-primary" 
                      value={logStatus}
                      onChange={e => {
                        const val = e.target.value;
                        setLogStatus(val);
                        if ((val === 'Lost' || val === 'Permanently Lost') && !note.trim()) {
                          setNote('Lost - Future needs / Not interested');
                        }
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
                <div className="flex flex-col gap-1.5">
                  <label className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Client Spoke In (WhatsApp Language)</label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {[
                      { id: '', label: 'Auto' },
                      { id: 'gujarati', label: '🇮🇳 ગુજરાતી' },
                      { id: 'english', label: '🇬🇧 English' },
                    ].map((opt) => (
                      <button
                        key={opt.id || 'auto'}
                        type="button"
                        onClick={() => setLogPreferredLanguage(opt.id)}
                        className={`py-1.5 px-2 rounded-lg text-xs font-bold border transition-all ${
                          logPreferredLanguage === opt.id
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
                  followupDate={nextFollowup}
                  followupTime={followupTime}
                  followupLabel={followupLabel}
                  followupImportant={followupImportant}
                  onChange={(patch) => {
                    if (patch.followupDate !== undefined) setNextFollowup(patch.followupDate);
                    if (patch.followupTime !== undefined) setFollowupTime(patch.followupTime);
                    if (patch.followupLabel !== undefined) setFollowupLabel(patch.followupLabel);
                    if (patch.followupImportant !== undefined) setFollowupImportant(Boolean(patch.followupImportant));
                  }}
                />
                <div className="flex flex-col gap-2 mt-2">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button type="submit" disabled={savingLog} className="w-full py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg font-medium shadow-sm transition-colors text-sm disabled:opacity-50">
                      {savingLog ? 'Saving...' : editingLogId ? 'Update Interaction' : 'Save Interaction'}
                    </button>
                    {!editingLogId && (
                      <button
                        type="button"
                        disabled={savingLog || !note.trim()}
                        onClick={(e) => handleCallLogSubmit(e, false, true)}
                        className="w-full py-2.5 bg-[#25D366] hover:bg-[#128C7E] text-white rounded-lg font-bold shadow-sm transition-colors text-xs sm:text-sm flex items-center justify-center gap-1.5 disabled:opacity-50"
                      >
                        <FaWhatsapp size={15} />
                        <span>Save & WhatsApp</span>
                      </button>
                    )}
                  </div>
                  {!editingLogId && nextLeadCandidate && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={savingLog || !note.trim()}
                        onClick={(e) => handleCallLogSubmit(e, true)}
                        className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-semibold shadow-sm transition-colors text-sm flex items-center justify-center gap-1.5 disabled:opacity-50"
                      >
                        <span>Save & Next Lead</span>
                        <ArrowRight size={15} />
                      </button>
                      <button
                        type="button"
                        disabled={savingLog}
                        onClick={handleQuickNoAnswerNext}
                        className="w-full py-2.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-lg font-semibold shadow-xs transition-colors text-xs sm:text-sm flex items-center justify-center gap-1.5 disabled:opacity-50"
                      >
                        <PhoneMissed size={14} />
                        <span>No Answer → Next</span>
                      </button>
                    </div>
                  )}
                </div>
                {editingLogId && (
                  <button type="button" onClick={cancelEditLog} className="w-full py-2 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-lg font-medium shadow-sm transition-colors text-sm">
                    Cancel Edit
                  </button>
                )}
              </form>
            </div>
          </div>
        </div>
      </div>

      {/* Update Lead Modal */}
      {isUpdateModalOpen && (
        <Suspense fallback={null}>
          <UpdateLeadModal 
            lead={lead}
            onClose={() => setIsUpdateModalOpen(false)}
            onSuccess={(updatedData) => {
              setLead(updatedData);
              setLogType(updatedData.type || 'Cold');
              setLogStatus(updatedData.status || 'Pending');
              setIsUpdateModalOpen(false);
            }}
          />
        </Suspense>
      )}

      {isScriptModalOpen && (
        <CallScriptModal
          lead={lead}
          onClose={() => setIsScriptModalOpen(false)}
          onLeadUpdated={(updatedLead) => {
            if (updatedLead) setLead(updatedLead);
          }}
        />
      )}

      {contactActionType && (
        <SelectContactModal 
          lead={lead}
          actionType={contactActionType}
          messageType={contactMessageType}
          initialCallNote={whatsappCallNote}
          onWhatsAppOpened={() => {
            markWhatsAppSent(true);
            setWhatsappToastLead({ ...lead, whatsappSent: true });
          }}
          onClose={() => {
            setContactActionType(null);
            setContactMessageType('auto');
            setWhatsappCallNote('');
          }}
        />
      )}

      <WhatsAppAutoLogToast
        lead={whatsappToastLead}
        onLogged={(updatedLead) => {
          setWhatsappToastLead(null);
          if (updatedLead) {
            setLead(updatedLead);
            setLogType(updatedLead.type || 'Cold');
            setLogStatus(updatedLead.status || 'Pending');
          }
        }}
        onDismiss={() => setWhatsappToastLead(null)}
      />

      {/* Sticky Mobile Bottom Quick-Call Bar */}
      <div className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 px-3 py-2 grid grid-cols-3 gap-2 shadow-[0_-4px_16px_rgba(0,0,0,0.08)]">
        <button
          type="button"
          onClick={(e) => handleContactClick(e, 'call')}
          className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-blue-600 text-white text-xs font-bold shadow-xs active:scale-[0.98]"
        >
          <Phone size={14} /> Call Now
        </button>
        <button
          type="button"
          onClick={(e) => handleContactClick(e, 'whatsapp')}
          className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-[#25D366] text-white text-xs font-bold shadow-xs active:scale-[0.98]"
        >
          <FaWhatsapp size={15} /> WhatsApp
        </button>
        <button
          type="button"
          onClick={() => document.getElementById('log-form-container')?.scrollIntoView({ behavior: 'smooth' })}
          className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold shadow-xs active:scale-[0.98]"
        >
          <Activity size={14} /> Log Call
        </button>
      </div>
    </div>
  );

  async function handleQuickNoAnswerNext() {
    if (savingLog || !nextLeadCandidate) return;
    setSavingLog(true);
    try {
      const nextId = String(nextLeadCandidate._id || nextLeadCandidate.id);
      const retryDate = getOffsetDateStr(1);
      const keepStatus = lead.status && lead.status !== 'New' ? lead.status : 'Pending';
      const resolved = resolveNotPickupLostPrompt({
        lead,
        note: "Called — Didn't pick up, scheduled retry tomorrow.",
        status: keepStatus,
        type: lead.type || 'Cold',
        nextFollowup: retryDate,
      });
      await addCallLog(id, {
        note: resolved.note,
        typeAtTime: resolved.type,
        statusAtTime: resolved.status,
        outcome: resolved.outcome || '',
        nextFollowup: resolved.nextFollowup || null,
        followupTime: resolved.nextFollowup ? (followupTime || '10:00') : '',
        followupLabel: resolved.nextFollowup ? (followupLabel || 'Retry Call') : '',
        followupImportant: resolved.nextFollowup ? Boolean(followupImportant) : false,
      });
      navigate(`/leads/${nextId}`);
    } catch (err) {
      console.error(err);
      alert(err.response?.data?.message || 'Error logging attempt.');
    } finally {
      setSavingLog(false);
    }
  }

  async function handleCallLogSubmit(e, advanceToNext = false, openWhatsAppAfter = false) {
    if (e && e.preventDefault) e.preventDefault();
    if (!note) return;
    setSavingLog(true);
    const submittedNote = note.trim();
    try {
      const parsedSched = editingLogId ? { matched: false } : parseScheduleFromNoteText(submittedNote);
      const effectiveNextDate = nextFollowup || parsedSched.followupDate || '';
      const effectiveTime = effectiveNextDate ? (followupTime || parsedSched.followupTime || '') : '';
      const effectiveLabel = effectiveNextDate ? (followupLabel || parsedSched.followupLabel || '') : '';
      const effectiveImportant = effectiveNextDate ? Boolean(followupImportant || parsedSched.followupImportant) : false;

      const resolved = editingLogId
        ? { note: submittedNote, status: logStatus, type: logType, nextFollowup: effectiveNextDate, outcome: '' }
        : resolveNotPickupLostPrompt({
            lead,
            note: submittedNote,
            status: logStatus,
            type: logType,
            nextFollowup: effectiveNextDate,
          });
      const payload = {
        note: resolved.note,
        typeAtTime: resolved.type,
        statusAtTime: resolved.status,
        preferredLanguage: logPreferredLanguage,
        outcome: resolved.outcome || '',
        nextFollowup: resolved.nextFollowup,
        followupTime: resolved.nextFollowup ? effectiveTime : '',
        followupLabel: resolved.nextFollowup ? effectiveLabel : '',
        followupImportant: resolved.nextFollowup ? effectiveImportant : false,
      };
      if (editingLogId) {
        const { data } = await updateCallLog(id, editingLogId, payload);
        setLead(data);
        cancelEditLog();
      } else {
        const nextId = advanceToNext && nextLeadCandidate ? String(nextLeadCandidate._id || nextLeadCandidate.id) : null;
        const { data } = await addCallLog(id, payload);
        setLead(data);
        setNote('');
        setNextFollowup('');
        setFollowupTime('');
        setFollowupLabel('');
        setFollowupImportant(false);
        if (openWhatsAppAfter) {
          setWhatsappCallNote(submittedNote);
          setContactMessageType('call_based');
          setContactActionType('whatsapp');
        } else if (nextId) {
          navigate(`/leads/${nextId}`);
        }
      }
      setMagicLogText('');
      setLogImageFile(null);
      setLogImagePreview(null);
    } catch (err) {
      console.error(err);
      alert(err.response?.data?.message || 'Error saving call log');
    } finally {
      setSavingLog(false);
    }
  }

  function handleLogImageChange(e) {
    const file = e.target.files[0];
    if (file) {
      setLogImageFile(file);
      const reader = new FileReader();
      reader.onloadend = () => setLogImagePreview(reader.result);
      reader.readAsDataURL(file);
    }
  }

  async function handleMagicLogFill() {
    if (!magicLogText.trim() && !logImageFile) return;
    setExtractingLog(true);
    try {
      let imageBase64 = null;
      let mimeType = null;
      if (logImageFile && logImagePreview) {
        imageBase64 = logImagePreview.split(',')[1];
        mimeType = logImageFile.type;
      }

      const { data } = await extractLogFromText(magicLogText, imageBase64, mimeType);
      const localSched = parseScheduleFromNoteText(magicLogText || data.note || '');
      
      if (data.note) setNote(data.note);
      if (['Hot', 'Warm', 'Cold'].includes(data.typeAtTime)) setLogType(data.typeAtTime);
      if (['Pending', 'In Process', 'Send Detail', 'Follow-up Letter', 'Contacted', 'Won', 'Lost'].includes(data.statusAtTime)) setLogStatus(data.statusAtTime);

      const resolvedDate = data.nextFollowup || localSched.followupDate;
      const resolvedTime = data.followupTime || localSched.followupTime;
      const resolvedLabel = data.followupLabel || localSched.followupLabel;
      const resolvedImp = Boolean(data.followupImportant || localSched.followupImportant);

      if (resolvedDate) setNextFollowup(resolvedDate);
      if (resolvedTime) setFollowupTime(resolvedTime);
      if (resolvedLabel) setFollowupLabel(resolvedLabel);
      if (resolvedImp) setFollowupImportant(true);

      setMagicLogText('');
      setLogImageFile(null);
      setLogImagePreview(null);
    } catch (err) {
      console.error(err);
      alert(err.response?.data?.message || 'Failed to extract log data. Make sure AI is configured properly.');
    } finally {
      setExtractingLog(false);
    }
  }
}

export default LeadDetail;
