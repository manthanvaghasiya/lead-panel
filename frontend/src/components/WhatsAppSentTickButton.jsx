import { Check } from 'lucide-react';

export default function WhatsAppSentTickButton({
  sent = false,
  onToggle,
  compact = false,
  className = '',
}) {
  const isSent = Boolean(sent);

  return (
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onToggle?.();
      }}
      title={
        isSent
          ? 'WhatsApp message sent ✓ (Click to unmark)'
          : 'Not sent on WhatsApp yet (Click to tick as Sent ✓)'
      }
      aria-pressed={isSent}
      className={`inline-flex items-center justify-center gap-1 rounded-md border font-bold transition-all cursor-pointer select-none shrink-0 ${
        compact ? 'px-1.5 py-1 text-[11px]' : 'px-2.5 py-1.5 text-xs'
      } ${
        isSent
          ? 'bg-emerald-600 text-white border-emerald-700 shadow-xs hover:bg-emerald-700'
          : 'bg-white text-slate-400 border-slate-200 hover:border-emerald-400 hover:text-emerald-600 hover:bg-emerald-50/60'
      } ${className}`}
    >
      <Check size={compact ? 12 : 14} strokeWidth={isSent ? 3 : 2.2} className="shrink-0" />
      {!compact && <span>{isSent ? 'WA Sent' : 'Mark WA'}</span>}
    </button>
  );
}
