"use client";
import { useEffect } from "react";
import { useNumberPad } from "../contexts/NumberPadContext";
import { useReport } from "../contexts/ReportContext"

// A pressure reading (PSID) typed with the number pad, with a Tight / Leaked
// badge worked out from the breakpoint. Shows "—" until a reading is entered,
// and a reading of 0 shows as 0.
export default function InputWithLabel({
  labelName = "RPA1_psid",
  labelGreater = "Tight",
  labelLess = "Leaked",
  breakpoint = 1.0,
  dependents = [],
  heading = "",            // e.g. "Check #1" - shown on the number pad
}) {
  const { targetName, setTarget, fieldValue } = useNumberPad();
  const { formData, updateField } = useReport();

  const raw = formData?.[labelName];
  const hasValue = raw !== '' && raw !== null && raw !== undefined && !Number.isNaN(Number(raw));
  const active = targetName === labelName;

  const applyDependents = (incoming: string) => {
    const num = parseFloat(incoming);
    // stored as a number ("2." while typing is stored as 2; the pad shows "2.")
    updateField(labelName, incoming === "" || Number.isNaN(num) ? "" : num);
    const valid = incoming !== "" && !Number.isNaN(num);
    dependents.forEach((dep) => {
      updateField(dep.greaterThan, valid && num >= breakpoint);
      updateField(dep.lessThan, valid && num < breakpoint);
    });
  };

  // number pad -> this reading
  useEffect(() => {
    if (targetName !== labelName) return;
    applyDependents(fieldValue ?? "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fieldValue, targetName]);

  const select = () => {
    setTarget(labelName, hasValue ? String(raw) : "", heading ? `${heading} · PSID` : "PSID");
  };

  const tight = hasValue && Number(raw) >= breakpoint;
  const badge = !hasValue
    ? { text: "—", cls: "bg-slate-100 text-slate-600 border-slate-300" }
    : tight
      ? { text: labelGreater, cls: "bg-green-100 text-green-900 border-green-700" }
      : { text: labelLess, cls: "bg-red-100 text-red-900 border-red-700" };

  return (
    <div className="mb-2 flex flex-row">
      <div className="relative w-full">
        <input
          className={`peer w-full rounded-l-xl border bg-white px-3 pb-2 pt-6 text-lg tabular-nums text-slate-900 ${
            active ? 'border-slate-800 ring-2 ring-slate-800' : 'border-slate-300'
          }`}
          id={labelName}
          name={labelName}
          value={active ? (fieldValue ?? '') : hasValue ? String(raw) : ''}
          readOnly
          inputMode="none"
          placeholder=" "
          onFocus={select}
          onClick={select}
        />
        <label htmlFor={labelName} className="pointer-events-none absolute left-3 top-1.5 text-sm text-slate-600">
          PSID
        </label>
      </div>

      <div className={`flex w-20 items-center justify-center rounded-r-xl border text-sm font-semibold ${badge.cls}`} aria-live="polite">
        {badge.text}
      </div>
    </div>
  );
}
