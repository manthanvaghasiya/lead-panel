import { useState, useMemo, useEffect } from 'react';
import { X, PhoneCall, Copy, Phone, Lightbulb, Wrench, User, Sparkles } from 'lucide-react';
import { generateLeadCallingKit, getLead } from '../../api/apiClient';
import {
  buildDefaultCallingKit,
  formatCallScriptSections,
  formatCallScriptPointWiseText,
  extractMobileNumbers,
  getCleanOwnerName,
  buildTelUrl,
  dialPhoneNumber,
} from '../../utils/contactUtils';

export default function CallScriptModal({ lead, onClose, onLeadUpdated }) {
  const [currentLead, setCurrentLead] = useState(lead);
  const [scriptLang, setScriptLang] = useState(() => lead?.preferredLanguage || 'gujarati');
  const [generating, setGenerating] = useState(false);

  useEffect(() => {
    setCurrentLead(lead);
    if (lead?.preferredLanguage) setScriptLang(lead.preferredLanguage);
    const lid = String(lead?._id || lead?.id || '');
    if (lid && !lead?._fullLoaded) {
      getLead(lid).then((res) => {
        if (res?.data?._id) setCurrentLead(res.data);
      }).catch(() => {});
    }
  }, [lead]);

  const callCount = Array.isArray(currentLead?.callLogs) ? currentLead.callLogs.length : 0;
  const savedScriptLogCount = Number(currentLead?.socials?.callScriptLogCount || 0);
  const hasFreshSavedScript = callCount <= savedScriptLogCount;
  const defaultKit = useMemo(() => buildDefaultCallingKit(currentLead), [currentLead]);
  const displayFacts = (hasFreshSavedScript && currentLead?.socials?.leadFacts?.trim()) || defaultKit.leadFacts;
  const displayBuild = currentLead?.socials?.whatToBuild?.trim() || defaultKit.whatToBuild;
  const savedEn = hasFreshSavedScript ? (currentLead?.socials?.callScriptEnglish?.trim() || currentLead?.socials?.callScript?.trim()) : '';
  const savedGu = hasFreshSavedScript ? currentLead?.socials?.callScriptGujarati?.trim() : '';
  const englishScript = savedEn || defaultKit.callScriptEnglish || defaultKit.callScript;
  const gujaratiScript = savedGu || defaultKit.callScriptGujarati || defaultKit.callScript;

  const hasSavedScript = Boolean(savedGu || savedEn);

  const activeScript = scriptLang === 'gujarati' ? gujaratiScript : englishScript;
  const sections = useMemo(() => formatCallScriptSections(activeScript), [activeScript]);
  const numbers = extractMobileNumbers(currentLead?.mobile);
  const ownerName = getCleanOwnerName(currentLead?.ownerName);
  const leadId = String(currentLead?._id || currentLead?.id || '');

  const handleAiPersonalize = async () => {
    if (!leadId || generating) return;
    setGenerating(true);
    try {
      const { data } = await generateLeadCallingKit(leadId);
      if (data) {
        setCurrentLead(data);
        if (typeof onLeadUpdated === 'function') onLeadUpdated(data);
      }
    } catch (e) {
      console.error(e);
      const isRateLimit = e.response?.status === 429 || e.response?.data?.message?.includes('429') || e.response?.data?.message?.includes('quota');
      if (isRateLimit) {
        alert('AI rate limit reached — please wait 30 seconds and try again.');
      } else {
        alert(e.response?.data?.message || 'Failed to generate personalized script.');
      }
    } finally {
      setGenerating(false);
    }
  };

  if (!currentLead) return null;

  return (
    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 z-[70]">
      <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="p-4 sm:p-5 bg-slate-900 text-white flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <PhoneCall size={17} className="text-emerald-400 shrink-0" />
              <h3 className="font-extrabold text-base sm:text-lg truncate">Full Call Script — {currentLead.name}</h3>
              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                callCount > 0 || hasSavedScript
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/30'
                  : 'bg-indigo-500/20 text-indigo-200 border-indigo-400/30'
              }`}>
                {callCount > 0
                  ? `Follow-up Call #${callCount + 1}${hasSavedScript ? ' • AI' : ' • Next Script'}`
                  : hasSavedScript ? 'Custom Saved' : 'Smart Niche Script'}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300 mt-1">
              {ownerName && (
                <span className="inline-flex items-center gap-1">
                  <User size={12} /> {ownerName}
                </span>
              )}
              {currentLead.city && <span>• {currentLead.city}</span>}
              {currentLead.businessType && <span>• {currentLead.businessType}</span>}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleAiPersonalize}
              disabled={generating}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-bold transition-colors"
              title="Generate a unique AI script specifically for this lead and save it"
            >
              <Sparkles size={13} />
              <span>{generating ? 'Writing...' : callCount > 0 ? `✨ AI Follow-up #${callCount + 1}` : hasSavedScript ? '✨ Rewrite AI' : '✨ AI Personalize'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors"
            >
              <X size={20} />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
          {(displayFacts || displayBuild) && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {displayFacts && (
                <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-3">
                  <h4 className="text-[11px] font-bold uppercase tracking-wider text-amber-900 flex items-center gap-1.5 mb-1.5">
                    <Lightbulb size={13} className="text-amber-600" /> Key Facts
                  </h4>
                  <p className="text-xs text-slate-700 whitespace-pre-wrap leading-relaxed">{displayFacts}</p>
                </div>
              )}
              {displayBuild && (
                <div className="bg-indigo-50/70 border border-indigo-200 rounded-xl p-3">
                  <h4 className="text-[11px] font-bold uppercase tracking-wider text-indigo-900 flex items-center gap-1.5 mb-1.5">
                    <Wrench size={13} className="text-indigo-600" /> What We Build
                  </h4>
                  <p className="text-xs text-slate-700 whitespace-pre-wrap leading-relaxed">{displayBuild}</p>
                </div>
              )}
            </div>
          )}

          {/* Language Switch + Steps */}
          <div className="bg-slate-900 text-slate-100 rounded-xl p-4 border border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div className="inline-flex w-full sm:w-auto bg-slate-800 p-0.5 rounded-lg border border-slate-700">
                <button
                  type="button"
                  onClick={() => setScriptLang('gujarati')}
                  className={`flex-1 sm:flex-none px-3 py-1.5 rounded-md text-xs font-bold transition-colors ${
                    scriptLang === 'gujarati' ? 'bg-emerald-600 text-white' : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Gujarati (Businessman)
                </button>
                <button
                  type="button"
                  onClick={() => setScriptLang('english')}
                  className={`flex-1 sm:flex-none px-3 py-1.5 rounded-md text-xs font-bold transition-colors ${
                    scriptLang === 'english' ? 'bg-indigo-600 text-white' : 'text-slate-300 hover:text-white'
                  }`}
                >
                  English (VIP Business)
                </button>
              </div>
              <button
                type="button"
                onClick={() => navigator.clipboard.writeText(formatCallScriptPointWiseText(activeScript))}
                className="inline-flex items-center gap-1.5 text-xs font-semibold bg-white/10 hover:bg-white/20 text-white px-3 py-1.5 rounded-lg transition-colors"
              >
                <Copy size={12} /> Copy Script
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {sections.map((sec) => (
                <div key={sec.step} className="bg-slate-800/80 border border-slate-700/80 rounded-lg p-3 flex flex-col gap-1.5">
                  <div className="flex items-center gap-2">
                    <span className={`w-5 h-5 rounded-full text-[11px] font-bold flex items-center justify-center shrink-0 ${
                      scriptLang === 'gujarati'
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                        : 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/40'
                    }`}>
                      {sec.step}
                    </span>
                    <span className="text-xs font-bold uppercase tracking-wider text-emerald-300">{sec.title}</span>
                  </div>
                  <p className="text-xs sm:text-[13px] text-slate-100 whitespace-pre-wrap leading-relaxed">{sec.body}</p>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="p-3.5 sm:p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2">
          {numbers.length > 0 ? (
            <a
              href={buildTelUrl(numbers[0]) || '#'}
              onClick={(e) => {
                e.preventDefault();
                dialPhoneNumber(numbers[0], { leadName: currentLead?.name, leadId });
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-bold shadow-xs transition-colors"
            >
              <Phone size={14} /> Call Now ({numbers[0]})
            </a>
          ) : (
            <span />
          )}
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-xs sm:text-sm font-semibold transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
