import { useState, useEffect } from 'react';

export const LEAD_ORIGIN_OPTIONS = [
  'LinkedIn',
  'Google Maps',
  'Gemini Automation',
  'Upwork',
  'Freelancer Jobs',
  'Screenshot',
  'Instagram Ads',
  'Instagram Save',
];

const CUSTOM_SENTINEL = '__OTHER__';

/**
 * Reusable selector for "Lead Came From" with preset channels and a custom "Other" text input.
 */
export default function LeadOriginField({
  value = '',
  onChange,
  label = 'Lead Came From',
  labelClassName = 'block text-xs uppercase tracking-wider text-slate-500 mb-1.5',
  inputClassName = 'input-field',
}) {
  const isPreset = !value || LEAD_ORIGIN_OPTIONS.includes(value);
  const [customMode, setCustomMode] = useState(!isPreset);

  useEffect(() => {
    if (value && !LEAD_ORIGIN_OPTIONS.includes(value)) {
      setCustomMode(true);
    } else if (value && LEAD_ORIGIN_OPTIONS.includes(value)) {
      setCustomMode(false);
    }
  }, [value]);

  const selectValue = customMode ? CUSTOM_SENTINEL : (value || '');

  return (
    <div className="flex flex-col gap-2">
      <div>
        <label className={labelClassName}>{label}</label>
        <select
          className={inputClassName}
          value={selectValue}
          onChange={(e) => {
            const selected = e.target.value;
            if (selected === CUSTOM_SENTINEL) {
              setCustomMode(true);
              if (LEAD_ORIGIN_OPTIONS.includes(value)) {
                onChange('');
              }
            } else {
              setCustomMode(false);
              onChange(selected);
            }
          }}
        >
          <option value="">-- Select Lead Source --</option>
          {LEAD_ORIGIN_OPTIONS.map((opt) => (
            <option key={opt} value={opt}>
              {opt}
            </option>
          ))}
          <option value={CUSTOM_SENTINEL}>Other (Write Custom)...</option>
        </select>
      </div>

      {customMode && (
        <input
          type="text"
          className={inputClassName}
          placeholder="Type custom source (e.g. Referral, Cold Call, WhatsApp)..."
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </div>
  );
}
