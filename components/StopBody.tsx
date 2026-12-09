'use client';

import { useState, useEffect, useRef } from 'react';
import { CheckCircle2, ChevronLeft, AlertTriangle } from 'lucide-react';

import Details from './Details';
import Assemblies from './Assemblies';
import Invoice from './Invoice';
import { SyncChip } from './SyncManager';
import { Button, ConfirmDialog, SkeletonCards, UpdatingHint } from './ui';

import { requestServices } from "../actions/stop";
import { requestBilling, requestInvoice, requestItems } from "../actions/invoice";
import { requestReport } from "../actions/report";
import { requestAssembly } from "../actions/assembly";

import { syncStops } from "../lib/sync";
import { updateStop } from "../lib/stop_db";
import { reportError } from "../lib/api";
import { hasUploadsPending } from "../lib/outbox";
import { toast } from "../lib/toast";
import { titleCase } from "../lib/format";

import { getBilling, createItem } from "../lib/billing_db";
import { createItem as createInvoice, getInvoice } from "../lib/invoice_db";
import { createItem as createService, getServices } from "../lib/services_db";
import { createItem as createAssemblyItem, getAssembly, getPendingAssemblies } from "../lib/assemblies_db";
import { getLineItems, addLineItems } from "../lib/lineitem_db";
import { createItem as createReport, getReport } from "../lib/reports_db";

