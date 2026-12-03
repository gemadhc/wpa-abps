'use client';
import { createContext, useContext, useState } from "react";

// The on-screen number pad and the reading it is typing into.
// A field calls setTarget(name, currentValue, label) when tapped; the pad docks
// at the bottom of the report and writes back through fieldValue.

export type NumberPadContextType = {
  targetName: string | null;
  targetLabel: string;
  /** keep leading zeros (e.g. DMR "007"); readings normally drop them */
  leadingZeros: boolean;
  fieldValue: string;
  setTarget: (name: string, value?: string, label?: string, opts?: { leadingZeros?: boolean }) => void;
  updateValue: (value: string) => void;
  clearTarget: () => void;
};

export const NumberPadContext = createContext<NumberPadContextType>({
  targetName: null,
  targetLabel: "",
  leadingZeros: false,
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
  const [fieldValue, setFieldValue] = useState("");

  const setTarget = (name: string, value = "", label = "", opts: { leadingZeros?: boolean } = {}) => {
    setTargetName(name);
    setTargetLabel(label || name);
    setLeadingZeros(!!opts.leadingZeros);
    // keep the reading that's there - the pad edits it, it doesn't wipe it
    setFieldValue(value === null || value === undefined ? "" : String(value));
  };

  const clearTarget = () => {
    setTargetName(null);
    setTargetLabel("");
    setLeadingZeros(false);
    setFieldValue("");
  };

  return (
    <NumberPadContext.Provider value={{ targetName, targetLabel, leadingZeros, fieldValue, setTarget, updateValue: setFieldValue, clearTarget }}>
      {children}
    </NumberPadContext.Provider>
  );
}
