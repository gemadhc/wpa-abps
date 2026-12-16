'use client'

import { useState, useEffect, useRef } from 'react'
import { Search, X } from 'lucide-react'
import DayNav from "../../components/DayNav"
import Bins from "../../components/Bins"
import ListSorted from "./ListSorted"
import { SkeletonCards, UpdatingHint } from "../../components/ui"
import { requestDispatch, requestBins } from "../../actions/dispatch"

import { createStop, getStops, getStopsForDate } from "../../lib/stop_db"
import { getServices } from "../../lib/services_db"
import { useDate } from "@/contexts/DateContext"
import { getMeta, setMeta } from "@/lib/db"
import { downloadDay, getOfflineReady, DownloadProgress } from "@/lib/download"

// Stop list for a day.
// 1. Shows the stops saved on this phone for the date right away.
// 2. Refreshes from the server when there's signal (a small "Updating" hint, no blank screen).
// 3. Saves every stop's data on the phone ("download the day") with progress,
//    so the whole day works offline. Old days are cleaned up automatically
//    (lib/download.tsx); nothing waiting to upload is ever removed.
export default function Home({ onSelectStop }) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- stop rows come untyped from the API / IndexedDB
  const [list, setList] = useState<any[]>([])
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [bins, setBins] = useState<any[]>([])
  const [loading, setLoading] = useState(false)       // nothing saved yet: skeleton
  const [refreshing, setRefreshing] = useState(false) // saved list shown, server answer pending
  const { date, setDate, today, setProgress, dayToolsOpen, setDayToolsOpen } = useDate();
  const [showingSaved, setShowingSaved] = useState(false) // list came from this phone, not the server
  const [download, setDownload] = useState<DownloadProgress | null>(null)
  const [readyCount, setReadyCount] = useState(0)
  const [assemblyCounts, setAssemblyCounts] = useState<Record<string, number>>({})
  const [query, setQuery] = useState('')
  const [hideCompleted, setHideCompleted] = useState(false)
  const requestSeq = useRef(0) // ignore results from an older date pick

  // stops completed on this phone but not uploaded yet still show as completed
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const withLocalStatus = async (stops: any[]) => {
    const unsynced = new Map(
      (await getStops()).filter((s) => s.synced === false).map((s) => [String(s.stopID), s])
    )
    return stops.map((s) => unsynced.has(String(s.stopID)) ? { ...s, status: unsynced.get(String(s.stopID)).status } : s)
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const countReady = async (stops: any[], forDate: string) => {
    const ready = await getOfflineReady()
    setReadyCount(stops.filter((s) => ready[String(s.stopID)]?.date === forDate).length)
    // assemblies per stop, from what's saved on the phone
    const counts: Record<string, number> = {}
    await Promise.all(stops.map(async (s) => {
      const saved = await getServices(s.stopID).catch(() => null)
      if (Array.isArray(saved?.list)) counts[String(s.stopID)] = saved.list.length
    }))
    setAssemblyCounts(counts)
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const startDownload = (forDate: string, stops: any[]) => {
    if (!stops.length || !navigator.onLine) return
    downloadDay(forDate, stops, (p) => {
      setDownload(p)
      if (!p.running) countReady(stops, forDate)
    })
  }

  // picking a day from the panel closes it
  const pickDay = (d: string) => {
    setDayToolsOpen(false)
    loadDay(d)
  }

  // Load stops and bins for a date
  const loadDay = async (dateToUse: string) => {
    const seq = ++requestSeq.current
    setDate(dateToUse)
    setDownload(null)

    // 1. what this phone has, immediately
    const saved = await getStopsForDate(dateToUse)
    const savedBins = (await getMeta(`bins:${dateToUse}`)) || []
    if (seq !== requestSeq.current) return
    setList(saved)
    setBins(savedBins)
    setShowingSaved(saved.length > 0)
    countReady(saved, dateToUse)
    setLoading(saved.length === 0)
    setRefreshing(true)

    // 2. refresh from the server
    try {
      const stopsData = await withLocalStatus(await requestDispatch(dateToUse))
      if (seq !== requestSeq.current) return
      setList(stopsData)
      setShowingSaved(false)
      try {
        const binsData = await requestBins(dateToUse)
        if (seq === requestSeq.current) setBins(binsData)
        setMeta(`bins:${dateToUse}`, binsData)
      } catch {
        // keep the saved bins
      }
      // 3. save the whole day for offline use
      for (const stop of stopsData) await createStop(stop, dateToUse)
      countReady(stopsData, dateToUse)
      startDownload(dateToUse, stopsData)
    } catch (err) {
      // no connection / server unreachable: keep showing what this phone has
      console.warn("Showing saved stops for", dateToUse, err)
      if (seq === requestSeq.current) setShowingSaved(true)
    } finally {
      if (seq === requestSeq.current) {
        setLoading(false)
        setRefreshing(false)
      }
    }
  }

  // progress for the header
  useEffect(() => {
    const done = list.filter((s) => s.status?.toUpperCase() === "COMPLETED").length
    setProgress({ done, total: list.length })
  }, [list, setProgress])

  // Load the shown day on open.
  // (This used to also clear all local data on every open, which deleted
  // reports and changes that hadn't uploaded yet.)
  useEffect(() => {
    loadDay(date)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const doneCount = list.filter((s) => s.status?.toUpperCase() === "COMPLETED").length

  return (
    <div className="min-h-[100dvh] bg-slate-100 pt-header pb-footer text-slate-900">
      {/* DAY + SEARCH: opened by tapping the date in the header; stays under it while scrolling */}
      {dayToolsOpen && (
      <div
        id="day-tools"
        className="sticky z-10 space-y-2 border-b border-slate-200 bg-slate-100/95 px-4 py-3 backdrop-blur"
        style={{ top: 'calc(var(--header-h) + env(safe-area-inset-top, 0px))' }}
      >
        <DayNav value={date} today={today} onChange={pickDay} />

        {list.length > 0 && (
          <div className="flex items-center gap-2">
            <label className="relative flex-1">
              <span className="sr-only">Search stops</span>
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search name or address"
                className="min-h-11 w-full rounded-xl border border-slate-300 bg-white pl-9 pr-10 text-base"
              />
              {query && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => setQuery('')}
                  className="absolute right-0 top-0 flex h-11 w-11 items-center justify-center text-slate-500"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </label>
            {doneCount > 0 && (
              <button
                type="button"
                onClick={() => setHideCompleted((v) => !v)}
                aria-pressed={hideCompleted}
                className={`min-h-11 shrink-0 rounded-xl px-3 text-sm font-semibold ${
                  hideCompleted ? 'bg-slate-800 text-white' : 'border border-slate-300 bg-white text-slate-800'
                }`}
              >
                {hideCompleted ? `Show done (${doneCount})` : 'Hide done'}
              </button>
            )}
          </div>
        )}
      </div>
      )}

      {/* panel closed but the list is filtered: say so, one tap to undo */}
      {!dayToolsOpen && (query || hideCompleted) && (
        <div className="flex min-h-11 items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 text-sm" role="status">
          <span className="truncate text-slate-700">
            {query ? `Showing stops matching “${query}”` : 'Done stops hidden'}
            {query && hideCompleted ? ' · done hidden' : ''}
          </span>
          <button
            type="button"
            onClick={() => { setQuery(''); setHideCompleted(false); }}
            className="min-h-9 shrink-0 rounded-lg px-2 font-semibold text-slate-900 underline"
          >
            Show all
          </button>
        </div>
      )}

      {showingSaved && !loading && (
        <div role="status" className="border-b border-amber-300 bg-amber-50 px-4 py-2 text-center text-sm font-medium text-amber-900">
          No connection — showing stops saved on this phone
        </div>
      )}

      {list.length > 0 && (
        download?.running ? (
          <div className="border-b border-slate-200 bg-white px-4 py-2 text-sm text-slate-800" role="status">
            <div className="flex justify-between font-medium">
              <span>Saving stops for offline use…</span>
              <span>{download.done + download.failed} of {download.total}</span>
            </div>
            <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
              <div
                className="h-full rounded-full bg-slate-800 transition-all"
                style={{ width: `${Math.round(((download.done + download.failed) / Math.max(1, download.total)) * 100)}%` }}
              />
            </div>
          </div>
        ) : (
          <div className={`flex min-h-11 items-center justify-between border-b px-4 py-1 text-sm font-medium ${
            readyCount >= list.length ? 'border-green-200 bg-green-50 text-green-800' : 'border-amber-200 bg-amber-50 text-amber-900'
          }`}>
            <span>
              {readyCount >= list.length
                ? `All ${list.length} stops ready offline`
                : `${readyCount} of ${list.length} stops ready offline`}
            </span>
            {readyCount < list.length && (
              <button
                onClick={() => startDownload(date, list)}
                className="min-h-9 rounded-lg bg-amber-500 px-3 text-sm font-semibold text-black"
              >
                {download?.failed ? 'Retry' : 'Download'}
              </button>
            )}
          </div>
        )
      )}

      {bins.length > 0 && (
        <div className="border-b border-slate-200 bg-white px-4 py-2">
          <Bins list={bins} />
        </div>
      )}

      {/* LIST */}
      <section className="px-4 pt-2" aria-label="Stops">
        {loading ? (
          <SkeletonCards count={4} className="pt-2" />
        ) : list.length ? (
          <>
            {refreshing && !showingSaved && (
              <div className="flex justify-end"><UpdatingHint show /></div>
            )}
            <ListSorted
              stops={list}
              onSelectStop={onSelectStop}
              query={query}
              hideCompleted={hideCompleted}
              assemblyCounts={assemblyCounts}
            />
          </>
        ) : (
          <div className="mt-4 rounded-2xl bg-white p-8 text-center">
            <p className="font-semibold text-slate-800">No stops on this day</p>
            <button type="button" onClick={() => setDayToolsOpen(true)} className="mt-1 min-h-11 text-sm font-semibold text-slate-900 underline">
              Check another day
            </button>
          </div>
        )}
      </section>
    </div>
  )
}
