import { useState, useEffect } from 'react';
import { X, Sparkles, ImagePlus, ChevronDown, CheckCircle2 } from 'lucide-react';
import { updateLead, extractLeadFromText } from '../../api/apiClient';
import { prepareImageForAI, clientHeuristicLeadExtract, mergeMagicFillLeadData } from '../../utils/magicFillUtils';
import LeadOriginField from '../LeadOriginField';
import ReminderScheduleFields from '../ReminderScheduleFields';

export default function UpdateLeadModal({ lead, onClose, onSuccess }) {
  const [formData, setFormData] = useState({
    name: lead?.name || '',
    ownerName: lead?.ownerName || '',
    mobile: lead?.mobile || '',
    address: lead?.address || '',
    mapsUrl: lead?.mapsUrl || '',
    website: lead?.website || '',
    businessType: lead?.businessType || '',
    city: lead?.city || '',
    source: lead?.source || 'Website',
    leadOrigin: lead?.leadOrigin || '',
    department: lead?.department || 'tech',
    isOldData: lead?.isOldData !== undefined ? lead.isOldData : false,
    type: lead?.type || 'Cold',
    status: lead?.status || 'Pending',
    socials: {
      instagram: lead?.socials?.instagram || '',
      facebook: lead?.socials?.facebook || '',
      youtube: lead?.socials?.youtube || '',
      linkedin: lead?.socials?.linkedin || '',
      rating: lead?.socials?.rating || '',
      reviews: lead?.socials?.reviews || '',
      summary: lead?.socials?.summary || '',
      whatsappMessage: lead?.socials?.whatsappMessage || '',
      whatsappMessageGujarati: lead?.socials?.whatsappMessageGujarati || '',
      hours: lead?.socials?.hours || '',
      emails: lead?.socials?.emails || '',
      phones: lead?.socials?.phones || '',
      addressMatch: lead?.socials?.addressMatch || '',
      instagramFollowers: lead?.socials?.instagramFollowers || '',
      facebookFollowers: lead?.socials?.facebookFollowers || '',
      youtubeSubscribers: lead?.socials?.youtubeSubscribers || '',
      leadFacts: lead?.socials?.leadFacts || '',
      whatToBuild: lead?.socials?.whatToBuild || '',
      callScript: lead?.socials?.callScript || '',
      callScriptEnglish: lead?.socials?.callScriptEnglish || '',
      callScriptGujarati: lead?.socials?.callScriptGujarati || '',
      platforms: lead?.socials?.platforms || []
    }
  });

  const [loading, setLoading] = useState(false);
  const [magicText, setMagicText] = useState('');
  const [extracting, setExtracting] = useState(false);
  const [imagePayload, setImagePayload] = useState(null);
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    if (lead) {
      setFormData({
        name: lead.name || '',
        ownerName: lead.ownerName || '',
        mobile: lead.mobile || '',
        address: lead.address || '',
        mapsUrl: lead.mapsUrl || '',
        website: lead.website || '',
        businessType: lead.businessType || '',
        city: lead.city || '',
        source: lead.source || 'Website',
        leadOrigin: lead.leadOrigin || '',
        department: lead.department || 'tech',
        isOldData: lead.isOldData !== undefined ? Boolean(lead.isOldData) : false,
        type: lead.type || 'Cold',
        status: lead.status || 'Pending',
        followupDate: lead.followupDate && !isNaN(new Date(lead.followupDate).getTime())
          ? new Date(lead.followupDate).toISOString().split('T')[0]
          : '',
        followupTime: lead.followupTime || '',
        followupLabel: lead.followupLabel || '',
        followupImportant: Boolean(lead.followupImportant),
        socials: {
          instagram: lead.socials?.instagram || '',
          facebook: lead.socials?.facebook || '',
          youtube: lead.socials?.youtube || '',
          linkedin: lead.socials?.linkedin || '',
          rating: lead.socials?.rating || '',
          reviews: lead.socials?.reviews || '',
          summary: lead.socials?.summary || '',
          whatsappMessage: lead.socials?.whatsappMessage || '',
          whatsappMessageGujarati: lead.socials?.whatsappMessageGujarati || '',
          hours: lead.socials?.hours || '',
          emails: lead.socials?.emails || '',
          phones: lead.socials?.phones || '',
          addressMatch: lead.socials?.addressMatch || '',
          instagramFollowers: lead.socials?.instagramFollowers || '',
          facebookFollowers: lead.socials?.facebookFollowers || '',
          youtubeSubscribers: lead.socials?.youtubeSubscribers || '',
          leadFacts: lead.socials?.leadFacts || '',
          whatToBuild: lead.socials?.whatToBuild || '',
          callScript: lead.socials?.callScript || '',
          callScriptEnglish: lead.socials?.callScriptEnglish || '',
          callScriptGujarati: lead.socials?.callScriptGujarati || '',
          platforms: lead.socials?.platforms || []
        }
      });
    }
  }, [lead]);

  const handleImageChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMessage('');
    try {
      const prepared = await prepareImageForAI(file);
      setImagePayload(prepared);
    } catch (err) {
      console.error(err);
      setErrorMessage('Could not read image file.');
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
            setErrorMessage('');
            try {
              const prepared = await prepareImageForAI(file);
              setImagePayload(prepared);
            } catch (err) {
              console.error(err);
            }
          }
          break;
        }
      }
    };
    document.addEventListener('paste', handlePaste);
    return () => document.removeEventListener('paste', handlePaste);
  }, []);

  const handleMagicFill = async () => {
    if (!magicText.trim() && !imagePayload) return;
    setExtracting(true);
    setErrorMessage('');
    try {
      const { data } = await extractLeadFromText(
        magicText,
        imagePayload?.base64 || null,
        imagePayload?.mimeType || null
      );
      const { nextFormData } = mergeMagicFillLeadData(formData, data, true);
      setFormData(nextFormData);
      setMagicText('');
      setImagePayload(null);
    } catch (err) {
      console.error(err);
      if (magicText.trim() && !imagePayload) {
        const fallbackData = clientHeuristicLeadExtract(magicText);
        const { nextFormData, filledFields } = mergeMagicFillLeadData(formData, fallbackData, true);
        if (filledFields.length > 0) {
          setFormData(nextFormData);
          return;
        }
      }
      setErrorMessage(err.response?.data?.message || 'Failed to extract data. Check AI configuration.');
    } finally {
      setExtracting(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setErrorMessage('');
    try {
      const payload = {
        ...formData,
        followupDate: formData.followupDate ? formData.followupDate : null,
      };
      const { data } = await updateLead(lead._id, payload);
      onSuccess(data);
    } catch (err) {
      console.error(err);
      const msg = err.response?.data?.message || 'Error updating lead profile. Please check input parameters.';
      setErrorMessage(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4 z-50 animate-fadeIn">
      <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="flex justify-between items-center px-6 py-4 border-b border-slate-100 bg-slate-50/80">
          <div>
            <h3 className="font-bold text-slate-800 text-lg">Update Lead Profile</h3>
            <p className="text-xs text-slate-500 font-medium truncate max-w-[320px]">{lead?.name}</p>
          </div>
          <button 
            type="button"
            onClick={onClose} 
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-200/50 rounded-lg transition-colors"
          >
            <X size={20} />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-6 flex flex-col gap-4 overflow-y-auto custom-scrollbar">
          {errorMessage && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-sm font-medium flex items-center gap-2">
              <span className="font-bold shrink-0">⚠️ Error:</span>
              <span className="break-words">{errorMessage}</span>
            </div>
          )}

          {/* AI Magic Fill Section */}
          <div className="bg-purple-50/80 border border-purple-200/60 rounded-xl p-3.5 shadow-sm">
            <div className="flex justify-between items-center mb-2">
              <label className="text-xs uppercase tracking-wider text-purple-800 font-bold flex items-center gap-1.5">
                <Sparkles size={14} className="text-purple-600" /> AI Magic Fill
              </label>
              <label className="cursor-pointer text-purple-700 hover:text-purple-900 transition-colors flex items-center gap-1 text-xs font-semibold bg-white/80 px-2.5 py-1 rounded-md border border-purple-200 shadow-2xs">
                <ImagePlus size={14} /> 
                <span>Upload Card</span>
                <input type="file" accept="image/*" className="hidden" onChange={handleImageChange} />
              </label>
            </div>

            {imagePayload?.preview && (
              <div className="relative inline-block mb-2">
                <img src={imagePayload.preview} alt="Preview" className="h-16 rounded border border-purple-200 object-cover" />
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
                className="w-full bg-white border border-purple-200 rounded-lg p-2.5 text-xs text-slate-800 placeholder:text-purple-300 focus:outline-none focus:ring-2 focus:ring-purple-400 resize-none flex-1"
                placeholder="Paste text or image (Ctrl+V) from WhatsApp or business card..."
                value={magicText}
                onChange={e => setMagicText(e.target.value)}
              />
              <button 
                type="button" 
                onClick={handleMagicFill}
                disabled={extracting || (!magicText.trim() && !imagePayload)}
                className="bg-purple-600 hover:bg-purple-700 disabled:opacity-50 text-white rounded-lg px-3 py-2 text-xs font-semibold transition-colors flex items-center justify-center shrink-0 shadow-sm"
              >
                {extracting ? 'Extracting...' : '✨ Auto-Fill'}
              </button>
            </div>
          </div>

          <form id="updateLeadForm" onSubmit={handleSubmit} className="flex flex-col gap-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs uppercase tracking-wider text-slate-500 font-semibold mb-1">
                  Business Name <span className="text-red-500">*</span>
                </label>
                <input 
                  required 
                  type="text" 
                  className="w-full border border-slate-300 rounded-lg p-2.5 text-sm focus:border-slate-800 focus:ring-1 focus:ring-slate-800 focus:outline-none" 
                  value={formData.name} 
                  onChange={e => setFormData({...formData, name: e.target.value})} 
                />
              </div>
              <div>
                <label className="block text-xs uppercase tracking-wider text-slate-500 font-semibold mb-1">
                  Mobile Number <span className="text-red-500">*</span>
                </label>
                <input 
                  required 
                  type="text" 
                  className="w-full border border-slate-300 rounded-lg p-2.5 text-sm focus:border-slate-800 focus:ring-1 focus:ring-slate-800 focus:outline-none" 
                  value={formData.mobile} 
                  onChange={e => setFormData({...formData, mobile: e.target.value})} 
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs uppercase tracking-wider text-slate-500 font-semibold mb-1">Owner / Contact Name</label>
                <input 
                  type="text" 
                  className="w-full border border-slate-300 rounded-lg p-2.5 text-sm focus:border-slate-800 focus:ring-1 focus:ring-slate-800 focus:outline-none" 
                  value={formData.ownerName} 
                  onChange={e => setFormData({...formData, ownerName: e.target.value})} 
                  placeholder="e.g. Ramesh Bhai" 
                />
              </div>
              <div>
                <label className="block text-xs uppercase tracking-wider text-slate-500 font-semibold mb-1">Business Type / Category</label>
                <input 
                  type="text" 
                  className="w-full border border-slate-300 rounded-lg p-2.5 text-sm focus:border-slate-800 focus:ring-1 focus:ring-slate-800 focus:outline-none" 
                  value={formData.businessType} 
                  onChange={e => setFormData({...formData, businessType: e.target.value})} 
                  placeholder="e.g. Automotive, Real Estate"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs uppercase tracking-wider text-slate-500 font-semibold mb-1">City</label>
                <input 
                  type="text" 
                  className="w-full border border-slate-300 rounded-lg p-2.5 text-sm focus:border-slate-800 focus:ring-1 focus:ring-slate-800 focus:outline-none" 
                  value={formData.city} 
                  onChange={e => setFormData({...formData, city: e.target.value})} 
                  placeholder="e.g. Surat" 
                />
              </div>
              <div>
                <label className="block text-xs uppercase tracking-wider text-slate-500 font-semibold mb-1">Address</label>
                <input 
                  type="text" 
                  className="w-full border border-slate-300 rounded-lg p-2.5 text-sm focus:border-slate-800 focus:ring-1 focus:ring-slate-800 focus:outline-none" 
                  value={formData.address} 
                  onChange={e => setFormData({...formData, address: e.target.value})} 
                  placeholder="Shop / Area address" 
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs uppercase tracking-wider text-slate-500 font-semibold mb-1">Google Maps Link</label>
                <input 
                  type="text" 
                  className="w-full border border-slate-300 rounded-lg p-2.5 text-sm focus:border-slate-800 focus:ring-1 focus:ring-slate-800 focus:outline-none" 
                  value={formData.mapsUrl} 
                  onChange={e => setFormData({...formData, mapsUrl: e.target.value})} 
                  placeholder="https://maps.google.com/..." 
                />
              </div>
              <div>
                <label className="block text-xs uppercase tracking-wider text-slate-500 font-semibold mb-1">Website URL</label>
                <input 
                  type="text" 
                  className="w-full border border-slate-300 rounded-lg p-2.5 text-sm focus:border-slate-800 focus:ring-1 focus:ring-slate-800 focus:outline-none" 
                  value={formData.website} 
                  onChange={e => setFormData({...formData, website: e.target.value})} 
                  placeholder="https://example.com" 
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs uppercase tracking-wider text-slate-500 font-semibold mb-1">Lead Type</label>
                <select 
                  className="w-full border border-slate-300 rounded-lg p-2.5 text-sm bg-white focus:border-slate-800 focus:outline-none" 
                  value={formData.type} 
                  onChange={e => setFormData({...formData, type: e.target.value})}
                >
                  <option value="Hot">🔥 Hot</option>
                  <option value="Warm">⚡ Warm</option>
                  <option value="Cold">❄️ Cold</option>
                  <option value="Won">🏆 Won</option>
                  <option value="Lost">❌ Lost</option>
                </select>
              </div>

              <div>
                <label className="block text-xs uppercase tracking-wider text-slate-500 font-semibold mb-1">Lead Status</label>
                <select 
                  className="w-full border border-slate-300 rounded-lg p-2.5 text-sm bg-white focus:border-slate-800 focus:outline-none" 
                  value={formData.status} 
                  onChange={e => setFormData({...formData, status: e.target.value})}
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

              <div>
                <label className="block text-xs uppercase tracking-wider text-slate-500 font-semibold mb-1">Source / Ask For</label>
                <input
                  type="text"
                  list="ask-for-options-edit"
                  className="w-full border border-slate-300 rounded-lg p-2.5 text-sm bg-white focus:border-slate-800 focus:outline-none"
                  value={formData.source}
                  onChange={e => setFormData({...formData, source: e.target.value})}
                  placeholder="e.g. Website, Booking Portal, CRM..."
                />
                <datalist id="ask-for-options-edit">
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
              labelClassName="block text-xs uppercase tracking-wider text-slate-500 font-semibold mb-1"
              inputClassName="w-full border border-slate-300 rounded-lg p-2.5 text-sm bg-white focus:border-slate-800 focus:outline-none"
            />

            {((formData.status || '').toLowerCase().includes('follow') || formData.followupDate) && (
              <ReminderScheduleFields
                compact
                followupDate={formData.followupDate || ''}
                followupTime={formData.followupTime || ''}
                followupLabel={formData.followupLabel || ''}
                followupImportant={Boolean(formData.followupImportant)}
                onChange={(patch) => setFormData((prev) => ({ ...prev, ...patch }))}
              />
            )}

            {/* Department and Data Era Controls */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-slate-50 p-3 rounded-xl border border-slate-200">
              <div>
                <label className="block text-xs uppercase tracking-wider text-slate-700 font-bold mb-1">
                  Department
                </label>
                <select
                  className="w-full border border-slate-300 rounded-lg p-2.5 text-sm bg-white focus:border-slate-800 focus:outline-none font-semibold text-slate-800"
                  value={formData.department}
                  onChange={e => setFormData({ ...formData, department: e.target.value })}
                >
                  <option value="tech">💻 Tech Dept</option>
                  <option value="marketing">📢 Marketing Dept</option>
                </select>
              </div>

              <div>
                <label className="block text-xs uppercase tracking-wider text-slate-700 font-bold mb-1">
                  Data Era / Classification
                </label>
                <select
                  className="w-full border border-slate-300 rounded-lg p-2.5 text-sm bg-white focus:border-slate-800 focus:outline-none font-semibold text-slate-800"
                  value={formData.isOldData ? 'old' : 'new'}
                  onChange={e => setFormData({ ...formData, isOldData: e.target.value === 'old' })}
                >
                  <option value="new">✨ Active (New System)</option>
                  <option value="old">📦 Old Data Archive</option>
                </select>
              </div>
            </div>

            {/* Social Media Details */}
            <details className="group border border-slate-200 rounded-xl bg-slate-50 open:bg-white transition-colors">
              <summary className="flex items-center justify-between cursor-pointer p-3 font-semibold text-slate-700 select-none text-xs uppercase tracking-wider">
                <span className="flex items-center gap-1.5"><Sparkles size={14} className="text-purple-600" /> Social Media & Online Profiles</span>
                <ChevronDown size={16} className="text-slate-400 group-open:-rotate-180 transition-transform duration-200" />
              </summary>
              <div className="p-4 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-[11px] uppercase tracking-wider text-slate-500 font-semibold mb-1">Instagram</label>
                  <input 
                    type="text" 
                    className="w-full border border-slate-300 rounded-lg p-2 text-xs focus:border-slate-800 focus:outline-none" 
                    value={formData.socials.instagram} 
                    onChange={e => setFormData({...formData, socials: {...formData.socials, instagram: e.target.value}})} 
                    placeholder="URL or handle" 
                  />
                </div>
                <div>
                  <label className="block text-[11px] uppercase tracking-wider text-slate-500 font-semibold mb-1">Facebook</label>
                  <input 
                    type="text" 
                    className="w-full border border-slate-300 rounded-lg p-2 text-xs focus:border-slate-800 focus:outline-none" 
                    value={formData.socials.facebook} 
                    onChange={e => setFormData({...formData, socials: {...formData.socials, facebook: e.target.value}})} 
                    placeholder="URL or page" 
                  />
                </div>
                <div>
                  <label className="block text-[11px] uppercase tracking-wider text-slate-500 font-semibold mb-1">LinkedIn</label>
                  <input 
                    type="text" 
                    className="w-full border border-slate-300 rounded-lg p-2 text-xs focus:border-slate-800 focus:outline-none" 
                    value={formData.socials.linkedin} 
                    onChange={e => setFormData({...formData, socials: {...formData.socials, linkedin: e.target.value}})} 
                    placeholder="URL or profile" 
                  />
                </div>
                <div>
                  <label className="block text-[11px] uppercase tracking-wider text-slate-500 font-semibold mb-1">YouTube</label>
                  <input 
                    type="text" 
                    className="w-full border border-slate-300 rounded-lg p-2 text-xs focus:border-slate-800 focus:outline-none" 
                    value={formData.socials.youtube} 
                    onChange={e => setFormData({...formData, socials: {...formData.socials, youtube: e.target.value}})} 
                    placeholder="URL or channel" 
                  />
                </div>
                <div>
                  <label className="block text-[11px] uppercase tracking-wider text-slate-500 font-semibold mb-1">Instagram Followers</label>
                  <input 
                    type="text" 
                    className="w-full border border-slate-300 rounded-lg p-2 text-xs focus:border-slate-800 focus:outline-none" 
                    value={formData.socials.instagramFollowers} 
                    onChange={e => setFormData({...formData, socials: {...formData.socials, instagramFollowers: e.target.value}})} 
                    placeholder="e.g. 18.9K" 
                  />
                </div>
                <div>
                  <label className="block text-[11px] uppercase tracking-wider text-slate-500 font-semibold mb-1">YouTube Subscribers</label>
                  <input 
                    type="text" 
                    className="w-full border border-slate-300 rounded-lg p-2 text-xs focus:border-slate-800 focus:outline-none" 
                    value={formData.socials.youtubeSubscribers} 
                    onChange={e => setFormData({...formData, socials: {...formData.socials, youtubeSubscribers: e.target.value}})} 
                    placeholder="e.g. 5.09K" 
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] uppercase tracking-wider text-slate-500 font-semibold mb-1">Key Facts on Lead</label>
                  <textarea
                    rows={2}
                    className="w-full border border-slate-300 rounded-lg p-2 text-xs focus:border-slate-800 focus:outline-none"
                    value={formData.socials.leadFacts}
                    onChange={e => setFormData({...formData, socials: {...formData.socials, leadFacts: e.target.value}})}
                    placeholder="Facts to catch attention on the call (reviews, IG followers, gaps)"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] uppercase tracking-wider text-slate-500 font-semibold mb-1">What We Build For Lead</label>
                  <textarea
                    rows={2}
                    className="w-full border border-slate-300 rounded-lg p-2 text-xs focus:border-slate-800 focus:outline-none"
                    value={formData.socials.whatToBuild}
                    onChange={e => setFormData({...formData, socials: {...formData.socials, whatToBuild: e.target.value}})}
                    placeholder="Specific website / booking portal / WhatsApp CRM we can build"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] uppercase tracking-wider text-slate-500 font-semibold mb-1">Call Script (English - VIP Business)</label>
                  <textarea
                    rows={3}
                    className="w-full border border-slate-300 rounded-lg p-2 text-xs focus:border-slate-800 focus:outline-none"
                    value={formData.socials.callScriptEnglish || formData.socials.callScript}
                    onChange={e => setFormData({...formData, socials: {...formData.socials, callScriptEnglish: e.target.value, callScript: e.target.value}})}
                    placeholder="Word-for-word English VIP business call script"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] uppercase tracking-wider text-slate-500 font-semibold mb-1">Call Script (Gujarati - Businessman)</label>
                  <textarea
                    rows={3}
                    className="w-full border border-slate-300 rounded-lg p-2 text-xs focus:border-slate-800 focus:outline-none"
                    value={formData.socials.callScriptGujarati}
                    onChange={e => setFormData({...formData, socials: {...formData.socials, callScriptGujarati: e.target.value}})}
                    placeholder="Word-for-word Gujarati businessman call script"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] uppercase tracking-wider text-slate-500 font-semibold mb-1">Personalized WhatsApp Pitch (English)</label>
                  <textarea
                    rows={3}
                    className="w-full border border-slate-300 rounded-lg p-2 text-xs focus:border-slate-800 focus:outline-none"
                    value={formData.socials.whatsappMessage}
                    onChange={e => setFormData({...formData, socials: {...formData.socials, whatsappMessage: e.target.value}})}
                    placeholder="Pre-filled English WhatsApp outreach message for this lead"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] uppercase tracking-wider text-slate-500 font-semibold mb-1">Personalized WhatsApp Pitch (Gujarati)</label>
                  <textarea
                    rows={3}
                    className="w-full border border-slate-300 rounded-lg p-2 text-xs focus:border-slate-800 focus:outline-none"
                    value={formData.socials.whatsappMessageGujarati}
                    onChange={e => setFormData({...formData, socials: {...formData.socials, whatsappMessageGujarati: e.target.value}})}
                    placeholder="Pre-filled Gujarati WhatsApp outreach message for this lead"
                  />
                </div>
              </div>
            </details>
          </form>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-100 bg-slate-50/80 flex items-center justify-end gap-3 mt-auto">
          <button 
            type="button" 
            onClick={onClose} 
            className="px-4 py-2 text-slate-600 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 font-medium text-sm transition-colors shadow-2xs"
          >
            Cancel
          </button>
          <button 
            type="submit" 
            form="updateLeadForm" 
            disabled={loading} 
            className="px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-medium text-sm transition-all shadow-sm min-w-[120px] flex items-center justify-center gap-2"
          >
            {loading ? (
              <>
                <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                <span>Saving...</span>
              </>
            ) : (
              <>
                <CheckCircle2 size={16} />
                <span>Save Updates</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
