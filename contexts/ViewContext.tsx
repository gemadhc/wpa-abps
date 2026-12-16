'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

// -------------------------------------------------------
// Which screen of the day is showing: the stop list, one stop, or one report.
//
// Every change is a real browser-history entry, so the phone's back button /
// back swipe goes back one screen (report -> stop -> list) instead of leaving
// the app.
//
// A screen with unsaved work (the report) registers a leave guard: going back
// while it says "not yet" keeps the screen and lets it ask first; it then calls
// setView(target, { force: true }) to leave.
// -------------------------------------------------------

export type View =
  | { type: 'list' }
  | { type: 'stop'; stopID: string | number }
  | { type: 'report'; reportID: string | number; deviceID: string | number; stopID?: string | number };

type SetViewOptions = { replace?: boolean; force?: boolean };
/** returns true when the screen may be left right away */
export type LeaveGuard = (target: View) => boolean;

type ViewContextType = {
  view: View;
  setView: (next: View, opts?: SetViewOptions) => void;
  /** one screen up: report -> its stop, stop -> list */
  goBack: () => void;
  setLeaveGuard: (guard: LeaveGuard | null) => void;
  /** rebuild history for a restored screen (app reopened on a stop or report) */
  restoreView: (saved: View) => void;
};

const ViewContext = createContext<ViewContextType | null>(null);

const sameView = (a: View, b: View) => JSON.stringify(a) === JSON.stringify(b);
const parentOf = (v: View): View =>
  v.type === 'report' && v.stopID != null ? { type: 'stop', stopID: v.stopID } : { type: 'list' };

export const ViewProvider = ({ children }) => {
  const [view, setViewStateRaw] = useState<View>({ type: 'list' });
  const viewRef = useRef<View>({ type: 'list' });
  // the ref is updated together with the state, so handlers always see the current screen
  const setViewState = (v: View) => { viewRef.current = v; setViewStateRaw(v); };
  const guardRef = useRef<LeaveGuard | null>(null);
  const depthRef = useRef(0);          // entries we pushed above the list
  const skipGuardOnPop = useRef(false); // a confirmed "leave" that goes through history.back()

  const push = (v: View) => { window.history.pushState({ appView: v }, ''); depthRef.current++; };
  const replace = (v: View) => window.history.replaceState({ appView: v }, '');

  // first entry: the list
  useEffect(() => {
    if (!window.history.state?.appView) replace({ type: 'list' });
  }, []);

  const setView = useCallback((next: View, opts: SetViewOptions = {}) => {
    const current = viewRef.current;
    if (sameView(current, next)) return;
    if (!opts.force && guardRef.current && !guardRef.current(next)) return; // the screen asks first

    // going "up" to the screen right below: use history so the stack stays short
    if (!opts.replace && depthRef.current > 0 && sameView(parentOf(current), next)) {
      skipGuardOnPop.current = true;
      window.history.back();
      return;
    }
    if (opts.replace) replace(next);
    else push(next);
    setViewState(next);
  }, []);

  const goBack = useCallback(() => {
    setView(parentOf(viewRef.current));
  }, [setView]);

  // phone back button / swipe
  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      if (window.location.pathname !== '/') return; // another page of the app handles it
      const target: View = e.state?.appView ?? { type: 'list' };
      const skip = skipGuardOnPop.current;
      skipGuardOnPop.current = false;
      if (!skip && guardRef.current && !guardRef.current(target)) {
        // stay: put the current screen back on top; the guard asks the user
        push(viewRef.current);
        return;
      }
      depthRef.current = Math.max(0, depthRef.current - 1);
      setViewState(target);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const setLeaveGuard = useCallback((guard: LeaveGuard | null) => { guardRef.current = guard; }, []);

  const restoreView = useCallback((saved: View) => {
    if (!saved || saved.type === 'list') return;
    replace({ type: 'list' });
    depthRef.current = 0;
    if (saved.type === 'report' && saved.stopID != null) push({ type: 'stop', stopID: saved.stopID });
    push(saved);
    setViewState(saved);
  }, []);

  return (
    <ViewContext.Provider value={{ view, setView, goBack, setLeaveGuard, restoreView }}>
      {children}
    </ViewContext.Provider>
  );
};

export const useView = () => {
  const ctx = useContext(ViewContext);
  if (!ctx) throw new Error('useView must be inside ViewProvider');
  return ctx;
};
