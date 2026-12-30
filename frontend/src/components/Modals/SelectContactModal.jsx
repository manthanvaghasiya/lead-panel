import { useState, useEffect, useMemo, useRef } from 'react';
import { X, Send, Sparkles, PhoneCall } from 'lucide-react';
import { FaPhoneAlt, FaWhatsapp } from 'react-icons/fa';
import { generateCallFollowupWhatsApp } from '../../api/apiClient';
import {
  extractMobileNumbers,
  getLeadWhatsAppMessage,
  buildCallBasedWhatsAppMessage,
  buildGentleNudgeWhatsAppMessage,
  buildPostCallSummaryWhatsAppMessage,
  buildMiniProposalWhatsAppMessage,
  openWhatsAppChat,
  dialPhoneNumber,
  getWhatsAppOpenMode,
  saveWhatsAppOpenMode,
  detectPreferredLanguageFromLead,
  CALL_FOLLOWUP_TOPICS,
} from '../../utils/contactUtils';

function buildMessageForTypeAndLang(lead, messageType, lang, callDiscussion = '', selectedTopics = []) {
  if (messageType === 'call_based') {
    return buildCallBasedWhatsAppMessage(lead, callDiscussion, lang, selectedTopics);
  }
  if (messageType === 'nudge') return buildGentleNudgeWhatsAppMessage(lead, lang);
  if (messageType === 'recap') return buildPostCallSummaryWhatsAppMessage(lead, lang);
  if (messageType === 'proposal') return buildMiniProposalWhatsAppMessage(lead, lang);
  return getLeadWhatsAppMessage(lead, lang);
}

