// layouts/FormLayout.tsx
'use client';
import { useEffect } from 'react';
import { ChevronDown } from 'lucide-react';
import { useReport } from '../contexts/ReportContext'
import { useNumberPad } from '../contexts/NumberPadContext';

// Field options:
//   type        'text' | 'checkbox' | 'radio' | 'select' | 'textarea'
//   full        spans the whole row
//   noKeyboard  a reading typed with the docked number pad
//   leadingZeros  keep zeros typed at the start (e.g. DMR "007")
//   maxLength   most characters the number pad types (default 7, a reading)
//   exclusive   name of a checkbox that is unticked when this one is ticked (Pass / Fail)
//   trueLabel / falseLabel   words for a radio's two choices (default Yes / No)
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- form fields are declared inline by each form
type Field = Record<string, any>;

const COLS: Record<number, string> = { 1: 'grid-cols-1', 2: 'grid-cols-2', 3: 'grid-cols-3' };
const SPAN: Record<number, string> = { 1: 'col-span-1', 2: 'col-span-2', 3: 'col-span-3' };
type Option = { value: string; label: string };

export default function Form({ fields, title, hasTitle = false, totalRows = 2 }: { fields: Field[]; title?: string; hasTitle?: boolean; totalRows?: number }) {
  const { targetName, setTarget, fieldValue } = useNumberPad();
  const { updateField, formData } = useReport();

  // number pad -> this form's reading (only fields declared here; other forms handle theirs)
  useEffect(() => {
    if (!targetName) return;
    if (!fields.some((f) => f.name === targetName && f.noKeyboard)) return;
    updateField(targetName, fieldValue);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fieldValue, targetName]);

  const onFocusField = (field: Field) => {
    if (!field.noKeyboard) return;
    const current = formData?.[field.name];
    setTarget(field.name, current === null || current === undefined ? '' : String(current), title ? `${title} · ${field.label}` : field.label, { leadingZeros: !!field.leadingZeros, maxLength: field.maxLength });
  };

  const setChecked = (field: Field, checked: boolean) => {
    updateField(field.name, checked);
    if (checked && field.exclusive) updateField(field.exclusive, false);
  };

  const inputBase =
    'peer w-full rounded-xl border border-slate-300 bg-white pt-6 pb-2 px-3 text-lg text-slate-900 focus:border-slate-800 focus:ring-2 focus:ring-slate-800';

  return (
    <div className="flex w-full flex-col gap-2 text-base">
      {hasTitle && title && <h3 className="text-left">{title}</h3>}

      <div className={`grid gap-x-3 gap-y-2 ${COLS[totalRows] || 'grid-cols-2'}`}>
        {fields.map((field) => {
          const span = field.full === true ? (SPAN[totalRows] || 'col-span-2') : 'col-span-1';

          if (field.type === 'checkbox') {
            return (
              <label key={field.name} className={`${span} flex min-h-11 items-center gap-3 rounded-lg px-1 active:bg-slate-200`}>
                <input
                  type="checkbox"
                  checked={!!formData?.[field.name]}
                  onChange={(e) => setChecked(field, e.target.checked)}
                  className="h-6 w-6 shrink-0 accent-slate-800"
                />
                <span className="text-base">{field.label}</span>
              </label>
            );
          }

          if (field.type === 'radio') {
            const value = formData?.[field.name];
            const isTrue = value === true || value === 1;
            const isFalse = value === false || value === 0;
            const choice = (on: boolean, text: string, val: boolean) => (
              <button
                type="button"
                aria-pressed={on}
                onClick={() => updateField(field.name, val)}
                className={`min-h-11 flex-1 px-4 text-base font-semibold ${on ? 'bg-slate-800 text-white' : 'bg-white text-slate-800'}`}
              >
                {text}
              </button>
            );
            return (
              <div key={field.name} className={`${span} mb-1 flex flex-col gap-1`} role="group" aria-label={field.label}>
                <span className="text-sm font-semibold text-slate-700">{field.label}</span>
                <div className="flex overflow-hidden rounded-xl border border-slate-300">
                  {choice(isTrue, field.trueLabel || 'Yes', true)}
                  {choice(isFalse, field.falseLabel || 'No', false)}
                </div>
              </div>
            );
          }

          const active = targetName === field.name;
          const sharedProps = {
            id: field.name,
            name: field.name,
            value: formData?.[field.name] ?? '',
            placeholder: ' ',
            readOnly: field.noKeyboard || false,
            inputMode: field.noKeyboard ? ('none' as const) : undefined,
            onFocus: () => onFocusField(field),
            onClick: () => onFocusField(field),
            onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => updateField(field.name, e.target.value),
          };

          const label = (
            <label htmlFor={field.name} className="pointer-events-none absolute left-3 top-1.5 text-sm text-slate-600">
              {field.label}
            </label>
          );

          if (field.type === 'textarea') {
            return (
              <div key={field.name} className={`${span} relative`}>
                <textarea {...sharedProps} className={`${inputBase} min-h-[160px]`} />
                {label}
              </div>
            );
          }

          if (field.type === 'select') {
            // Phones ignore top padding on <select> and centre the value, so a floating
            // label overlaps it. Label sits above the dropdown instead.
            return (
              <div key={field.name} className={`${span} flex flex-col gap-1`}>
                <label htmlFor={field.name} className="text-sm font-medium text-slate-600">
                  {field.label}
                </label>
                <div className="relative">
                  <select
                    id={field.name}
                    name={field.name}
                    value={formData?.[field.name] ?? ''}
                    onChange={(e) => updateField(field.name, e.target.value)}
                    className="min-h-12 w-full appearance-none rounded-xl border border-slate-300 bg-white py-2 pl-3 pr-10 text-lg text-slate-900 focus:border-slate-800 focus:ring-2 focus:ring-slate-800"
                  >
                    <option value="">Select</option>
                    {field.options?.map((opt: Option) => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-500" aria-hidden />
                </div>
              </div>
            );
          }

          return (
            <div key={field.name} className={`${span} relative`}>
              <input {...sharedProps} type={field.type || 'text'} className={`${inputBase} ${active ? 'ring-2 ring-slate-800 border-slate-800' : ''}`} />
              {label}
            </div>
          );
        })}
      </div>
    </div>
  );
}
