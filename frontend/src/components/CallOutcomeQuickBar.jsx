import { CALL_OUTCOME_PRESETS, getOffsetDateStr } from '../utils/contactUtils';

const DATE_PRESETS = [
  { label: 'Tomorrow', days: 1 },
  { label: '+2 Days', days: 2 },
  { label: '+3 Days', days: 3 },
  { label: '+1 Week', days: 7 },
];

export default function CallOutcomeQuickBar({ onApplyPreset, onSelectDate, selectedDate = '' }) {
  return (
    <div className="flex flex-col gap-2 bg-slate-50 border border-slate-200 rounded-lg p-2.5">
      <div className="flex flex-wrap gap-1.5">
        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 w-full">
          1-Click Call Outcome
        </span>
        {CALL_OUTCOME_PRESETS.map((preset) => (
          <button
            key={preset.label}
            type="button"
            onClick={() => onApplyPreset(preset)}
            className="px-2 py-1 rounded-md text-[11px] font-semibold bg-white hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 border border-slate-200 hover:border-indigo-300 transition-colors"
          >
            {preset.label}
          </button>
        ))}
      </div>

      {onSelectDate && (
        <div className="flex flex-wrap items-center gap-1.5 pt-1.5 border-t border-slate-200/70">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mr-1">
            Follow-up:
          </span>
          {DATE_PRESETS.map((dp) => {
            const val = getOffsetDateStr(dp.days);
            const active = selectedDate === val;
            return (
              <button
                key={dp.label}
                type="button"
                onClick={() => onSelectDate(val)}
                className={`px-2 py-0.5 rounded text-[11px] font-semibold border transition-colors ${
                  active
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-white text-slate-600 border-slate-200 hover:border-indigo-300 hover:text-indigo-700'
                }`}
              >
                {dp.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
