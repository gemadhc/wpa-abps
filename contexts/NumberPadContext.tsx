'use client';
import { createContext, useContext, useState } from "react";

export const DEFAULT_MAX_LENGTH = 7; // a reading, e.g. "1234.56"

// The on-screen number pad and the reading it is typing into.
// A field calls setTarget(name, currentValue, label) when tapped; the pad docks
// at the bottom of the report and writes back through fieldValue.

export type NumberPadContextType = {
  targetName: string | null;
  targetLabel: string;
  /** keep leading zeros (e.g. DMR "007"); readings normally drop them */
  leadingZeros: boolean;
  /** most characters the pad will type into this field */
  maxLength: number;
  fieldValue: string;
  setTarget: (name: string, value?: string, label?: string, opts?: { leadingZeros?: boolean; maxLength?: number }) => void;
  updateValue: (value: string) => void;
  clearTarget: () => void;
};

export const NumberPadContext = createContext<NumberPadContextType>({
  targetName: null,
  targetLabel: "",
  leadingZeros: false,
  maxLength: DEFAULT_MAX_LENGTH,
  fieldValue: "",
  setTarget: () => {},
  updateValue: () => {},
  clearTarget: () => {},
});

export function useNumberPad() {
  return useContext(NumberPadContext);
}

export function NumberPadProvider({ children }: { children: React.ReactNode }) {
  const [targetName, setTargetName] = useState<string | null>(null);
  const [targetLabel, setTargetLabel] = useState("");
  const [leadingZeros, setLeadingZeros] = useState(false);
  const [maxLength, setMaxLength] = useState(DEFAULT_MAX_LENGTH);
  const [fieldValue, setFieldValue] = useState("");

  const setTarget = (name: string, value = "", label = "", opts: { leadingZeros?: boolean; maxLength?: number } = {}) => {
    setTargetName(name);
    setTargetLabel(label || name);
    setLeadingZeros(!!opts.leadingZeros);
    setMaxLength(opts.maxLength || DEFAULT_MAX_LENGTH);
    // keep the reading that's there - the pad edits it, it doesn't wipe it
    setFieldValue(value === null || value === undefined ? "" : String(value));
  };

  const clearTarget = () => {
    setTargetName(null);
    setTargetLabel("");
    setLeadingZeros(false);
    setMaxLength(DEFAULT_MAX_LENGTH);
    setFieldValue("");
  };

  return (
    <NumberPadContext.Provider value={{ targetName, targetLabel, leadingZeros, maxLength, fieldValue, setTarget, updateValue: setFieldValue, clearTarget }}>
      {children}
    </NumberPadContext.Provider>
  );
}
