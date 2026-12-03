'use client';
import { createContext, useContext, useState, useEffect } from "react";
import { businessDate } from "@/lib/dates";

// 👉 helper to format Date -> "yyyy-MM-dd" in Pacific time (toISOString() was
// UTC, so every evening the app showed tomorrow's stops)
const formatDate = (date: Date) => businessDate(date);

// 👉 helper to normalize input (string | Date)
const normalizeDate = (value: string | Date) => {
  if (value instanceof Date) return formatDate(value);
  return value; // assume already yyyy-MM-dd
};

// 👉 context shape
type DayProgress = { done: number; total: number };

type DateContextType = {
  date: string; // always "yyyy-MM-dd"
  setDate: (value: string | Date) => void;
  resetToToday: () => void;
  today: string;
  /** completed / total stops for the shown day (set by the stop list, shown in the header) */
  progress: DayProgress;
  setProgress: (p: DayProgress) => void;
  /** the stop list's day + search panel, opened from the date in the header */
  dayToolsOpen: boolean;
  setDayToolsOpen: (open: boolean | ((open: boolean) => boolean)) => void;
};

// 👉 create context
const DateContext = createContext<DateContextType | undefined>(undefined);

// 👉 provider
export const DateProvider = ({ children }: { children: React.ReactNode }) => {
  const [date, setDateState] = useState<string>(() => formatDate(new Date()));

  const setDate = (value: string | Date) => {
    setDateState(normalizeDate(value));
  };

  const resetToToday = () => {
    setDateState(formatDate(new Date()));
  };

  const [progress, setProgress] = useState<DayProgress>({ done: 0, total: 0 });
  const [dayToolsOpen, setDayToolsOpen] = useState(false);

  return (
    <DateContext.Provider value={{ date, setDate, resetToToday, today: formatDate(new Date()), progress, setProgress, dayToolsOpen, setDayToolsOpen }}>
      {children}
    </DateContext.Provider>
  );
};

// 👉 hook
export const useDate = () => {
  const context = useContext(DateContext);
  if (!context) {
    throw new Error("useDate must be used within a DateProvider");
  }
  return context;
};