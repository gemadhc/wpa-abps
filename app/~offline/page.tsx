'use client'

import { WifiOff } from "lucide-react";

// Shown by the service worker when a page that isn't saved on this phone is
// opened without signal. The main screen ("/") always works offline.
export default function OfflinePage() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-white px-6 text-center text-slate-800">
      <WifiOff className="h-12 w-12 text-slate-400" />
      <h1 className="text-xl font-semibold">No connection</h1>
      <p className="max-w-xs text-sm text-slate-600">
        This page isn't saved on this phone. Your stops, reports and changes are —
        open the main screen to keep working.
      </p>
      <a
        href="/"
        className="mt-2 rounded-xl bg-green-700 px-6 py-3 text-base font-semibold text-white active:scale-95"
      >
        Go to my stops
      </a>
    </div>
  );
}
