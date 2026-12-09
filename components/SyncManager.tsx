'use client';

import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { CloudUpload, AlertTriangle, LogIn, RefreshCw, X, CloudCheck } from 'lucide-react';
import { runSync, getSyncState, retryChange, discardChange, SyncState } from '@/lib/sync';
import { getAllOps, OutboxOp } from '@/lib/outbox';
import { clearTokens, verifySession } from '@/lib/auth';
import { Button, IconButton } from './ui';

// -------------------------------------------------------
// Starts syncing at the right moments and shows what is waiting to upload.
// <SyncProvider> is mounted once in app/layout.tsx; every screen header shows
// a <SyncChip /> that opens the details sheet.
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

type SyncContextType = {
  sync: SyncState;
  ops: OutboxOp[];
  failed: OutboxOp[];
  waiting: number;
  openSheet: () => void;
};

const SyncContext = createContext<SyncContextType | null>(null);

export const useSync = () => {
  const ctx = useContext(SyncContext);
  if (!ctx) throw new Error('useSync must be inside SyncProvider');
  return ctx;
};

export function SyncProvider({ children }: { children: React.ReactNode }) {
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
    // renew the login, or end it when the server no longer accepts it
    const keepLoginFresh = () => { if (navigator.onLine) verifySession().catch(() => {}); };
    const onVisible = () => {
      if (document.visibilityState === 'visible') { keepLoginFresh(); runSync(); }
    };
    const onChanged = () => { refreshOps(); soon(); };
    const onState = (e: Event) => { setSync((e as CustomEvent<SyncState>).detail); refreshOps(); };

    runSync();            // app opened (also queues data left by the previous version)
    refreshOps();

    window.addEventListener('online', runSync as EventListener);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('outbox:changed', onChanged);
    window.addEventListener('sync:state', onState);
    const interval = setInterval(() => { keepLoginFresh(); runSync(); }, 60 * 1000);

    return () => {
      if (debounce) clearTimeout(debounce);
      window.removeEventListener('online', runSync as EventListener);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('outbox:changed', onChanged);
      window.removeEventListener('sync:state', onState);
      clearInterval(interval);
    };
  }, [refreshOps]);

  const failed = ops.filter((o) => o.status === 'failed');
  const waiting = ops.length - failed.length;

  const signInAgain = () => {
    // queued changes live in IndexedDB and are kept; only the expired login is cleared
    clearTokens();
    window.location.href = '/login';
  };

  return (
    <SyncContext.Provider value={{ sync, ops, failed, waiting, openSheet: () => setOpen(true) }}>
      {children}

      {open && (
        <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/40 sm:items-center" onClick={() => setOpen(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="sync-title"
            className="max-h-[80vh] w-full overflow-y-auto rounded-t-2xl bg-white p-4 pb-safe text-slate-900 sm:max-w-md sm:rounded-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <h2 id="sync-title" className="text-base font-semibold">Sync</h2>
              <IconButton label="Close" onClick={() => setOpen(false)}><X className="h-5 w-5" /></IconButton>
            </div>

            <p className="text-sm text-slate-700">
              {waiting > 0
                ? `${waiting} change${waiting === 1 ? '' : 's'} saved on this device, waiting to upload.`
                : 'Everything on this device has been uploaded.'}
              {sync.lastSyncedAt && <> Last upload: {new Date(sync.lastSyncedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.</>}
            </p>
            {sync.lastError && !sync.authRequired && waiting > 0 && (
              <p className="mt-1 text-sm text-slate-600">{sync.lastError}</p>
            )}

            {sync.authRequired && (
              <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm">
                Your login expired. Your changes are saved on this device and will upload after you sign in.
                <Button variant="warning" block className="mt-2" onClick={signInAgain}>Sign in again</Button>
              </div>
            )}

            {failed.length > 0 && (
              <div className="mt-4">
                <h3 className="mb-2 text-sm font-semibold text-red-700">Couldn&apos;t upload</h3>
                <ul className="space-y-2">
                  {failed.map((op) => (
                    <li key={op.seq} className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm">
                      <p className="font-medium">{describe(op)}</p>
                      {op.lastError && <p className="mt-0.5 text-sm text-red-700">{op.lastError}</p>}
                      {op.type === 'SALES_RECEIPT' && (
                        <p className="mt-0.5 text-sm text-slate-600">The payment is recorded. If you discard this, the office has to create the receipt in QuickBooks by hand.</p>
                      )}
                      {op.type !== 'STOP_COMPLETE' && op.stopID != null && (
                        <p className="mt-0.5 text-sm text-slate-600">This stop won&apos;t be marked complete until this is resolved.</p>
                      )}
                      <div className="mt-2 flex gap-2">
                        <Button
                          className="flex-1"
                          loading={busySeq === op.seq}
                          onClick={async () => { setBusySeq(op.seq!); await retryChange(op.seq!); setBusySeq(null); }}
                        >
                          Retry
                        </Button>
                        <Button
                          variant="secondary"
                          className="flex-1 !text-red-700"
                          disabled={busySeq === op.seq}
                          onClick={async () => { setBusySeq(op.seq!); await discardChange(op.seq!); setBusySeq(null); }}
                        >
                          Discard
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {waiting > 0 && !sync.authRequired && (
              <Button block size="lg" className="mt-4" loading={sync.running} onClick={() => runSync()}>
                {sync.running ? 'Syncing…' : 'Sync now'}
              </Button>
            )}
          </div>
        </div>
      )}
    </SyncContext.Provider>
  );
}

/**
 * Compact sync status for screen headers. Always visible (a green "Synced" when
 * there's nothing to do) so the tester can see the state at a glance.
 */
export function SyncChip({ dark = true, compact = false }: { dark?: boolean; compact?: boolean }) {
  const { sync, failed, waiting, openSheet } = useSync();

  const size = compact ? 'h-3.5 w-3.5' : 'h-4 w-4';
  let tone = dark ? 'bg-white/10 text-white' : 'bg-slate-100 text-slate-800';
  let icon = <CloudCheck className={size} aria-hidden />;
  let text = 'Synced';
  let short = '';                 // compact: only a count when something needs attention
  if (sync.authRequired) {
    tone = 'bg-amber-500 text-black';
    icon = <LogIn className={size} aria-hidden />;
    text = 'Sign in';
  } else if (failed.length > 0) {
    tone = 'bg-red-600 text-white';
    icon = <AlertTriangle className={size} aria-hidden />;
    text = `${failed.length} failed`;
    short = String(failed.length);
  } else if (sync.running) {
    icon = <RefreshCw className={`${size} animate-spin`} aria-hidden />;
    text = 'Syncing';
  } else if (waiting > 0) {
    tone = 'bg-amber-500 text-black';
    icon = <CloudUpload className={size} aria-hidden />;
    text = `${waiting} waiting`;
    short = String(waiting);
  }

  if (compact) {
    // small enough to stack under the signal icon; the tap area stays 44px
    return (
      <button
        type="button"
        onClick={openSheet}
        aria-label={`Sync status: ${text}`}
        title={text}
        className={`relative inline-flex h-6 min-w-6 items-center justify-center gap-0.5 rounded-full px-1 text-xs font-bold after:absolute after:-inset-2.5 after:content-[''] ${tone}`}
      >
        {icon}
        {short && <span>{short}</span>}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={openSheet}
      aria-label={`Sync status: ${text}`}
      className={`inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-sm font-semibold ${tone}`}
    >
      {icon}
      <span>{text}</span>
    </button>
  );
}
