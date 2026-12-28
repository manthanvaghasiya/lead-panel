import { Bell, BellRing, Clock, Calendar } from 'lucide-react';
import { getOffsetDateStr, getNextMondayDateStr, formatReminderTimeDisplay } from '../utils/contactUtils';

const IMPORTANT_LABEL_RE = /\b(meeting|meet|demo|urgent|emergency|important|visit|zoom|gmeet|office|priority|critical)\b/i;

const QUICK_TIMES = [
  { label: '10:00 AM', value: '10:00' },
  { label: '11:30 AM', value: '11:30' },
  { label: '2:30 PM', value: '14:30' },
  { label: '5:00 PM', value: '17:00' },
];

const QUICK_PRESETS = [
  {
    label: '📋 Follow-up 10am (Notify)',
    getPatch: () => ({
      followupDate: getOffsetDateStr(1),
      followupTime: '10:00',
      followupLabel: 'Follow-up',
      followupImportant: false,
    }),
  },
  {
    label: '🤝 Today 10am Meeting (Alarm)',
    getPatch: () => ({
      followupDate: getOffsetDateStr(0),
      followupTime: '10:00',
      followupLabel: 'Client Meeting',
      followupImportant: true,
    }),
  },
  {
    label: '🗓️ Monday Meeting (Alarm)',
    getPatch: () => ({
      followupDate: getNextMondayDateStr(),
      followupTime: '11:00',
      followupLabel: 'Monday Meeting',
      followupImportant: true,
    }),
  },
  {
    label: '🚨 Urgent / Emergency (Alarm)',
    getPatch: () => ({
      followupDate: getOffsetDateStr(0),
      followupTime: '16:00',
      followupLabel: 'Urgent Important Call',
      followupImportant: true,
    }),
  },
];

export default function ReminderScheduleFields({
  followupDate = '',
  followupTime = '',
  followupLabel = '',
  followupImportant = false,
  onChange,
  compact = false,
}) {
  const update = (patch) => {
    if (typeof onChange === 'function') {
      onChange(patch);
    }
  };

  return (
    <div className={`rounded-xl border transition-colors ${followupImportant ? 'bg-amber-50/70 border-amber-300' : 'bg-slate-50/80 border-slate-200'} ${compact ? 'p-3 space-y-2.5' : 'p-3.5 space-y-3'}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
          <Clock size={12} className={followupImportant ? 'text-amber-600' : 'text-indigo-600'} />
          Reminder Type
        </span>
        <div className="inline-flex items-center gap-1 rounded-full bg-white p-0.5 border border-slate-200">
          <button
            type="button"
            onClick={() => update({ followupImportant: false })}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold transition-all ${
              !followupImportant
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Bell size={11} />
            Follow-up (Notify Only)
          </button>
          <button
            type="button"
            onClick={() => update({ followupImportant: true })}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold transition-all ${
              followupImportant
                ? 'bg-amber-500 text-white shadow-xs'
                : 'text-slate-600 hover:text-amber-700'
            }`}
          >
            <BellRing size={11} className={followupImportant ? 'animate-pulse' : ''} />
            Meeting / Urgent (Alarm 🔔)
          </button>
        </div>
      </div>

      {/* 1-Tap Quick Reminder Presets */}
      <div className="flex flex-wrap gap-1.5">
        {QUICK_PRESETS.map((preset) => (
          <button
            key={preset.label}
            type="button"
            onClick={() => update(preset.getPatch())}
            className="px-2 py-1 rounded-md text-[11px] font-semibold bg-white hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 border border-slate-200 hover:border-indigo-300 transition-colors"
          >
            {preset.label}
          </button>
        ))}
      </div>

      {/* Date & Time Inputs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div className="flex flex-col gap-1">
          <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1">
            <Calendar size={10} /> Date
          </label>
          <input
            type="date"
            value={followupDate || ''}
            onChange={(e) => update({ followupDate: e.target.value })}
            className="w-full border border-slate-200 rounded-lg p-2 text-xs sm:text-sm bg-white focus:outline-none focus:border-indigo-500"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1">
            <Clock size={10} /> Time {followupTime ? `(${formatReminderTimeDisplay(followupTime)})` : '(Default 10:00 AM)'}
          </label>
          <input
            type="time"
            value={followupTime || ''}
            onChange={(e) => update({ followupTime: e.target.value })}
            className="w-full border border-slate-200 rounded-lg p-2 text-xs sm:text-sm bg-white focus:outline-none focus:border-indigo-500"
          />
        </div>
      </div>

      {/* Quick Time Pills */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[10px] font-bold text-slate-400 uppercase mr-0.5">Time:</span>
        {QUICK_TIMES.map((t) => (
          <button
            key={t.value}
            type="button"
            onClick={() => update({ followupTime: t.value })}
            className={`px-2 py-0.5 rounded text-[11px] font-semibold border transition-colors ${
              followupTime === t.value
                ? 'bg-indigo-600 text-white border-indigo-600'
                : 'bg-white text-slate-600 border-slate-200 hover:border-indigo-300'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Reminder Note / Label */}
      <div>
        <input
          type="text"
          value={followupLabel || ''}
          onChange={(e) => {
            const val = e.target.value;
            const patch = { followupLabel: val };
            if (!followupImportant && IMPORTANT_LABEL_RE.test(val)) {
              patch.followupImportant = true;
            }
            update(patch);
          }}
          maxLength={120}
          placeholder="Label (write 'Meeting' or 'Urgent' to auto-ring alarm)"
          className="w-full border border-slate-200 rounded-lg px-2.5 py-2 text-xs bg-white focus:outline-none focus:border-indigo-500 placeholder:text-slate-400"
        />
      </div>
    </div>
  );
}
