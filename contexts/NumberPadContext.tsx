'use client';
import { createContext, useContext, useState } from "react";

// The on-screen number pad and the reading it is typing into.
// A field calls setTarget(name, currentValue, label) when tapped; the pad docks
// at the bottom of the report and writes back through fieldValue.

export type NumberPadContextType = {
  targetName: string | null;
  targetLabel: string;
  fieldValue: string;
  setTarget: (name: string, value?: string, label?: string) => void;
  updateValue: (value: string) => void;
  clearTarget: () => void;
};

export const NumberPadContext = createContext<NumberPadContextType>({
  targetName: null,
  targetLabel: "",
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
  const [fieldValue, setFieldValue] = useState("");

  const setTarget = (name: string, value = "", label = "") => {
    setTargetName(name);
    setTargetLabel(label || name);
    // keep the reading that's there - the pad edits it, it doesn't wipe it
    setFieldValue(value === null || value === undefined ? "" : String(value));
  };

  const clearTarget = () => {
    setTargetName(null);
    setTargetLabel("");
    setFieldValue("");
  };

  return (
    <NumberPadContext.Provider value={{ targetName, targetLabel, fieldValue, setTarget, updateValue: setFieldValue, clearTarget }}>
      {children}
    </NumberPadContext.Provider>
  );
}
