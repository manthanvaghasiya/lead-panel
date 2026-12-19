import { useState } from 'react';
import { Check, X } from 'lucide-react';
import { FaWhatsapp } from 'react-icons/fa';
import { addCallLog } from '../api/apiClient';
import { getOffsetDateStr } from '../utils/contactUtils';

export default function WhatsAppAutoLogToast({ lead, onLogged, onDismiss }) {
  const [saving, setSaving] = useState(false);
  if (!lead) return null;

  const leadId = lead._id || lead.id;

  const handleQuickLog = async (statusAtTime, note, daysOffset) => {
    if (!leadId || saving) return;
    setSaving(true);
    try {
      const { data } = await addCallLog(leadId, {
        note,
        statusAtTime,
        typeAtTime: lead.type || 'Cold',
        nextFollowup: getOffsetDateStr(daysOffset),
      });
      onLogged?.(data);
    } catch (err) {
      console.error('Quick WhatsApp log failed:', err);
      alert(err.response?.data?.message || 'Could not save quick log.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed bottom-16 md:bottom-4 right-3 left-3 sm:left-auto sm:right-4 z-[70] max-w-md bg-slate-900 text-white rounded-2xl shadow-2xl border border-slate-700 p-3.5 flex flex-col gap-2.5 animate-in fade-in slide-in-from-bottom-4 duration-200">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
            <FaWhatsapp size={15} />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-bold truncate">WhatsApp opened for {lead.name}</p>
            <p className="text-[11px] text-slate-400">1-click log outreach & set follow-up?</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          className="text-slate-400 hover:text-white p-1 rounded"
          title="Dismiss"
        >
          <X size={15} />
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={saving}
          onClick={() => handleQuickLog('Send Detail', 'Sent Webiox demo links & details on WhatsApp.', 2)}
          className="flex-1 min-w-[140px] px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
        >
          <Check size={13} /> {saving ? 'Saving...' : 'Sent Details (+2d)'}
        </button>
        <button
          type="button"
          disabled={saving}
          onClick={() => handleQuickLog('Contacted', 'Contacted on WhatsApp.', 1)}
          className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold transition-colors disabled:opacity-50"
        >
          Contacted (+1d)
        </button>
      </div>
    </div>
  );
}
