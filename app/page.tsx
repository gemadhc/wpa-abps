'use client'

import { useEffect, useRef } from 'react'
import StopList from "./offline/page.tsx"
import StopComponent from "@/offlineComponents/stop.tsx"
import ReportComponent from "@/offlineComponents/report.tsx"
import { useView, View } from '@/contexts/ViewContext';
import { useSession } from '@/helpers/session';
import { SkeletonCards } from '@/components/ui';

// The day's work in one page: stop list -> stop -> test report.
// Screens are history entries (contexts/ViewContext.tsx), so the phone's back
// button goes back one screen; the report asks before dropping unsaved entries.
export default function Home() {
  const { view, setView, goBack, restoreView } = useView();
  const { loading } = useSession();
  const touchStartX = useRef<number | null>(null);

  // reopen on the screen the tester was on
  useEffect(() => {
    try {
      const saved = localStorage.getItem('viewState');
      if (saved) restoreView(JSON.parse(saved) as View);
    } catch {
      // nothing saved / unreadable: start on the list
    }
  }, [restoreView]);

  useEffect(() => {
    try { localStorage.setItem('viewState', JSON.stringify(view)); } catch { /* storage full / private mode */ }
  }, [view]);

  const navigateToStop = (id: string | number) => setView({ type: 'stop', stopID: id });

  const navigateToReport = (reportID: string | number, deviceID: string | number, stopID: string | number) =>
    setView({ type: 'report', reportID, deviceID, stopID });

  // swipe right on a stop: back to the list (reports use their Back button)
  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = view.type === 'stop' ? e.changedTouches[0].screenX : null;
  };
  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null) return;
    const distance = e.changedTouches[0].screenX - touchStartX.current;
    touchStartX.current = null;
    if (distance > 90) goBack();
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-100 px-4 pt-header">
        <SkeletonCards count={4} className="pt-4" />
      </div>
    );
  }

  return (
    <div onTouchStart={handleTouchStart} onTouchEnd={handleTouchEnd} className="h-full w-full">
      {view.type === 'stop' && (
        <StopComponent
          key={`stop-${view.stopID}`}
          stopID={view.stopID}
          navigateToReport={navigateToReport}
          navigateToList={goBack}
        />
      )}

      {view.type === 'report' && (
        <ReportComponent
          key={`report-${view.reportID}`}
          reportID={view.reportID}
          deviceID={view.deviceID}
          stopID={view.stopID}
          onSelectStop={navigateToStop}
        />
      )}

      {view.type === 'list' && <StopList onSelectStop={navigateToStop} />}
    </div>
  );
}
