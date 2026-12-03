'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, Save, CheckCircle2, AlertCircle } from 'lucide-react';
import { useReport } from "../contexts/ReportContext";
import { NumberPadProvider, useNumberPad } from '../contexts/NumberPadContext';
import { useView, View } from '../contexts/ViewContext';
import Assembly from './Assembly';
import Initial from './Initial';
import Final from './Final';
import NumberPad from './NumberPad';
import { Button, ConfirmDialog } from './ui';
import { getStops } from "../lib/stop_db"

import { updateReport } from "../lib/reports_db"
import { updateAssembly } from "../lib/assemblies_db"
import { updateServiceAssembly } from "../lib/services_db"
import { runSync } from "../lib/sync"
import { toast } from "../lib/toast"
import { titleCase } from "../lib/format"
import { reportIssues, tabHasIssues, ReportTab } from "../lib/reportValidation"

const TABS: ReportTab[] = ['Device', 'Initial', 'Repairs'];

function ResultsBody({ stopID }: { stopID?: string | number }) {
  const [activeTab, setActiveTab] = useState<ReportTab>('Device');
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [missingOpen, setMissingOpen] = useState(false)   // "save anyway?"
  const [leaveTarget, setLeaveTarget] = useState<View | null>(null) // "unsaved changes"
  const { formData, restoredAt, discardDraft, clearDraft, hasUnsaved } = useReport()
  const { targetName, clearTarget } = useNumberPad()
  const { setView, goBack, setLeaveGuard } = useView()

  const issues = useMemo(() => reportIssues(formData), [formData]);

  // the stop this report belongs to (saved on the phone), for the address in the header
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- stop rows are untyped
  const [stop, setStop] = useState<any>(null);
  useEffect(() => {
    if (stopID == null) return;
    let cancelled = false;
    getStops()
      .then((stops) => { if (!cancelled) setStop(stops.find((s) => String(s.stopID) === String(stopID)) || null); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [stopID]);
  const backTo: View = stopID != null ? { type: 'stop', stopID } : { type: 'list' };

  // ask before leaving with unsaved entries (Back button, phone back button, swipe)
  const unsavedRef = useRef(hasUnsaved);
  unsavedRef.current = hasUnsaved;
  useEffect(() => {
    setLeaveGuard((target) => {
      if (!unsavedRef.current) return true;
      setLeaveTarget(target);
      return false;
    });
    return () => setLeaveGuard(null);
  }, [setLeaveGuard]);

  // the pad belongs to the tab it was opened on
  useEffect(() => { clearTarget(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [activeTab]);

  // Save on the phone and go back. Uploading happens in the background (the
  // sync queue), so a weak signal no longer keeps the tester on this screen.
  const save = async (then: View = backTo) => {
    if (saving) return
    setSaving(true)
    setSaveError('')
    clearTarget()
    // a copy: the form's state is never changed in place
    const data = { ...formData, serviceType: formData.state, stopID }
    try {
      await updateAssembly(data)
      await updateServiceAssembly(data)
      await updateReport(data)
    } catch (err) {
      console.error("Report save failed:", err)
      const message = err instanceof Error && err.message ? `: ${err.message}` : ''
      setSaveError(`Couldn't save this report on the phone${message}. Your entries are kept — try again.`)
      setSaving(false)
      return
    }
    try {
      await clearDraft()
    } catch {
      // the report is saved; a leftover draft is only re-offered next time
    }
    runSync() // upload in the background
    setSaving(false)
    toast(navigator.onLine ? 'Report saved' : 'Report saved on this phone — it uploads when you have signal')
    setView(then, { force: true })
  }

  const onSave = () => {
    if (issues.length) setMissingOpen(true)
    else save()
  }

  const discardAndLeave = async () => {
    const target = leaveTarget || backTo
    setLeaveTarget(null)
    try { await discardDraft() } catch { /* nothing saved to discard */ }
    setView(target, { force: true })
  }

  const title = formData?.serial_number ? `SN# ${formData.serial_number}` : 'Test report (no serial number yet)'
  const deviceLine = [formData?.type, formData?.size ? `${formData.size}"` : '', titleCase(formData?.location)].filter(Boolean).join(' · ')
  const stopAddress = stop
    ? [titleCase(stop.street), [titleCase(stop.city), stop.state, stop.zipcode].filter(Boolean).join(' ')].filter(Boolean).join(', ')
    : ''

  return (
    <div className="flex min-h-[100dvh] w-full flex-col bg-slate-100 text-slate-900">
      {/* HEADER + TABS */}
      <div className="sticky top-0 z-30 bg-slate-800 pt-safe text-white shadow">
        <div className="flex items-center justify-between gap-2 px-2 pt-1">
          <button type="button" onClick={goBack} className="flex min-h-12 shrink-0 items-center gap-1 rounded-xl px-2 font-semibold active:bg-white/10">
            <ChevronLeft className="h-6 w-6" aria-hidden /> Back
          </button>
          <Button variant="success" loading={saving} onClick={onSave} className="shrink-0">
            {!saving && <Save className="h-5 w-5" aria-hidden />} Save
          </Button>
        </div>

        {/* which assembly, at which address - shown in full so the tester can be sure */}
        <div className="px-4 pb-3 pt-1">
          <h1 className="text-lg font-bold leading-tight">{title}</h1>
          {deviceLine && <p className="text-sm text-slate-200">{deviceLine}</p>}
          {stop && (
            <p className="mt-1 text-sm text-slate-300">
              {stop.location_name && <span className="font-semibold text-slate-100">{stop.location_name}</span>}
              {stop.location_name && stopAddress ? ' — ' : ''}
              {stopAddress}
            </p>
          )}
        </div>

        <div role="tablist" aria-label="Report sections" className="flex bg-slate-700">
          {TABS.map((tab) => {
            const missing = tabHasIssues(issues, tab);
            return (
              <button
                key={tab}
                role="tab"
                aria-selected={activeTab === tab}
                onClick={() => setActiveTab(tab)}
                className={`flex min-h-12 flex-1 items-center justify-center gap-1.5 border-b-4 text-sm font-semibold ${
                  activeTab === tab ? 'border-white bg-slate-100 text-slate-900' : 'border-transparent text-slate-100'
                }`}
              >
                {tab}
                {missing ? (
                  <AlertCircle className={`h-4 w-4 ${activeTab === tab ? 'text-amber-600' : 'text-amber-400'}`} aria-label="needs entries" />
                ) : (
                  <CheckCircle2 className={`h-4 w-4 ${activeTab === tab ? 'text-green-700' : 'text-green-400'}`} aria-label="complete" />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {saveError && (
        <div role="alert" className="bg-red-50 px-4 py-3 text-sm text-red-800">{saveError}</div>
      )}
      {restoredAt && (
        <div className="flex flex-wrap items-center justify-between gap-2 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <span>
            Unsaved entries restored (from {new Date(restoredAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}). Tap Save to keep them.
          </span>
          <Button variant="secondary" onClick={() => discardDraft().catch(() => {})}>Discard them</Button>
        </div>
      )}

      {/* TAB CONTENT (room at the bottom for the docked number pad) */}
      <div
        role="tabpanel"
        className="flex-1 px-4 pt-4"
        style={{ paddingBottom: targetName ? '22rem' : 'calc(env(safe-area-inset-bottom, 0px) + 2rem)' }}
        onClick={(e) => {
          // tapping outside a reading closes the pad
          const el = e.target as HTMLElement;
          if (targetName && !el.closest('input[readonly]')) clearTarget();
        }}
      >
        {activeTab === 'Device' && <Assembly />}
        {activeTab === 'Initial' && <Initial />}
        {activeTab === 'Repairs' && <Final />}
      </div>

      <NumberPad />

      {/* SAVE WITH MISSING ENTRIES */}
      <ConfirmDialog
        open={missingOpen}
        title="Some entries are missing"
        tone="warning"
        confirmLabel="Save anyway"
        cancelLabel="Keep editing"
        busy={saving}
        onConfirm={() => { setMissingOpen(false); save(); }}
        onCancel={() => {
          setMissingOpen(false);
          if (issues[0]) setActiveTab(issues[0].tab);
        }}
      >
        <ul className="space-y-1">
          {issues.map((i) => (
            <li key={`${i.tab}-${i.message}`}>
              <span className="font-semibold">{i.tab}:</span> {i.message}
            </li>
          ))}
        </ul>
      </ConfirmDialog>

      {/* LEAVE WITH UNSAVED ENTRIES */}
      <ConfirmDialog
        open={!!leaveTarget}
        title="Save your entries?"
        tone="success"
        confirmLabel="Save report"
        cancelLabel="Keep editing"
        busy={saving}
        onConfirm={() => { const t = leaveTarget!; setLeaveTarget(null); save(t); }}
        onCancel={() => setLeaveTarget(null)}
        extraAction={{ label: 'Discard changes', onClick: discardAndLeave, variant: 'secondary' }}
      >
        You changed this report since it was last saved.
      </ConfirmDialog>
    </div>
  );
}

export default function Results({ stopID }: { stopID?: string | number; closeMe?: () => void; onSelectStop?: (id: string | number) => void }) {
  return (
    <NumberPadProvider>
      <ResultsBody stopID={stopID} />
    </NumberPadProvider>
  );
}
