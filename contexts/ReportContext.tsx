'use client';
import { createContext, useContext, useState, useEffect, useRef, useCallback } from "react";
import { getReportDraft, saveReportDraft, clearReportDraft } from "@/lib/reportDrafts";
import { ReportLoading } from "@/components/ui";

// -------------------------------------------------------
// The test report being edited (report + device fields merged).
//
// Entries are written to the phone as a draft while the tester types (and
// right away when the app goes to the background), so a reload doesn't lose
// them. Opening the report again restores the draft; Save clears it.
// -------------------------------------------------------

export type ReportContextType = {
  formData: Record<string, any>;
  updateField: (name: string, value: any) => void;
  loadReport: (report: any, device: any) => void;
  reportID: string | number | null;
  restoredAt: number | null;         // when the restored draft was written
  discardDraft: () => Promise<void>; // back to the last saved report
  clearDraft: () => Promise<void>;   // after a successful Save
  /** entries not saved to the report yet (typed now, or a restored draft) */
  hasUnsaved: boolean;
};

export const ReportContext = createContext<ReportContextType | null>(null);

export function useReport() {
  const ctx = useContext(ReportContext);
  if (!ctx) throw new Error("useReport must be inside ReportProvider");
  return ctx;
}

const DRAFT_DELAY_MS = 600;

// same merge as before: device fields over report fields, plus both ids
const merge = (report: any, device: any) => ({
  ...report,
  ...device,
  reportID: report?.reportID ?? report?.id,
  assemblyID: device?.id ?? device?.assemblyID,
});

export function ReportProvider({ initialReport, initialDevice, children }: { initialReport: any; initialDevice: any; children: React.ReactNode }) {
  const reportID = initialReport?.reportID ?? initialReport?.id ?? null;

  const [formData, setFormData] = useState<Record<string, any>>({});
  const [ready, setReady] = useState(false); // false while checking for a draft
  const [restoredAt, setRestoredAt] = useState<number | null>(null);

  const dirty = useRef(false); // typed since the last draft write
  const latest = useRef(formData);
  latest.current = formData;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const writing = useRef<Promise<void> | null>(null); // a draft write in progress

  // load: a saved draft wins over the stored report
  useEffect(() => {
    let cancelled = false;
    (async () => {
      let draft = null;
      try {
        draft = await getReportDraft(reportID);
      } catch (err) {
        console.warn("Couldn't read the report draft:", err);
      }
      if (cancelled) return;
      setFormData(draft ? { ...merge(initialReport, initialDevice), ...draft.data } : merge(initialReport, initialDevice));
      setRestoredAt(draft ? draft.savedAt : null);
      setReady(true);
    })();
    return () => { cancelled = true; };
    // mounted once per opened report
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const writeDraft = useCallback(async () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    if (!dirty.current) return;
    dirty.current = false;
    try {
      writing.current = saveReportDraft(reportID, latest.current);
      await writing.current;
    } catch (err) {
      dirty.current = true; // try again on the next change
      console.warn("Couldn't save the report draft:", err);
    }
  }, [reportID]);

  // write the draft shortly after typing stops
  useEffect(() => {
    if (!ready || !dirty.current) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(writeDraft, DRAFT_DELAY_MS);
  }, [formData, ready, writeDraft]);

  // app sent to the background / closed / report screen left: write now
  useEffect(() => {
    const onHidden = () => { if (document.visibilityState === 'hidden') writeDraft(); };
    document.addEventListener('visibilitychange', onHidden);
    window.addEventListener('pagehide', writeDraft);
    return () => {
      document.removeEventListener('visibilitychange', onHidden);
      window.removeEventListener('pagehide', writeDraft);
      writeDraft();
    };
  }, [writeDraft]);

  const loadReport = (report: any, device: any) => {
    setFormData(merge(report, device));
  };

  const [edited, setEdited] = useState(false); // changed since opened / last saved

  const updateField = (name: string, value: any) => {
    if (!name) return;
    // focusing a field re-sends its value: not an edit
    if (latest.current?.[name] === value) return;
    dirty.current = true;
    setEdited(true);
    setFormData(prev => ({
      ...prev,
      [name]: value
    }));
  };

  const clearDraft = useCallback(async () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    dirty.current = false;
    setEdited(false);
    setRestoredAt(null);
    // a write still in progress must not bring the draft back after Save
    await writing.current?.catch(() => {});
    await clearReportDraft(reportID);
  }, [reportID]);

  const discardDraft = useCallback(async () => {
    await clearDraft();
    setFormData(merge(initialReport, initialDevice));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clearDraft]);

  return (
    <ReportContext.Provider value={{ formData, updateField, loadReport, reportID, restoredAt, discardDraft, clearDraft, hasUnsaved: edited || restoredAt != null }}>
      {/* same placeholder as while the report loads: no blank flash before the form */}
      {ready ? children : <ReportLoading />}
    </ReportContext.Provider>
  );
}
