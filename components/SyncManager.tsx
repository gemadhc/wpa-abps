'use client';

import { useEffect, useState, useCallback } from 'react';
import { CloudUpload, AlertTriangle, LogIn, RefreshCw, X } from 'lucide-react';
import { runSync, getSyncState, retryChange, discardChange, SyncState } from '@/lib/sync';
import { getAllOps, OutboxOp } from '@/lib/outbox';
import { clearTokens, getFreshToken } from '@/lib/auth';

// -------------------------------------------------------
// Starts syncing at the right moments and shows what is waiting to upload.
// Mounted once in app/layout.tsx.
//
// Sync runs: when the app opens, when the connection comes back, when the app
// returns to the foreground, right after a change is queued, and every minute.
// -------------------------------------------------------

const LABELS: Record<string, string> = {
  ASSEMBLY_CREATE: 'New assembly',
  ASSEMBLY_SAVE: 'Assembly details',
  REPORT_SAVE: 'Test report',
  SERVICE_STATUS: 'Ready / not ready',
  LINE_ITEM_CREATE: 'New line item',
  LINE_ITEM_UPDATE: 'Line item change',
  LINE_ITEM_REMOVE: 'Removed line item',
  INVOICE_STATUS: 'Invoice status',
  SALES_RECEIPT: 'QuickBooks sales receipt',
  STOP_COMPLETE: 'Stop completion',
};

const describe = (op: OutboxOp) => {
  const label = LABELS[op.type] || op.type
  const p = op.payload || {}
  const ref = p.reportID ? `report ${p.reportID}` : op.stopID ? `stop ${op.stopID}` : p.invoiceID ? `invoice ${p.invoiceID}` : ''
  return ref ? `${label} (${ref})` : label
}

export default function SyncManager() {
  const [sync, setSync] = useState<SyncState>(getSyncState());
  const [ops, setOps] = useState<OutboxOp[]>([]);
  const [open, setOpen] = useState(false);
  const [busySeq, setBusySeq] = useState<number | null>(null);

  const refreshOps = useCallback(() => {
    getAllOps().then(setOps).catch(() => {});
  }, []);

  // ---- triggers ----
  useEffect(() => {
    let debounce: ReturnType<typeof setTimeout> | null = null;
    const soon = () => {
      if (debounce) clearTimeout(debounce);
      debounce = setTimeout(() => runSync(), 400);
    };
    // keep the login fresh while the app is open (renews shortly before it expires)
    const keepLoginFresh = () => { if (navigator.onLine) getFreshToken().catch(() => {}); };
    const onVisible = () => {
      if (document.visibilityState === 'visible') { keepLoginFresh(); runSync(); }
    };
    const onChanged = () => { refreshOps(); soon(); };
    const onState = (e: any) => setSync(e.detail);

    runSync();            // app opened (also queues data left by the previous version)
    refreshOps();

    window.addEventListener('online', runSync as any);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('outbox:changed', onChanged);
    window.addEventListener('sync:state', onState);
    const interval = setInterval(() => { keepLoginFresh(); runSync(); }, 60 * 1000);

    return () => {
      if (debounce) clearTimeout(debounce);
      window.removeEventListener('online', runSync as any);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('outbox:changed', onChanged);
      window.removeEventListener('sync:state', onState);
      clearInterval(interval);
    };
  }, [refreshOps]);

  const failed = ops.filter((o) => o.status === 'failed');
  const waiting = ops.length - failed.length;

  // nothing to report: stay out of the way
  if (!sync.running && !sync.authRequired && ops.length === 0) return null;

  const signInAgain = () => {
    // queued changes live in IndexedDB and are kept; only the expired login is cleared
    clearTokens();
    window.location.href = '/login';
  };

  let tone = 'bg-slate-800 text-white';
  let icon = <CloudUpload className="h-4 w-4" />;
  let text = sync.running ? 'Syncing…' : `${waiting} change${waiting === 1 ? '' : 's'} waiting to upload`;
  if (sync.authRequired) {
    tone = 'bg-amber-500 text-black';
    icon = <LogIn className="h-4 w-4" />;
    text = 'Sign in to finish syncing';
  } else if (failed.length > 0) {
    tone = 'bg-red-600 text-white';
    icon = <AlertTriangle className="h-4 w-4" />;
    text = `${failed.length} change${failed.length === 1 ? '' : 's'} failed`;
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`fixed bottom-28 left-3 z-[60] flex items-center gap-2 rounded-full px-3 py-2 text-xs font-semibold shadow-lg ${tone}`}
        aria-label="Sync status"
      >
        {sync.running ? <RefreshCw className="h-4 w-4 animate-spin" /> : icon}
        {text}
      </button>

      {open && (
        <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/40 sm:items-center" onClick={() => setOpen(false)}>
          <div
            className="max-h-[80vh] w-full overflow-y-auto rounded-t-2xl bg-white p-4 text-slate-900 sm:max-w-md sm:rounded-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-base font-semibold">Sync</h2>
              <button onClick={() => setOpen(false)} aria-label="Close"><X className="h-5 w-5" /></button>
            </div>

            <p className="text-sm text-slate-600">
              {waiting > 0
                ? `${waiting} change${waiting === 1 ? '' : 's'} saved on this device, waiting to upload.`
                : 'Everything on this device has been uploaded.'}
              {sync.lastSyncedAt && <> Last upload: {new Date(sync.lastSyncedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.</>}
            </p>
            {sync.lastError && !sync.authRequired && waiting > 0 && (
              <p className="mt-1 text-xs text-slate-500">{sync.lastError}</p>
            )}

            {sync.authRequired && (
              <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm">
                Your login expired. Your changes are saved on this device and will upload after you sign in.
                <button onClick={signInAgain} className="mt-2 block w-full rounded-lg bg-amber-500 py-2 font-semibold text-black">
                  Sign in again
                </button>
              </div>
            )}

            {failed.length > 0 && (
              <div className="mt-4">
                <h3 className="mb-2 text-sm font-semibold text-red-700">Couldn't upload</h3>
                <ul className="space-y-2">
                  {failed.map((op) => (
                    <li key={op.seq} className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm">
                      <p className="font-medium">{describe(op)}</p>
                      {op.lastError && <p className="mt-0.5 text-xs text-red-700">{op.lastError}</p>}
                      {op.type === 'SALES_RECEIPT' && (
                        <p className="mt-0.5 text-xs text-slate-500">The payment is recorded. If you discard this, the office has to create the receipt in QuickBooks by hand.</p>
                      )}
                      {op.type !== 'STOP_COMPLETE' && op.stopID != null && (
                        <p className="mt-0.5 text-xs text-slate-500">This stop won't be marked complete until this is resolved.</p>
                      )}
                      <div className="mt-2 flex gap-2">
                        <button
                          disabled={busySeq === op.seq}
                          onClick={async () => { setBusySeq(op.seq!); await retryChange(op.seq!); setBusySeq(null); }}
                          className="flex-1 rounded-md bg-slate-800 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                        >
                          Retry
                        </button>
                        <button
                          disabled={busySeq === op.seq}
                          onClick={async () => { setBusySeq(op.seq!); await discardChange(op.seq!); setBusySeq(null); }}
                          className="flex-1 rounded-md border border-red-300 bg-white py-1.5 text-xs font-semibold text-red-700 disabled:opacity-50"
                        >
                          Discard
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {waiting > 0 && !sync.authRequired && (
              <button
                onClick={() => runSync()}
                disabled={sync.running}
                className="mt-4 w-full rounded-lg bg-slate-800 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                {sync.running ? 'Syncing…' : 'Sync now'}
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
}
