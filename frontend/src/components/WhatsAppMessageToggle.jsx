import { useState, useEffect } from 'react';
import { FaWhatsapp } from 'react-icons/fa';
import { getSendWhatsAppMessageEnabled, setSendWhatsAppMessageEnabled } from '../utils/contactUtils';

export default function WhatsAppMessageToggle({ className = '' }) {
  const [enabled, setEnabled] = useState(() => getSendWhatsAppMessageEnabled());

  useEffect(() => {
    const sync = () => setEnabled(getSendWhatsAppMessageEnabled());
    window.addEventListener('webiox-wa-msg-toggle', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('webiox-wa-msg-toggle', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const handleToggle = (e) => {
    const next = Boolean(e.target.checked);
    setEnabled(next);
    setSendWhatsAppMessageEnabled(next);
  };

  return (
    <label
      title={
        enabled
          ? 'Ticked: clicking WhatsApp sends the pre-filled pitch message'
          : 'Unticked: clicking WhatsApp opens the chat without sending any message'
      }
      className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-bold cursor-pointer select-none transition-colors shrink-0 ${
        enabled
          ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100/70'
          : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200/70'
      } ${className}`}
    >
      <input
        type="checkbox"
        checked={enabled}
        onChange={handleToggle}
        className="w-4 h-4 rounded accent-emerald-600 cursor-pointer"
      />
      <FaWhatsapp size={14} className={enabled ? 'text-emerald-600 shrink-0' : 'text-slate-400 shrink-0'} />
      <span className="whitespace-nowrap">
        {enabled ? 'Send WA Message' : 'No WA Message'}
      </span>
    </label>
  );
}