/** An assembly counts as handled when it has a test result or was marked not ready. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- service rows are untyped
export const isAssemblyHandled = (s: any) =>
  !s.pending && (
    s.ready === false || s.ready === 0 ||
    !!s.initialTest_pass || !!s.initialTest_fail ||
    String(s.state || '').toUpperCase() === 'COMPLETED'
  );

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const assemblyName = (s: any, i: number) =>
  s.pending ? 'New assembly (not uploaded yet)' : `SN# ${s.serial_number || `Assembly ${i + 1}`}${s.location ? ` · ${titleCase(s.location)}` : ''}`;

export default function StopBody({ item, stopID, navigateToReport, onBack }) {
  const [activeTab, setActiveTab] = useState('Assemblies');
  const [completed, setCompleted] = useState(item?.status?.toUpperCase() === "COMPLETED");
  const [openConfirmDialog, setOpenConfirmDialog] = useState(false);
  const [confirmed, setConfirmed] = useState(false);

  const [myBilling, setMyBilling] = useState(null);
  const [myInvoice, setMyInvoice] = useState(null);
  const [myLines, setMyLines] = useState([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [services, setServices] = useState<any[]>([]);

  const [refreshing, setRefreshing] = useState(true); // saved data shown, server answer pending
  const [loadingItems, setLoadingItems] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [celebrate, setCelebrate] = useState(false);

  // ---------------- LOADERS ----------------
  // While this stop's changes (report, invoice, line items...) are still
  // uploading, the server has the old values: keep what this phone has and
  // refresh once the upload finishes (see SYNC below). Asking earlier made a
  // saved report / invoice change show as not done until it was saved again.
  const uploadsPending = () =>
    hasUploadsPending(item.stopID, [`invoices:${item.invoiceID}`, `lineItems:${item.invoiceID}`]).catch(() => false);

  const loadBilling = async () => {
    const cached = await getBilling(item.invoiceID);
    setMyBilling(cached);
    if (cached) return cached;
    if (!navigator.onLine) return;
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- billing rows are untyped
      const bill: any = await requestBilling(item.invoiceID)
      bill.invoiceID = item.invoiceID
      setMyBilling(bill);
      createItem(bill);
      return bill;
    } catch (err) {
      console.warn("Billing details unavailable:", err);
    }
  };

  const loadInvoice = async () => {
    const cached = await getInvoice(item.invoiceID);
    setMyInvoice(cached);

    // refresh from the server unless a local change is still waiting to upload
    if (!navigator.onLine || cached?.synced === false || (await uploadsPending())) return cached;

    try {
      const data = await requestInvoice(item.invoiceID);
      const stored = await createInvoice(data); // keeps the local copy if it has unsynced changes
      setMyInvoice(stored ?? data);
      return stored ?? data;
    } catch (err) {
      console.warn("Using saved invoice:", err);
      return cached;
    }
  };

  // Show what this phone has right away, then refresh from the server.
  // A list with changes not uploaded yet (ready / not ready) is kept as is.
  // Assemblies added on this phone but not created yet are listed too.
  const loadServices = async () => {
    const withPending = async (list) => [...(list || []), ...(await getPendingAssemblies(item.stopID))];

    const cached = await getServices(item.stopID);
    setServices(await withPending(cached?.list));
    if (!navigator.onLine || (await uploadsPending())) return cached?.list;
    try {
      const data = await requestServices(item.stopID);
      const stored = await createService(data, item.stopID);
      setServices(await withPending(stored?.list ?? data));
      return stored?.list ?? data;
    } catch (err) {
      console.warn("Using saved services:", err);
      return cached?.list;
    }
  };

  const loadItems = async () => {
    setLoadingItems(true);
    try {
      const cached = await getLineItems(item.invoiceID);
      setMyLines(cached?.list || []);
      if (!navigator.onLine || (await uploadsPending())) return cached?.list;
      const data = await requestItems(item.invoiceID);
      const stored = await addLineItems(data, item.invoiceID); // keeps unsynced local changes
      setMyLines(stored?.list ?? data);
      return stored?.list ?? data;
    } catch (err) {
      console.warn("Using saved line items:", err);
    } finally {
      setLoadingItems(false);
    }
  };

  const loadReport = async (reportID) => {
    const cached = await getReport(reportID);
    if (cached) return cached;
    if (!navigator.onLine) return;
    const report = await requestReport(reportID);
    createReport({ ...report }, reportID);
    return report;
  };

  const loadDevice = async (assemblyID) => {
    const cached = await getAssembly(assemblyID);
    if (cached) return cached;
    if (!navigator.onLine) return;
    const device = await requestAssembly(assemblyID);
    createAssemblyItem({ ...device }, assemblyID);
    return device;
  };

  // ---------------- BACKGROUND CACHE ----------------
  useEffect(() => {
    services.forEach((serv) => {
      if (serv.pending) return;
      loadReport(serv.testReportID).catch(() => {});
      loadDevice(serv.assemblyID).catch(() => {});
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [services]);

  // ---------------- INIT ----------------
  // Saved data appears as each loader reads it; the screen never waits on the network.
  useEffect(() => {
    Promise.allSettled([loadBilling(), loadInvoice(), loadServices(), loadItems()])
      .finally(() => setRefreshing(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------------- SYNC ----------------
  // When an upload run ends with nothing left for this stop, show the server's
  // copy (it now has the saved reports / invoice changes).
  const syncWasRunning = useRef(false);
  useEffect(() => {
    const onState = async (e: Event) => {
      const running = !!(e as CustomEvent).detail?.running;
      const finished = syncWasRunning.current && !running;
      syncWasRunning.current = running;
      if (!finished || (await uploadsPending())) return;
      Promise.allSettled([loadInvoice(), loadServices(), loadItems()]);
    };
    window.addEventListener('sync:state', onState);
    return () => window.removeEventListener('sync:state', onState);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------------- COMPLETE ----------------
  const outstanding = services
    .map((s, i) => ({ s, name: assemblyName(s, i) }))
    .filter(({ s }) => !isAssemblyHandled(s));

  const openComplete = () => {
    setConfirmed(false);
    setOpenConfirmDialog(true);
  };

  const handleConfirmCompletion = async () => {
    if (!confirmed) return;
    setCompleting(true);
    try {
      await updateStop(item);
      setCompleted(true);
      setOpenConfirmDialog(false);
      setCelebrate(true);
      setTimeout(() => setCelebrate(false), 1200);
      toast(navigator.onLine ? 'Stop completed' : 'Stop completed — it will upload when you have signal');
      syncStops().catch(() => {}); // uploads in the background
    } catch (err) {
      reportError(err, "Couldn't complete the stop. Try again.");
    } finally {
      setCompleting(false);
    }
  };

  const tabs = [
    { name: 'Details', label: 'Details' },
    { name: 'Assemblies', label: `Assemblies${services.length ? ` (${services.length})` : ''}` },
    { name: 'Invoice', label: 'Invoice' },
  ];

  return (
    <div id="stop-content" className="min-h-[100dvh] w-full bg-slate-100 text-slate-900">
      {/* quick check mark after completing */}
      {celebrate && (
        <div className="pointer-events-none fixed inset-0 z-[85] flex items-center justify-center bg-green-700/20" aria-hidden>
          <CheckCircle2 className="animate-pop-in h-28 w-28 rounded-full bg-white text-green-600 shadow-xl" />
        </div>
      )}

      {/* HEADER + TABS (stay on top while scrolling) */}
      <div className="sticky top-0 z-20 bg-slate-800 pt-safe text-white shadow">
        <div className="flex items-center justify-between gap-2 px-2 pt-1">
          <button type="button" onClick={onBack} className="flex min-h-12 items-center gap-1 rounded-xl px-2 text-base font-semibold active:bg-white/10">
            <ChevronLeft className="h-6 w-6" aria-hidden /> Stops
          </button>
          <div className="flex items-center gap-2">
            <UpdatingHint show={refreshing} label="" />
            <SyncChip />
          </div>
        </div>

        <div className="flex items-start justify-between gap-3 px-4 pb-3 pt-1">
          <div className="min-w-0">
            <h1 className="text-lg font-bold leading-tight">{item.location_name}</h1>
            <p className="mt-0.5 text-sm text-slate-200">
              {titleCase(item.street)}, {titleCase(item.city)} {item.state} {item.zipcode}
            </p>
          </div>
          {completed ? (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-green-600 px-3 py-2 text-sm font-semibold">
              <CheckCircle2 className="h-4 w-4" aria-hidden /> Completed
            </span>
          ) : (
            <Button variant="success" size="lg" className="shrink-0" onClick={openComplete}>
              Complete
            </Button>
          )}
        </div>

        <div role="tablist" aria-label="Stop sections" className="flex bg-slate-700">
          {tabs.map((tab) => (
            <button
              key={tab.name}
              role="tab"
              aria-selected={activeTab === tab.name}
              onClick={() => setActiveTab(tab.name)}
              className={`min-h-12 flex-1 border-b-4 text-sm font-semibold transition ${
                activeTab === tab.name ? 'border-white bg-slate-100 text-slate-900' : 'border-transparent text-slate-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* CONTENT */}
      <div id="tab-content" role="tabpanel" className="p-3 pb-safe">
        {activeTab === 'Details' && <Details item={item} />}

        {activeTab === 'Assemblies' && (
          services.length === 0 && refreshing ? (
            <SkeletonCards count={2} />
          ) : (
            <Assemblies
              list={services}
              reloadServices={loadServices}
              stopID={stopID}
              addressID={item?.addressID || null}
              navigateToReport={navigateToReport}
            />
          )
        )}

        {activeTab === 'Invoice' && (
          myInvoice ? (
            <Invoice
              items={myLines}
              billing={myBilling}
              invoice={myInvoice}
              loadingItems={loadingItems}
              reloadItems={loadItems}
              reload={loadInvoice}
              address={item}
            />
          ) : refreshing ? (
            <SkeletonCards count={2} />
          ) : (
            <p className="rounded-2xl bg-white p-6 text-center text-sm text-slate-700">
              The invoice isn&apos;t saved on this phone. Open this stop with signal to download it.
            </p>
          )
        )}
      </div>

      {/* CONFIRM COMPLETION */}
      <ConfirmDialog
        open={openConfirmDialog}
        title="Complete this stop?"
        tone={outstanding.length ? 'warning' : 'success'}
        confirmLabel={outstanding.length ? 'Complete anyway' : 'Complete stop'}
        confirmDisabled={!confirmed}
        busy={completing}
        onConfirm={handleConfirmCompletion}
        onCancel={() => setOpenConfirmDialog(false)}
      >
        {outstanding.length > 0 && (
          <div className="mb-4 rounded-xl border border-amber-300 bg-amber-50 p-3">
            <p className="flex items-center gap-1 font-semibold text-amber-900">
              <AlertTriangle className="h-4 w-4" aria-hidden />
              {outstanding.length} {outstanding.length === 1 ? 'assembly has' : 'assemblies have'} no result
            </p>
            <p className="mt-1 text-sm text-amber-900">Test them or mark them not ready first:</p>
            <ul className="mt-2 space-y-1">
              {outstanding.map(({ s, name }) => (
                <li key={s.serviceID ?? s.assemblyID ?? name} className="text-sm text-slate-900">• {name}</li>
              ))}
            </ul>
          </div>
        )}
        <label className="flex min-h-11 items-center gap-3 text-base">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={() => setConfirmed(!confirmed)}
            className="h-6 w-6 accent-slate-800"
          />
          I checked the invoice is correct.
        </label>
      </ConfirmDialog>
    </div>
  );
}