export default function SelectContactModal({
  lead,
  actionType,
  messageType = 'auto',
  initialCallNote = '',
  onClose,
  onWhatsAppOpened,
}) {
  const numbers = extractMobileNumbers(lead?.mobile);
  const isSecondTimeOrAfterCall = Boolean(
    lead?.whatsappSent || (Array.isArray(lead?.callLogs) && lead.callLogs.length > 0) || initialCallNote
  );

  const resolvedDefaultMode = useMemo(() => {
    if (messageType && messageType !== 'auto') return messageType;
    return isSecondTimeOrAfterCall ? 'call_based' : 'pitch';
  }, [messageType, isSecondTimeOrAfterCall]);

  const latestCallNote = useMemo(() => {
    if (initialCallNote) return initialCallNote;
    const logs = Array.isArray(lead?.callLogs) ? lead.callLogs : [];
    return logs.length > 0 ? String(logs[logs.length - 1]?.note || '').trim() : '';
  }, [lead?.callLogs, initialCallNote]);

  const detectedLang = useMemo(
    () => detectPreferredLanguageFromLead(lead, latestCallNote) || 'gujarati',
    [lead, latestCallNote]
  );

  const [selectedNumber, setSelectedNumber] = useState(() => numbers[0] || '');
  const [activeMode, setActiveMode] = useState(resolvedDefaultMode);
  const [callDiscussion, setCallDiscussion] = useState(latestCallNote);
  const [selectedTopics, setSelectedTopics] = useState(['features', 'demos']);
  const [previewLang, setPreviewLang] = useState(detectedLang);
  const [gujText, setGujText] = useState('');
  const [engText, setEngText] = useState('');
  const [generatingAi, setGeneratingAi] = useState(false);
  const [aiPolished, setAiPolished] = useState(false);
  const [waMode, setWaMode] = useState(() => getWhatsAppOpenMode());
  const userEditedRef = useRef(false);
  const autoAiAttemptedRef = useRef('');

  useEffect(() => {
    if (!lead) return;
    const nums = extractMobileNumbers(lead.mobile);
    setSelectedNumber(nums[0] || '');
    setActiveMode(resolvedDefaultMode);
    setCallDiscussion(latestCallNote);
    setPreviewLang(detectPreferredLanguageFromLead(lead, latestCallNote) || 'gujarati');
    setAiPolished(false);
    userEditedRef.current = false;
  }, [lead, resolvedDefaultMode, latestCallNote]);

  useEffect(() => {
    if (!lead) return;
    setGujText(buildMessageForTypeAndLang(lead, activeMode, 'gujarati', callDiscussion, selectedTopics));
    setEngText(buildMessageForTypeAndLang(lead, activeMode, 'english', callDiscussion, selectedTopics));
    setAiPolished(false);
  }, [lead, activeMode, callDiscussion, selectedTopics]);

  const runAiDraft = async (topicsOverride = selectedTopics, silent = false) => {
    const leadId = String(lead?._id || lead?.id || '');
    if (!leadId || generatingAi) return;
    setGeneratingAi(true);
    try {
      const { data } = await generateCallFollowupWhatsApp(leadId, callDiscussion, topicsOverride);
      if (!silent || !userEditedRef.current) {
        if (data?.messageGujarati) setGujText(data.messageGujarati);
        if (data?.messageEnglish) setEngText(data.messageEnglish);
        setAiPolished(Boolean(data?.messageGujarati || data?.messageEnglish));
      }
    } catch (err) {
      if (!silent) {
        console.error(err);
        const isRateLimit = err.response?.status === 429 || err.response?.data?.message?.includes('429');
        alert(isRateLimit ? 'AI rate limit reached — please wait a few seconds.' : (err.response?.data?.message || 'Failed to draft AI message.'));
      }
    } finally {
      setGeneratingAi(false);
    }
  };

  // Auto-polish silently in background when opening Based on Call mode with a real call note
  useEffect(() => {
    if (actionType !== 'whatsapp' || activeMode !== 'call_based' || !lead) return;
    const noteKey = `${String(lead._id || lead.id || '')}:${latestCallNote}`;
    if (!latestCallNote || latestCallNote.length < 8 || autoAiAttemptedRef.current === noteKey) return;
    autoAiAttemptedRef.current = noteKey;
    const timer = setTimeout(() => {
      runAiDraft(selectedTopics, true);
    }, 150);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actionType, activeMode, lead, latestCallNote]);

  if (!lead || numbers.length === 0) return null;

  const toggleTopic = (key) => {
    userEditedRef.current = false;
    setSelectedTopics((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const handleCallNumber = (number) => {
    dialPhoneNumber(number, { leadName: lead?.name, leadId: String(lead?._id || lead?.id || '') });
    onClose();
  };

  const handleSendWhatsApp = (lang) => {
    const targetNum = selectedNumber || numbers[0];
    const msg = lang === 'gujarati' ? gujText : engText;
    if (openWhatsAppChat(targetNum, msg, waMode)) {
      onWhatsAppOpened?.(lead);
    }
    onClose();
  };

  // Call number picker (multi-number only)
  if (actionType === 'call') {
    return (
      <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4 z-50 animate-in fade-in duration-200">
        <div className="bg-white rounded-xl shadow-2xl w-full max-w-sm overflow-hidden flex flex-col">
          <div className="flex justify-between items-center p-4 border-b border-slate-100 bg-slate-50">
            <div>
              <h3 className="font-bold text-slate-800 flex items-center gap-2">
                <FaPhoneAlt className="text-blue-500" /> Select Number to Call
              </h3>
              <p className="text-[11px] text-slate-500 font-medium mt-0.5">for {lead.name}</p>
            </div>
            <button onClick={onClose} className="text-slate-400 hover:text-slate-700 transition-colors p-1 rounded-md hover:bg-slate-200/50">
              <X size={20} />
            </button>
          </div>

          <div className="p-4 flex flex-col gap-3">
            {numbers.map((num, idx) => (
              <button
                key={idx}
                onClick={() => handleCallNumber(num)}
                className="flex items-center justify-between w-full p-4 rounded-xl border border-slate-200 hover:border-cyan-300 hover:bg-cyan-50 transition-all group"
              >
                <span className="font-semibold text-slate-700 text-lg group-hover:text-cyan-700 transition-colors">
                  {num}
                </span>
                <span className="text-xs font-bold px-2 py-1 bg-slate-100 text-slate-500 rounded-lg group-hover:bg-cyan-100 group-hover:text-cyan-600 transition-colors">
                  Call
                </span>
              </button>
            ))}
          </div>

          <div className="p-3 border-t border-slate-100 bg-slate-50 flex justify-end">
            <button onClick={onClose} className="px-4 py-2 text-sm font-semibold text-slate-600 hover:text-slate-800 transition-colors">
              Cancel
            </button>
          </div>
        </div>
      </div>
    );
  }

  const preferredFromCall = detectPreferredLanguageFromLead(lead, callDiscussion);

  return (
    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 z-[75] animate-in fade-in duration-150">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-xl max-h-[92vh] overflow-hidden flex flex-col">
        {/* Header */}
        <div className="flex justify-between items-center p-4 border-b border-slate-100 bg-slate-50">
          <div className="min-w-0">
            <h3 className="font-extrabold text-slate-900 flex items-center gap-2 text-sm sm:text-base flex-wrap">
              <FaWhatsapp className="text-[#25D366] shrink-0" size={18} />
              <span className="truncate">
                {activeMode === 'call_based' ? 'Call Follow-Up WhatsApp' : 'Choose WhatsApp Language'}
              </span>
              {preferredFromCall && (
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                  preferredFromCall === 'gujarati'
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-indigo-50 text-indigo-700 border-indigo-200'
                }`}>
                  Client spoke: {preferredFromCall === 'gujarati' ? 'ગુજરાતી' : 'English'}
                </span>
              )}
            </h3>
            <p className="text-[11px] text-slate-500 font-medium mt-0.5 truncate">
              {lead.name}{isSecondTimeOrAfterCall ? ' • Follow-up after call' : ' • First-time outreach'}
            </p>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-700 transition-colors p-1.5 rounded-lg hover:bg-slate-200/50 shrink-0">
            <X size={20} />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-3.5">
          {/* Number picker if multiple mobile numbers exist */}
          {numbers.length > 1 && (
            <div className="space-y-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Select Mobile Number</span>
              <div className="flex flex-wrap gap-2">
                {numbers.map((num) => (
                  <button
                    key={num}
                    type="button"
                    onClick={() => setSelectedNumber(num)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-all ${
                      selectedNumber === num
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-200 hover:border-slate-400'
                    }`}
                  >
                    {num}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Mode Selector: After-Call vs 1st Pitch vs Nudge vs Proposal */}
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { key: 'call_based', label: '📞 Based on Call' },
              { key: 'pitch', label: '✨ 1st Pitch' },
              { key: 'recap', label: '✅ Recap' },
              { key: 'proposal', label: '📄 Proposal' },
              { key: 'nudge', label: '⏰ 24h Nudge' },
            ].map((m) => (
              <button
                key={m.key}
                type="button"
                onClick={() => {
                  userEditedRef.current = false;
                  setActiveMode(m.key);
                }}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors ${
                  activeMode === m.key
                    ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {/* Call-Based Custom Discussion Input + Topic Chips + AI Dual-Language Draft */}
          {activeMode === 'call_based' && (
            <div className="bg-indigo-50/80 border border-indigo-200 rounded-xl p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] font-extrabold uppercase tracking-wider text-indigo-900 flex items-center gap-1.5">
                  <PhoneCall size={12} className="text-indigo-600" />
                  What did client ask on call?
                </label>
                <button
                  type="button"
                  onClick={() => runAiDraft(selectedTopics, false)}
                  disabled={generatingAi}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-[11px] font-bold shadow-xs transition-colors shrink-0"
                >
                  <Sparkles size={11} />
                  {generatingAi ? 'Polishing...' : '✨ AI Polish (Guj + Eng)'}
                </button>
              </div>
              <textarea
                rows={2}
                value={callDiscussion}
                onChange={(e) => {
                  userEditedRef.current = false;
                  setCallDiscussion(e.target.value);
                }}
                placeholder="Type what client asked (e.g. 'EMI calculator + 7 day delivery + cost + demo links')"
                className="w-full text-xs bg-white border border-indigo-200 rounded-lg p-2 focus:outline-none focus:border-indigo-500 resize-none text-slate-800 placeholder:text-slate-400"
              />
              <div className="flex flex-wrap gap-1.5">
                {CALL_FOLLOWUP_TOPICS.map((t) => {
                  const active = selectedTopics.includes(t.key);
                  return (
                    <button
                      key={t.key}
                      type="button"
                      onClick={() => toggleTopic(t.key)}
                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold border transition-colors ${
                        active
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-white text-slate-600 border-indigo-200 hover:border-indigo-400'
                      }`}
                    >
                      {t.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* 1-Tap Language Action Buttons */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => handleSendWhatsApp('gujarati')}
              className={`flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-sm shadow-sm transition-all active:scale-[0.99] ${
                preferredFromCall === 'gujarati' ? 'ring-2 ring-emerald-300 ring-offset-1' : ''
              }`}
            >
              <span>🇮🇳</span>
              <span>ગુજરાતી (Gujarati)</span>
              <Send size={14} />
            </button>
            <button
              type="button"
              onClick={() => handleSendWhatsApp('english')}
              className={`flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-sm shadow-sm transition-all active:scale-[0.99] ${
                preferredFromCall === 'english' ? 'ring-2 ring-indigo-300 ring-offset-1' : ''
              }`}
            >
              <span>🇬🇧</span>
              <span>English</span>
              <Send size={14} />
            </button>
          </div>

          {/* Live Preview / Edit Tabs */}
          <div className="border border-slate-200 rounded-xl overflow-hidden bg-slate-50/60">
            <div className="flex items-center justify-between px-3 py-2 bg-slate-100 border-b border-slate-200">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">Preview / Edit Text</span>
                {generatingAi ? (
                  <span className="text-[10px] font-bold text-indigo-600 animate-pulse">✨ AI Polishing...</span>
                ) : aiPolished ? (
                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 border border-emerald-200">
                    ✨ AI Polished
                  </span>
                ) : null}
              </div>
              <div className="inline-flex bg-white p-0.5 rounded-lg border border-slate-200">
                <button
                  type="button"
                  onClick={() => setPreviewLang('gujarati')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors ${
                    previewLang === 'gujarati' ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  ગુજરાતી
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewLang('english')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors ${
                    previewLang === 'english' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  English
                </button>
              </div>
            </div>
            <div className="p-2.5 bg-white">
              <textarea
                rows={7}
                value={previewLang === 'gujarati' ? gujText : engText}
                onChange={(e) => {
                  userEditedRef.current = true;
                  if (previewLang === 'gujarati') setGujText(e.target.value);
                  else setEngText(e.target.value);
                }}
                className="w-full text-xs leading-relaxed text-slate-800 bg-slate-50 border border-slate-200 rounded-lg p-2.5 focus:outline-none focus:border-emerald-500 resize-y"
              />
            </div>
          </div>
        </div>

        <div className="p-3 border-t border-slate-100 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => handleSendWhatsApp(previewLang)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#25D366] hover:bg-[#128C7E] text-white text-xs font-extrabold shadow-xs transition-colors"
            >
              <FaWhatsapp size={14} />
              Send {previewLang === 'gujarati' ? 'ગુજરાતી' : 'English'} Now
            </button>
            <div className="inline-flex bg-white p-0.5 rounded-lg border border-slate-200" title="Choose how WhatsApp opens">
              <button
                type="button"
                onClick={() => setWaMode(saveWhatsAppOpenMode('app'))}
                className={`px-2 py-1 rounded-md text-[10px] font-bold transition-colors ${
                  waMode === 'app' ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                ⚡ App
              </button>
              <button
                type="button"
                onClick={() => setWaMode(saveWhatsAppOpenMode('web'))}
                className={`px-2 py-1 rounded-md text-[10px] font-bold transition-colors ${
                  waMode === 'web' ? 'bg-slate-800 text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                🌐 Web
              </button>
            </div>
          </div>
          <button onClick={onClose} className="px-4 py-2 text-xs sm:text-sm font-semibold text-slate-600 hover:text-slate-800 transition-colors">
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
