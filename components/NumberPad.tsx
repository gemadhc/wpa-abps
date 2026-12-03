'use client';

import { Delete } from 'lucide-react';
import { useNumberPad } from "../contexts/NumberPadContext";

const MAX_LENGTH = 7; // e.g. "1234.56"

// Docked at the bottom of the report while a reading is selected.
//   [ Check #1 PSID             2.5 ]
//   1  2  3  ⌫
//   4  5  6  Clear
//   7  8  9  Done
//   .  0 0   (wide)
export default function NumberPad() {
  const { targetName, targetLabel, leadingZeros, fieldValue, updateValue, clearTarget } = useNumberPad();
  if (!targetName) return null;

  const current = String(fieldValue ?? '');

  const press = (key: string) => {
    if (navigator.vibrate) navigator.vibrate(20);
    let next = current;
    if (key === 'back') next = current.slice(0, -1);
    else if (key === 'clear') next = '';
    else if (key === '.') {
      if (!current.includes('.')) next = (current || '0') + '.';
    } else {
      const dot = current.indexOf('.');
      if (dot >= 0 && current.length - dot > 2) return;       // two decimals max
      if (current.length >= MAX_LENGTH) return;
      next = current === '0' && !leadingZeros ? key : current + key; // readings drop a leading zero; DMR keeps it
    }
    updateValue(next);
  };

  const key = 'flex min-h-14 items-center justify-center rounded-xl text-2xl font-semibold transition active:scale-95';
  const digit = `${key} border border-slate-300 bg-white text-slate-900 active:bg-slate-200`;
  const action = `${key} bg-slate-200 text-slate-900 text-base active:bg-slate-300`;

  return (
    <div
      className="fixed bottom-0 left-0 right-0 z-40 border-t border-slate-300 bg-slate-100 px-2 pt-2 shadow-[0_-4px_12px_rgba(0,0,0,0.12)]"
      style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 0.5rem)' }}
      role="group"
      aria-label={`Number pad for ${targetLabel}`}
    >
      <div className="mx-auto max-w-md">
        <div className="mb-2 flex items-center justify-between rounded-xl bg-white px-4 py-2" aria-live="polite">
          <span className="text-sm font-semibold text-slate-600">{targetLabel}</span>
          <span className="min-w-16 text-right text-2xl font-bold tabular-nums text-slate-900">{current || '—'}</span>
        </div>
        <div className="grid grid-cols-4 gap-2">
          {['1', '2', '3'].map((d) => <button key={d} type="button" className={digit} onClick={() => press(d)}>{d}</button>)}
          <button type="button" className={action} onClick={() => press('back')} aria-label="Delete last digit"><Delete className="h-6 w-6" /></button>

          {['4', '5', '6'].map((d) => <button key={d} type="button" className={digit} onClick={() => press(d)}>{d}</button>)}
          <button type="button" className={action} onClick={() => press('clear')}>Clear</button>

          {['7', '8', '9'].map((d) => <button key={d} type="button" className={digit} onClick={() => press(d)}>{d}</button>)}
          <button type="button" className={`${key} row-span-2 bg-slate-800 text-base text-white active:bg-slate-900`} onClick={clearTarget}>Done</button>

          <button type="button" className={digit} onClick={() => press('.')} aria-label="Decimal point">.</button>
          <button type="button" className={`${digit} col-span-2`} onClick={() => press('0')}>0</button>
        </div>
      </div>
    </div>
  );
}
