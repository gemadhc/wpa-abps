'use client';
import { useSyncExternalStore } from 'react';
import { Wifi, WifiOff } from 'lucide-react';

const subscribe = (onChange: () => void) => {
  window.addEventListener('online', onChange);
  window.addEventListener('offline', onChange);
  return () => {
    window.removeEventListener('online', onChange);
    window.removeEventListener('offline', onChange);
  };
};

/**
 * Signal indicator: a green wifi icon, or a labelled "Offline" pill.
 * compact: icon only (amber when offline), sized to stack with the sync icon.
 */
export default function OnlineChecker({ compact = false }: { compact?: boolean }) {
  const isOnline = useSyncExternalStore(subscribe, () => navigator.onLine, () => true);

  if (compact) {
    return (
      <span
        role="status"
        aria-label={isOnline ? 'Online' : 'Offline'}
        title={isOnline ? 'Online' : 'Offline'}
        className={`inline-flex h-6 min-w-6 items-center justify-center rounded-full ${isOnline ? 'bg-green-100 text-green-700' : 'bg-amber-500 text-black'}`}
      >
        {isOnline ? <Wifi className="h-3.5 w-3.5" aria-hidden /> : <WifiOff className="h-3.5 w-3.5" aria-hidden />}
      </span>
    );
  }

  return isOnline ? (
    <span role="status" aria-label="Online" title="Online" className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-green-100 text-green-700">
      <Wifi className="h-4 w-4" aria-hidden />
    </span>
  ) : (
    <span role="status" className="inline-flex h-8 items-center gap-1 rounded-full bg-amber-500 px-2 text-xs font-semibold text-black">
      <WifiOff className="h-4 w-4" aria-hidden /> Offline
    </span>
  );
}
