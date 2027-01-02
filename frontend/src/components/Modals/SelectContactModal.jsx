import { useState, useEffect, useMemo, useRef } from 'react';
import { X, Sparkles, Link2, Plus, Trash2, FileText, Share2, ExternalLink, Wand2, RotateCcw } from 'lucide-react';
import { FaPhoneAlt, FaWhatsapp } from 'react-icons/fa';
import { generateCallFollowupWhatsApp, updateSettings } from '../../api/apiClient';
import VoiceDictateButton from '../VoiceDictateButton';
import {
  extractMobileNumbers,
  getLeadWhatsAppMessage,
  buildCallBasedWhatsAppMessage,
  openWhatsAppChat,
  dialPhoneNumber,
  getWhatsAppOpenMode,
  saveWhatsAppOpenMode,
  detectPreferredLanguageFromLead,
  isCarDealerLead,
  isSelfDriveCarRentalLead,
  getCarDealerProposalPdf,
  appendProposalPdfToMessage,
  removeProposalPdfFromMessage,
  shareOrDownloadProposalPdf,
} from '../../utils/contactUtils';
import {
  getMatchingPortfolioLinks,
  mergeNicheLinksIntoLibrary,
} from '../../utils/portfolioLibrary';

export default function SelectContactModal({
  lead,
  actionType,
  initialCallNote = '',
  onClose,
  onWhatsAppOpened,
}) {
  const numbers = extractMobileNumbers(lead?.mobile);
  const hasCallLogs = Boolean(
    initialCallNote || (Array.isArray(lead?.callLogs) && lead.callLogs.length > 0)
  );

  const latestCallNote = useMemo(() => {
    if (initialCallNote) return initialCallNote;
    const logs = Array.isArray(lead?.callLogs) ? lead.callLogs : [];
    return logs.length > 0 ? String(logs[logs.length - 1]?.note || '').trim() : '';
  }, [lead?.callLogs, initialCallNote]);

  const detectedLang = useMemo(
    () => detectPreferredLanguageFromLead(lead, latestCallNote) || 'gujarati',
    [lead, latestCallNote]
  );

  const portfolioMatch = useMemo(
    () => getMatchingPortfolioLinks(lead?.businessType, lead?.source, lead?.socials?.summary),
    [lead?.businessType, lead?.source, lead?.socials?.summary]
  );

  const [selectedNumber, setSelectedNumber] = useState(() => numbers[0] || '');
  const [previewLang, setPreviewLang] = useState(detectedLang);
  const [gujText, setGujText] = useState('');
  const [engText, setEngText] = useState('');
  const [generatingAi, setGeneratingAi] = useState(false);
  const [aiReady, setAiReady] = useState(false);
  const [aiStatusLabel, setAiStatusLabel] = useState('AI Generated from Logs');
  const [aiInstruction, setAiInstruction] = useState('');
  const [aiError, setAiError] = useState('');
  const [waMode, setWaMode] = useState(() => getWhatsAppOpenMode());

  // Custom Niche Reference Link state (auto-shown when lead niche has no saved demo yet)
  const [showCustomLinkBox, setShowCustomLinkBox] = useState(!portfolioMatch.hasExactNicheMatch);
  const [linkInput, setLinkInput] = useState('');
  const [customLinks, setCustomLinks] = useState([]);
  const [saveLinkForNiche, setSaveLinkForNiche] = useState(true);
  const isCarDealer = useMemo(() => isCarDealerLead(lead) && !isSelfDriveCarRentalLead(lead), [lead]);
  const [includeCarPdf, setIncludeCarPdf] = useState(() => isCarDealerLead(lead) && !isSelfDriveCarRentalLead(lead));
  const [pdfActionStatus, setPdfActionStatus] = useState('');

  const userEditedRef = useRef(false);
  const autoAiAttemptedRef = useRef('');

  useEffect(() => {
    if (!lead) return;
    const nums = extractMobileNumbers(lead.mobile);
    setSelectedNumber(nums[0] || '');
    setPreviewLang(detectPreferredLanguageFromLead(lead, latestCallNote) || 'gujarati');
    setShowCustomLinkBox(!portfolioMatch.hasExactNicheMatch);
    setLinkInput('');
    setCustomLinks([]);
    setIncludeCarPdf(isCarDealerLead(lead) && !isSelfDriveCarRentalLead(lead));
    setPdfActionStatus('');
    setAiReady(false);
    setAiStatusLabel('AI Generated from Logs');
    setAiInstruction('');
    setAiError('');
    userEditedRef.current = false;
  }, [lead, latestCallNote, portfolioMatch.hasExactNicheMatch]);

  const applyInstantBaseDraft = () => {
    let nextGu = hasCallLogs
      ? buildCallBasedWhatsAppMessage(lead, latestCallNote, 'gujarati', [], customLinks)
      : getLeadWhatsAppMessage(lead, 'gujarati', customLinks);
    let nextEn = hasCallLogs
      ? buildCallBasedWhatsAppMessage(lead, latestCallNote, 'english', [], customLinks)
      : getLeadWhatsAppMessage(lead, 'english', customLinks);

    if (includeCarPdf) {
      nextGu = appendProposalPdfToMessage(nextGu, 'gujarati');
      nextEn = appendProposalPdfToMessage(nextEn, 'english');
    } else {
      nextGu = removeProposalPdfFromMessage(nextGu);
      nextEn = removeProposalPdfFromMessage(nextEn);
    }

    setGujText(nextGu);
    setEngText(nextEn);
    setAiReady(false);
    setAiError('');
  };

  // Build instant base draft from logs (or 1st pitch) + any custom links + Car Dealer PDF link
  useEffect(() => {
    if (!lead || userEditedRef.current) return;
    applyInstantBaseDraft();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lead, hasCallLogs, latestCallNote, customLinks, includeCarPdf]);

  const runAiGeneration = async ({
    linksOverride = customLinks,
    instructionOverride = '',
    improveMode = false,
    forceApply = false,
  } = {}) => {
    const leadId = String(lead?._id || lead?.id || '');
    if (!leadId || generatingAi) return;
    const trimmedInstr = String(instructionOverride || '').trim();
    setGeneratingAi(true);
    setAiError('');
    try {
      const { data } = await generateCallFollowupWhatsApp(
        leadId,
        latestCallNote,
        [],
        linksOverride,
        {
          improveMode: Boolean(improveMode || trimmedInstr),
          userInstruction: trimmedInstr,
          currentMessageGujarati: gujText,
          currentMessageEnglish: engText,
        }
      );
      if (forceApply || !userEditedRef.current) {
        if (data?.messageGujarati) {
          setGujText(
            includeCarPdf
              ? appendProposalPdfToMessage(data.messageGujarati, 'gujarati')
              : removeProposalPdfFromMessage(data.messageGujarati)
          );
        }
        if (data?.messageEnglish) {
          setEngText(
            includeCarPdf
              ? appendProposalPdfToMessage(data.messageEnglish, 'english')
              : removeProposalPdfFromMessage(data.messageEnglish)
          );
        }
        const ok = Boolean(data?.messageGujarati || data?.messageEnglish);
        setAiReady(ok);
        if (ok) {
          setAiStatusLabel(
            trimmedInstr
              ? '✨ Added to Message'
              : improveMode
              ? '✨ Improved by AI'
              : 'AI Generated from Logs'
          );
          if (trimmedInstr) {
            setAiInstruction('');
          }
        }
      }
    } catch (err) {
      const msg = err?.response?.data?.message || err?.message || 'AI request failed.';
      console.warn('Auto AI WhatsApp generation skipped:', msg);
      if (forceApply) {
        setAiError(msg);
      }
    } finally {
      setGeneratingAi(false);
    }
  };

  // Automatically generate AI message from call logs (or when custom link is added)
  useEffect(() => {
    if (actionType !== 'whatsapp' || !lead) return;
    const leadId = String(lead._id || lead.id || '');
    const customSig = customLinks.join('|');
    const runKey = `${leadId}:${latestCallNote}:${customSig}`;
    if (!hasCallLogs && customLinks.length === 0) return;
    if (autoAiAttemptedRef.current === runKey) return;
    autoAiAttemptedRef.current = runKey;

    const timer = setTimeout(() => {
      runAiGeneration({ linksOverride: customLinks });
    }, 120);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actionType, lead, hasCallLogs, latestCallNote, customLinks]);

  if (!lead || numbers.length === 0) return null;

  const handleAddCustomLink = async () => {
    const rawParts = linkInput
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => (/^https?:\/\//i.test(s) ? s : `https://${s}`));

    if (rawParts.length === 0) return;

    const nextLinks = [...new Set([...customLinks, ...rawParts])];
    userEditedRef.current = false;
    setCustomLinks(nextLinks);
    setLinkInput('');

    if (saveLinkForNiche && lead.businessType) {
      const nextLib = mergeNicheLinksIntoLibrary(lead.businessType, rawParts);
      if (nextLib) {
        updateSettings({ portfolioLibrary: nextLib }).catch(() => {});
      }
    }
  };

  const handleRemoveCustomLink = (urlToRemove) => {
    userEditedRef.current = false;
    setCustomLinks((prev) => prev.filter((u) => u !== urlToRemove));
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

  const preferredFromCall = detectPreferredLanguageFromLead(lead, latestCallNote);

  return (
    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 z-[75] animate-in fade-in duration-150">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-xl max-h-[92vh] overflow-hidden flex flex-col">
        {/* Header */}
        <div className="flex justify-between items-center p-4 border-b border-slate-100 bg-slate-50">
          <div className="min-w-0">
            <h3 className="font-extrabold text-slate-900 flex items-center gap-2 text-sm sm:text-base flex-wrap">
              <FaWhatsapp className="text-[#25D366] shrink-0" size={18} />
              <span className="truncate">{lead.name}</span>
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
              {hasCallLogs
                ? 'AI auto-drafted message from your call logs'
                : 'Personalized WhatsApp intro ready to send'}
              {lead.businessType ? ` • ${lead.businessType}` : ''}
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

          {/* New Niche Missing Example Box (appears automatically when niche has no saved link, or when toggled) */}
          {showCustomLinkBox && (
            <div className="bg-amber-50/80 border border-amber-200 rounded-xl p-3 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                  <Link2 size={14} className="text-amber-600 shrink-0" />
                  <span>
                    {portfolioMatch.hasExactNicheMatch
                      ? `Add extra demo link for ${lead.name}`
                      : `No saved demo found for "${lead.businessType || 'this niche'}" — add a reference link`}
                  </span>
                </div>
                {portfolioMatch.hasExactNicheMatch && (
                  <button
                    type="button"
                    onClick={() => setShowCustomLinkBox(false)}
                    className="text-amber-700 hover:text-amber-900 p-0.5"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>

              <div className="flex gap-2">
                <input
                  type="url"
                  value={linkInput}
                  onChange={(e) => setLinkInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddCustomLink();
                    }
                  }}
                  placeholder="Paste demo / website link (e.g. https://example.com)"
                  className="flex-1 text-xs bg-white border border-amber-300 rounded-lg px-2.5 py-2 focus:outline-none focus:border-indigo-500 text-slate-800 placeholder:text-slate-400"
                />
                <button
                  type="button"
                  onClick={handleAddCustomLink}
                  disabled={!linkInput.trim()}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-xs font-bold shrink-0 transition-colors"
                >
                  <Plus size={13} />
                  <span>Add Link</span>
                </button>
              </div>

              {lead.businessType && (
                <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-amber-900 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={saveLinkForNiche}
                    onChange={(e) => setSaveLinkForNiche(e.target.checked)}
                    className="rounded accent-amber-600"
                  />
                  <span>Save this link for future <strong>{lead.businessType}</strong> leads</span>
                </label>
              )}

              {customLinks.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {customLinks.map((u) => (
                    <span
                      key={u}
                      className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-white border border-amber-300 text-[11px] font-semibold text-slate-700"
                    >
                      <span className="truncate max-w-[220px]">{u.replace(/^https?:\/\/(www\.)?/i, '')}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveCustomLink(u)}
                        className="text-rose-500 hover:text-rose-700"
                        title="Remove link"
                      >
                        <Trash2 size={11} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Voice + Text AI Instruction Bar: Speak what to add OR click 1-tap AI Improve */}
          <div className="bg-indigo-50/80 border border-indigo-200 rounded-xl p-3 space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="text-xs font-bold text-indigo-950 flex items-center gap-1.5">
                <Wand2 size={14} className="text-indigo-600 shrink-0" />
                <span>Speak or tell AI what to add in this message</span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={generatingAi}
                  onClick={() => runAiGeneration({ improveMode: true, forceApply: true })}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-[11px] font-bold shadow-xs transition-colors"
                  title="Automatically polish & improve both Gujarati and English messages from your call logs"
                >
                  <Sparkles size={12} />
                  <span>{generatingAi && !aiInstruction.trim() ? 'Improving...' : 'Improve Message'}</span>
                </button>
                <button
                  type="button"
                  disabled={generatingAi}
                  onClick={() => {
                    userEditedRef.current = false;
                    applyInstantBaseDraft();
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-600 text-[11px] font-bold transition-colors"
                  title="Reset back to base draft"
                >
                  <RotateCcw size={11} />
                </button>
              </div>
            </div>

            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
              <input
                type="text"
                value={aiInstruction}
                onChange={(e) => setAiInstruction(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && aiInstruction.trim()) {
                    e.preventDefault();
                    runAiGeneration({ instructionOverride: aiInstruction, improveMode: true, forceApply: true });
                  }
                }}
                placeholder="e.g. 'આમાં 7 દિવસમાં ડિલિવરી અને કાલે 11 વાગ્યે ડેમો એડ કરો' or speak with mic..."
                className="flex-1 min-w-[200px] text-xs bg-white border border-indigo-200 rounded-lg px-2.5 py-2 focus:outline-none focus:border-indigo-500 text-slate-800 placeholder:text-slate-400"
              />
              <div className="flex items-center gap-1.5 shrink-0">
                <VoiceDictateButton
                  compact
                  currentText={aiInstruction}
                  onChangeText={setAiInstruction}
                  onStopWithText={(spokenText) => {
                    setAiInstruction(spokenText);
                    runAiGeneration({ instructionOverride: spokenText, improveMode: true, forceApply: true });
                  }}
                />
                <button
                  type="button"
                  disabled={!aiInstruction.trim() || generatingAi}
                  onClick={() => runAiGeneration({ instructionOverride: aiInstruction, improveMode: true, forceApply: true })}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-[11px] font-bold transition-colors"
                >
                  <Sparkles size={11} />
                  <span>{generatingAi && aiInstruction.trim() ? 'Adding...' : 'Add to Msg'}</span>
                </button>
              </div>
            </div>

            {aiError && (
              <p className="text-[11px] font-semibold text-rose-600">{aiError}</p>
            )}
          </div>

          {/* Clean Message Box + Simple Gujarati / English Switcher */}
          <div className="border border-slate-200 rounded-xl overflow-hidden bg-slate-50/60">
            <div className="flex items-center justify-between px-3 py-2 bg-slate-100 border-b border-slate-200 gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                {generatingAi ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 animate-pulse">
                    <Sparkles size={12} /> AI updating Gujarati & English...
                  </span>
                ) : aiReady ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded bg-emerald-100 text-emerald-700 border border-emerald-200">
                    <Sparkles size={11} /> {aiStatusLabel}
                  </span>
                ) : (
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                    WhatsApp Message
                  </span>
                )}
              </div>

              <div className="inline-flex bg-white p-0.5 rounded-lg border border-slate-200">
                <button
                  type="button"
                  onClick={() => setPreviewLang('gujarati')}
                  className={`px-3 py-1 rounded-md text-xs font-bold transition-colors ${
                    previewLang === 'gujarati' ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  🇮🇳 ગુજરાતી
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewLang('english')}
                  className={`px-3 py-1 rounded-md text-xs font-bold transition-colors ${
                    previewLang === 'english' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  🇬🇧 English
                </button>
              </div>
            </div>

            <div className="p-2.5 bg-white">
              <textarea
                rows={9}
                value={previewLang === 'gujarati' ? gujText : engText}
                onChange={(e) => {
                  userEditedRef.current = true;
                  if (previewLang === 'gujarati') setGujText(e.target.value);
                  else setEngText(e.target.value);
                }}
                className="w-full text-xs sm:text-[13px] leading-relaxed text-slate-800 bg-slate-50 border border-slate-200 rounded-lg p-3 focus:outline-none focus:border-emerald-500 resize-y"
              />
            </div>

            {!showCustomLinkBox && (
              <div className="px-3 py-1.5 bg-slate-50 border-t border-slate-200/70 flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setShowCustomLinkBox(true)}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:text-indigo-800"
                >
                  <Link2 size={11} /> + Add custom demo link
                </button>
              </div>
            )}
          </div>

          {/* Dedicated Car Dealership 7-Page Proposal PDF (Auto-Matches Gujarati / English Tab) */}
          {isCarDealer && (() => {
            const activePdf = getCarDealerProposalPdf(previewLang);
            const activeMessage = previewLang === 'gujarati' ? gujText : engText;
            return (
              <div className="bg-emerald-50/80 border border-emerald-200 rounded-xl p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
                      <FileText size={16} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold text-emerald-950 truncate">
                        {activePdf.label}
                      </p>
                      <p className="text-[11px] text-emerald-700 truncate">
                        Auto-selected in {previewLang === 'gujarati' ? 'Gujarati' : 'English'} • Webiox Dealership Deck
                      </p>
                    </div>
                  </div>
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-900 cursor-pointer shrink-0">
                    <input
                      type="checkbox"
                      checked={includeCarPdf}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setIncludeCarPdf(checked);
                        setGujText((prev) => checked ? appendProposalPdfToMessage(prev, 'gujarati') : removeProposalPdfFromMessage(prev));
                        setEngText((prev) => checked ? appendProposalPdfToMessage(prev, 'english') : removeProposalPdfFromMessage(prev));
                      }}
                      className="rounded accent-emerald-600"
                    />
                    <span>Include Link in Message</span>
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      setPdfActionStatus('preparing');
                      const res = await shareOrDownloadProposalPdf(previewLang, lead, activeMessage);
                      setPdfActionStatus(res.mode);
                      setTimeout(() => setPdfActionStatus(''), 4000);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-colors"
                  >
                    <Share2 size={13} />
                    <span>
                      {pdfActionStatus === 'preparing'
                        ? 'Preparing PDF...'
                        : pdfActionStatus === 'downloaded'
                        ? `✓ Downloaded ${previewLang === 'gujarati' ? 'Gujarati' : 'English'} PDF (Drop in WhatsApp)`
                        : `Share / Download ${previewLang === 'gujarati' ? 'ગુજરાતી' : 'English'} PDF`}
                    </span>
                  </button>
                  <a
                    href={activePdf.localPath}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white hover:bg-emerald-100 border border-emerald-300 text-emerald-800 text-xs font-bold transition-colors"
                  >
                    <ExternalLink size={12} />
                    <span>Preview PDF</span>
                  </a>
                </div>
              </div>
            );
          })()}
        </div>

        <div className="p-3 border-t border-slate-100 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => handleSendWhatsApp(previewLang)}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#25D366] hover:bg-[#128C7E] text-white text-xs sm:text-sm font-extrabold shadow-xs transition-colors"
            >
              <FaWhatsapp size={15} />
              Send {previewLang === 'gujarati' ? 'ગુજરાતી' : 'English'} on WhatsApp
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
