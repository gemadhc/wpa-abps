'use client';

import { useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';

// -------------------------------------------------------
// "New version available" banner.
// The service worker (app/sw.ts) doesn't take over by itself, so code never
// changes under a tester in the middle of a stop. Tapping Update activates
// the new version and reloads. Everything entered is already saved on the
// phone (IndexedDB), and the current screen is restored after the reload.
// -------------------------------------------------------
export default function UpdatePrompt() {
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null);
  const updateRequested = useRef(false);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const sw = navigator.serviceWorker;

    const track = (reg?: ServiceWorkerRegistration) => {
      if (!reg) return;
      // only an *update* (a controller already exists), not the first install
      if (reg.waiting && sw.controller) setWaiting(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const incoming = reg.installing;
        incoming?.addEventListener('statechange', () => {
          if (incoming.state === 'installed' && sw.controller) setWaiting(incoming);
        });
      });
    };

    sw.ready.then(track).catch(() => {});

    // look for a new version whenever the app comes back to the foreground
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        sw.getRegistration().then((reg) => reg?.update().catch(() => {}));
      }
    };
    // reload only when the tester asked for the update (the first install also
    // changes the controller, and must not reload the page)
    const onControllerChange = () => {
      if (updateRequested.current) window.location.reload();
    };

    document.addEventListener('visibilitychange', onVisible);
    sw.addEventListener('controllerchange', onControllerChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      sw.removeEventListener('controllerchange', onControllerChange);
    };
  }, []);

  if (!waiting) return null;

  return (
    <div className="fixed inset-x-3 top-[calc(0.75rem+env(safe-area-inset-top,0px))] z-[80] flex items-center justify-between gap-3 rounded-xl bg-slate-900 px-4 py-3 text-white shadow-2xl">
      <p className="text-sm">A new version of the app is ready.</p>
      <button
        type="button"
        onClick={() => {
          updateRequested.current = true;
          waiting.postMessage({ type: 'SKIP_WAITING' });
        }}
        className="flex shrink-0 items-center gap-1.5 rounded-lg bg-green-600 px-3 py-1.5 text-sm font-semibold"
      >
        <RefreshCw className="h-4 w-4" /> Update
      </button>
    </div>
  );
}
