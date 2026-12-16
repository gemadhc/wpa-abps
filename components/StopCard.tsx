'use client';
import { CheckCircle2, Clock, Wrench, ChevronRight } from 'lucide-react';
import { timeWindow, titleCase } from '@/lib/format';

type Props = {
  stopID: string | number
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- stop rows come untyped from the API / IndexedDB
  item: any
  onSelectStop: (id: string | number) => void
  /** position in today's driving order (not shown for completed stops) */
  order?: number
  /** assemblies at this stop, when known (saved on the phone) */
  assemblyCount?: number
}

export default function StopCard({ stopID, item, onSelectStop, order, assemblyCount }: Props) {
  const completed = item.status?.toUpperCase() === 'COMPLETED';
  const timeText = timeWindow(item);
  const address = [titleCase(item?.street), [titleCase(item?.city), item?.state, item?.zipcode].filter(Boolean).join(' ')]
    .filter(Boolean)
    .join(', ');

  return (
    <button
      type="button"
      onClick={() => onSelectStop(stopID)}
      className={`block w-full overflow-hidden rounded-2xl border bg-white text-left shadow-sm transition active:scale-[0.99] ${
        completed ? 'border-green-300 border-l-8 border-l-green-600' : 'border-slate-200'
      }`}
      style={{ viewTransitionName: `stop-${stopID}` }}
      aria-label={`${item.location_name || 'Stop'}${completed ? ', completed' : ''}${timeText ? `, ${timeText}` : ''}`}
    >
      <div className="flex items-start gap-3 p-4">
        {/* order / done */}
        <div className="flex w-9 shrink-0 justify-center pt-0.5">
          {completed ? (
            <CheckCircle2 className="h-8 w-8 text-green-600" aria-hidden />
          ) : order ? (
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-800 text-sm font-bold text-white" aria-hidden>
              {order}
            </span>
          ) : null}
        </div>

        <div className="min-w-0 flex-1">
          <div className="mb-1 flex flex-wrap items-center gap-1.5">
            {timeText && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-sm font-semibold text-amber-900">
                <Clock className="h-3.5 w-3.5" aria-hidden /> {timeText}
              </span>
            )}
            {completed ? (
              <span className="rounded-full bg-green-100 px-2 py-0.5 text-sm font-semibold text-green-800">Done</span>
            ) : item.status && item.status.toUpperCase() !== 'SCHEDULED' ? (
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-sm text-slate-700">{titleCase(item.status)}</span>
            ) : null}
          </div>

          <p className="text-base font-semibold text-slate-900">{item.location_name}</p>
          <p className="text-sm text-slate-600">{address}</p>

          {item.comment && (
            <p className="mt-1 line-clamp-2 text-sm italic text-slate-700">{item.comment}</p>
          )}

          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-600">
            {assemblyCount != null && (
              <span className="inline-flex items-center gap-1">
                <Wrench className="h-4 w-4" aria-hidden />
                {assemblyCount} {assemblyCount === 1 ? 'assembly' : 'assemblies'}
              </span>
            )}
            {item.tester_name && <span>Scheduled by {item.tester_name}</span>}
          </div>
        </div>

        <ChevronRight className="mt-2 h-5 w-5 shrink-0 text-slate-400" aria-hidden />
      </div>
    </button>
  );
}
