'use client';

import { useEffect, useMemo, useState } from "react";
import StopCard from "../../components/StopCard";
import { routeStops } from "../../helpers/googlemaps.js";
import { isTimedStop } from "../../lib/format";
import { UpdatingHint } from "../../components/ui";

const isDone = (s) => s.status?.toUpperCase() === "COMPLETED";

// Order: time-window stops first, then the rest in driving order, completed last.
// The list shows right away in the saved order; the driving order is applied
// when routing answers (only online, cached per set of stops).
export default function StopsList({ stops, onSelectStop, query = "", hideCompleted = false, assemblyCounts = {} }) {
  const [routedIDs, setRoutedIDs] = useState(null); // ids of open, non-timed stops in driving order
  const [routing, setRouting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const open = stops.filter((s) => !isTimedStop(s) && !isDone(s));
    if (!open.length) return; // nothing to route; an old order is simply unused
    const hint = setTimeout(() => !cancelled && setRouting(true), 0);
    routeStops(open)
      .then((ordered) => { if (!cancelled) setRoutedIDs(ordered.map((s) => s.stopID)); })
      .catch(() => {})
      .finally(() => { clearTimeout(hint); if (!cancelled) setRouting(false); });
    return () => { cancelled = true; clearTimeout(hint); };
  }, [stops]);

  const sorted = useMemo(() => {
    const timed = stops.filter((s) => isTimedStop(s) && !isDone(s))
      .sort((a, b) => String(a.startTime).localeCompare(String(b.startTime)));
    let open = stops.filter((s) => !isTimedStop(s) && !isDone(s));
    if (routedIDs) {
      const pos = new Map(routedIDs.map((id, i) => [id, i]));
      open = [...open].sort((a, b) => (pos.get(a.stopID) ?? 999) - (pos.get(b.stopID) ?? 999));
    }
    const done = stops.filter(isDone);
    return [...timed, ...open, ...done];
  }, [stops, routedIDs]);

  const orderOf = useMemo(() => {
    const m = new Map();
    sorted.filter((s) => !isDone(s)).forEach((s, i) => m.set(s.stopID, i + 1));
    return m;
  }, [sorted]);

  const q = query.trim().toLowerCase();
  const visible = sorted.filter((s) => {
    if (hideCompleted && isDone(s)) return false;
    if (!q) return true;
    return [s.location_name, s.street, s.city, s.zipcode, s.comment]
      .some((v) => String(v || "").toLowerCase().includes(q));
  });

  return (
    <div>
      <div className="mb-2 flex h-5 items-center justify-end">
        <UpdatingHint show={routing} label="Optimizing route…" />
      </div>
      {visible.length ? (
        <ul className="space-y-3">
          {visible.map((stop) => (
            <li key={stop.stopID}>
              <StopCard
                stopID={stop.stopID}
                item={stop}
                order={orderOf.get(stop.stopID)}
                assemblyCount={assemblyCounts[String(stop.stopID)]}
                onSelectStop={onSelectStop}
              />
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-2xl bg-white p-6 text-center text-sm text-slate-600">
          {q ? `No stops match “${query}”.` : "All stops on this day are completed."}
        </p>
      )}
    </div>
  );
}
