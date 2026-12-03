'use client';

import { useState, useEffect, useMemo } from 'react';
import { PlusCircle, ChevronRight, CheckCircle2, XCircle, Ban } from 'lucide-react';

import { addAssembly } from "../lib/assemblies_db";
import { syncServices, syncAssemblies, syncReports } from "../lib/sync";
import { serviceNotReady, markAll } from "../lib/services_db";
import { reportError } from "../lib/api";
import { toast } from "../lib/toast";
import { titleCase } from "../lib/format";
import { Button, ConfirmDialog } from "./ui";

const REASONS = ['Unable to locate', 'Ran out of time', 'Removed'];
const phrase = (label) => `${label}.`;

const isReady = (a) => !(a.ready === false || a.ready === 0);

const result = (a) => {
  if (a.initialTest_pass) return { text: 'Passed', cls: 'bg-green-100 text-green-800', Icon: CheckCircle2 };
  if (a.initialTest_fail) return { text: 'Failed', cls: 'bg-red-100 text-red-800', Icon: XCircle };
  return null;
};

// Upload the change in the background; the list already shows it.
const syncAll = () => Promise.all([syncServices(), syncReports(), syncAssemblies()]).catch(() => {});

export default function Assemblies({ list = [], reloadServices, stopID, addressID, navigateToReport }) {
  const [localList, setLocalList] = useState([]);
  const [selected, setSelected] = useState(null);   // assembly being marked not ready
  const [reason, setReason] = useState('');
  const [applyToAll, setApplyToAll] = useState(false);
  const [saving, setSaving] = useState(false);
  const [adding, setAdding] = useState(false);
  const [isOnline, setIsOnline] = useState(true);

  useEffect(() => { setLocalList(list); }, [list]);

  useEffect(() => {
    const update = () => setIsOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    update();
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);

  // open first: not tested yet, then tested / not ready
  const sortedList = useMemo(() => {
    const rank = (a) => (a.pending ? 1 : result(a) || !isReady(a) ? 2 : 0);
    return [...localList].sort((a, b) => rank(a) - rank(b));
  }, [localList]);

  const openReport = (assembly) => navigateToReport(assembly.testReportID, assembly.assemblyID, stopID);

  // ---- ready / not ready ----
  const markReady = async (assembly) => {
    setLocalList((prev) => prev.map((it) => it.serviceID === assembly.serviceID ? { ...it, ready: true, reason: '' } : it));
    try {
      await serviceNotReady(stopID, assembly.serviceID, '', true);
      toast('Marked ready');
      syncAll().then(() => reloadServices());
    } catch (err) {
      reportError(err, "Couldn't save that change. Try again.");
      reloadServices();
    }
  };

  const openNotReady = (assembly) => {
    setSelected(assembly);
    setReason('');
    setApplyToAll(false);
  };

  const toggleReason = (label) => {
    setReason((text) => {
      const p = phrase(label);
      if (text.includes(p)) return text.replace(p, '').replace(/\s{2,}/g, ' ').trim();
      return `${text.trim()} ${p}`.trim();
    });
  };

  const submitNotReady = async () => {
    const text = reason.trim();
    if (!text || !selected) return;
    setSaving(true);
    try {
      if (applyToAll) {
        setLocalList((prev) => prev.map((it) => ({ ...it, ready: false, reason: text })));
        await markAll(stopID, false, text);
      } else {
        setLocalList((prev) => prev.map((it) => it.serviceID === selected.serviceID ? { ...it, ready: false, reason: text } : it));
        await serviceNotReady(stopID, selected.serviceID, text, false);
      }
      setSelected(null);
      toast(applyToAll ? 'All assemblies marked not ready' : 'Marked not ready');
      syncAll().then(() => reloadServices());
    } catch (err) {
      reportError(err, "Couldn't save that change. Try again.");
    } finally {
      setSaving(false);
    }
  };

  // ---- add ----
  const handleAddAssembly = async () => {
    setAdding(true);
    try {
      await addAssembly(addressID, stopID);
      toast(isOnline ? 'Assembly added' : 'Assembly added — it uploads when you have signal');
      await reloadServices();
      syncAll().then(() => reloadServices());
    } catch (err) {
      reportError(err, "Couldn't add the assembly. Try again.");
    } finally {
      setAdding(false);
    }
  };

  return (
    <div className="w-full space-y-3">
      {sortedList.length === 0 && (
        <p className="rounded-2xl bg-white p-6 text-center text-sm text-slate-700">No assemblies at this stop yet.</p>
      )}

      {sortedList.map((assembly, ind) => {
        if (assembly.pending) {
          // Added on this phone; it gets a report once it's created on the server
          return (
            <div key={`pending-${assembly.assemblyID}`} className="rounded-2xl border-2 border-dashed border-amber-400 bg-amber-50 p-4">
              <p className="font-semibold text-slate-900">New assembly</p>
              <p className="text-sm text-amber-900">Waiting to upload — the test report opens once it&apos;s created.</p>
            </div>
          );
        }

        const ready = isReady(assembly);
        const res = result(assembly);
        const title = `SN# ${assembly?.serial_number || `Assembly ${ind + 1}`}`;

        return (
          <div
            key={assembly.serviceID ?? ind}
            className={`overflow-hidden rounded-2xl border bg-white ${
              res ? 'border-green-300' : !ready ? 'border-amber-300' : 'border-slate-200'
            }`}
          >
            {/* main area: opens the test report */}
            <button
              type="button"
              onClick={() => openReport(assembly)}
              className="flex w-full items-start gap-3 p-4 text-left active:bg-slate-50"
              aria-label={`Open test report for ${title}`}
            >
              <div className="min-w-0 flex-1">
                <p className="text-base font-semibold text-slate-900">{title}</p>
                {assembly?.location && <p className="text-sm text-slate-600">{titleCase(assembly.location)}</p>}
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {assembly.serviceType && (
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-sm text-slate-700">{titleCase(assembly.serviceType)}</span>
                  )}
                  {res ? (
                    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-sm font-semibold ${res.cls}`}>
                      <res.Icon className="h-4 w-4" aria-hidden /> {res.text}
                    </span>
                  ) : ready ? (
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-sm font-semibold text-slate-700">Not tested yet</span>
                  ) : null}
                </div>
              </div>
              <ChevronRight className="mt-1 h-5 w-5 shrink-0 text-slate-400" aria-hidden />
            </button>

            {/* status row */}
            {ready ? (
              <div className="flex justify-end border-t border-slate-100 px-3 py-2">
                <Button variant="secondary" onClick={() => openNotReady(assembly)}>
                  <Ban className="h-4 w-4" aria-hidden /> Mark not ready
                </Button>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2 border-t border-amber-200 bg-amber-50 px-3 py-2">
                <p className="min-w-0 text-sm text-amber-900">
                  <span className="font-semibold">Not ready:</span> {assembly.reason || 'no reason given'}
                </p>
                <Button variant="secondary" className="shrink-0" onClick={() => markReady(assembly)}>
                  Mark ready
                </Button>
              </div>
            )}
          </div>
        );
      })}

      {/* ADD ASSEMBLY (works offline too: it's queued and created when the phone reconnects) */}
      <Button variant="secondary" size="lg" block loading={adding} onClick={handleAddAssembly}>
        <PlusCircle className="h-5 w-5" aria-hidden />
        Add assembly{!isOnline && ' (uploads when online)'}
      </Button>

      {/* NOT READY */}
      <ConfirmDialog
        open={!!selected}
        title="Mark as not ready"
        tone="warning"
        confirmLabel="Mark not ready"
        confirmDisabled={!reason.trim()}
        busy={saving}
        onConfirm={submitNotReady}
        onCancel={() => setSelected(null)}
      >
        <p className="mb-2 text-sm text-slate-700">Pick a reason or type one:</p>
        <div className="mb-3 flex flex-wrap gap-2">
          {REASONS.map((label) => {
            const on = reason.includes(phrase(label));
            return (
              <button
                key={label}
                type="button"
                aria-pressed={on}
                onClick={() => toggleReason(label)}
                className={`min-h-11 rounded-full px-4 text-sm font-semibold ${
                  on ? 'bg-amber-500 text-black' : 'border border-slate-300 bg-white text-slate-800'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
        <label className="block">
          <span className="sr-only">Reason</span>
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
            placeholder="Reason"
            className="w-full rounded-xl border border-slate-300 p-3 text-base"
          />
        </label>
        <label className="mt-2 flex min-h-11 items-center gap-3 text-base">
          <input
            type="checkbox"
            checked={applyToAll}
            onChange={(e) => setApplyToAll(e.target.checked)}
            className="h-6 w-6 accent-slate-800"
          />
          Apply to every assembly at this stop
        </label>
      </ConfirmDialog>
    </div>
  );
}
