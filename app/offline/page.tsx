'use client'

import { useState, useEffect, useRef } from 'react'
import { useSession } from "../../helpers/session";
import DatePicker from "../../components/DatePicker"
import Bins from "../../components/Bins"
import ListSorted from "./ListSorted"
import WaterLoader from "../../components/WaterLoader"
import { requestDispatch, requestBins } from "../../actions/dispatch"

import { createStop, getStops, getStopsForDate } from "../../lib/stop_db"
import {DateProvider, useDate} from "@/contexts/DateContext"
import { getMeta, setMeta } from "@/lib/db"
import { downloadDay, getOfflineReady, DownloadProgress } from "@/lib/download"

// Stop list for a day.
// 1. Shows the stops saved on this phone for the date right away.
// 2. Refreshes from the server when there's signal.
// 3. Saves every stop's data on the phone ("download the day") with progress,
//    so the whole day works offline. Old days are cleaned up automatically
//    (lib/download.tsx); nothing waiting to upload is ever removed.
export default function Home({ onSelectStop}) {
  const [list, setList] = useState<any[]>([])
  const [bins, setBins] = useState<any[]>([])
  const [completed, setCompleted] = useState(0)
  const [loading, setLoading] = useState(false)
  const { date, setDate, resetToToday } = useDate();
  const [showingSaved, setShowingSaved] = useState(false) // list came from this phone, not the server
  const [download, setDownload] = useState<DownloadProgress | null>(null)
  const [readyCount, setReadyCount] = useState(0)
  const [myDate, setMyDate] = useState( date )
  const {session} = useSession()
  const requestSeq = useRef(0) // ignore results from an older date pick

  // stops completed on this phone but not uploaded yet still show as completed
  const withLocalStatus = async (stops: any[]) => {
    const unsynced = new Map(
      (await getStops()).filter((s) => s.synced === false).map((s) => [String(s.stopID), s])
    )
    return stops.map((s) => unsynced.has(String(s.stopID)) ? { ...s, status: unsynced.get(String(s.stopID)).status } : s)
  }

  const countReady = async (stops: any[], forDate: string) => {
    const ready = await getOfflineReady()
    setReadyCount(stops.filter((s) => ready[String(s.stopID)]?.date === forDate).length)
  }

  const startDownload = (forDate: string, stops: any[]) => {
    if (!stops.length || !navigator.onLine) return
    downloadDay(forDate, stops, (p) => {
      setDownload(p)
      if (!p.running) countReady(stops, forDate)
    })
  }

  // Load stops and bins for a date
  const handleDateChange = async (isoDate: string) => {
    const dateToUse = isoDate || myDate
    const seq = ++requestSeq.current
    setDate(dateToUse)
    setMyDate(dateToUse)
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
      if (seq === requestSeq.current) setLoading(false);
    }
  }

  useEffect(()=>{
      let total_completed = list.reduce(
          (count, item) => count + (item.status === "COMPLETED" ? 1 : 0),
          0
      );
      setCompleted(total_completed);
    }, [list])

  // Load current day's stops on initial render.
  // (This used to also clear all local data on every open, which deleted
  // reports and changes that hadn't uploaded yet.)
  useEffect(() => {
    handleDateChange(myDate)
  }, [])

  return (
    <div className="min-h-screen bg-white text-gray-900 flex flex-col pt-15">
      <DateProvider>
        {/* HEADER SECTION */}
        <div className="flex flex-row justify-between py-2 px-10 border-b border-gray-200 bg-gray-50 sticky top-0 z-10 gap-10">
          <DatePicker 
            value={myDate} 
            onSelected={handleDateChange} />

          <div className={`w-15 px-2 pt-2 
            font-semibold text-center ${completed == list.length ? 'text-green-800  border border-green-800': 'text-red-800  border border-red-800'}  
            rounded-lg`}>
            {completed}/{list.length}
          </div>
        </div>

        {showingSaved && !loading && (
          <div className="border-b border-amber-300 bg-amber-50 px-4 py-2 text-center text-xs font-medium text-amber-800">
            No connection - showing stops saved on this phone
          </div>
        )}

        {list.length > 0 && (
          download?.running ? (
            <div className="border-b border-sky-200 bg-sky-50 px-4 py-2 text-xs text-sky-900">
              <div className="flex justify-between font-medium">
                <span>Saving stops for offline use…</span>
                <span>{download.done + download.failed} of {download.total}</span>
              </div>
              <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-sky-100">
                <div
                  className="h-full rounded-full bg-sky-600 transition-all"
                  style={{ width: `${Math.round(((download.done + download.failed) / Math.max(1, download.total)) * 100)}%` }}
                />
              </div>
            </div>
          ) : (
            <div className={`flex items-center justify-between border-b px-4 py-2 text-xs font-medium ${
              readyCount >= list.length ? 'border-green-200 bg-green-50 text-green-800' : 'border-amber-200 bg-amber-50 text-amber-800'
            }`}>
              <span>
                {readyCount >= list.length
                  ? `All ${list.length} stops ready offline`
                  : `${readyCount} of ${list.length} stops ready offline`}
              </span>
              {readyCount < list.length && (
                <button
                  onClick={() => startDownload(myDate, list)}
                  className="rounded-md bg-amber-600 px-2 py-1 text-white"
                >
                  {download?.failed ? 'Retry' : 'Download'}
                </button>
              )}
            </div>
          )
        )}

        {/* BINS COMPONENT */}
        <div className="border-b border-gray-200">
          <Bins list={bins} />
        </div>

        {/* LIST SECTION */}
        <div className=" flex-1 max-h-200 overflow-y-scroll p-0 space-y-0 bg-white pb-500">
        	{
        		loading ? 
        			<div className = "pt-15"> 
        				<p className = "text-slate-500 font-bold text-center "> Loading Stops </p>
        				<WaterLoader />
        			</div>
        		: 
        		<>
        			{
  		          list.length ?
  		            <ListSorted  
  		              stops={list}
  		              reloadList={() => handleDateChange(myDate)}
                    onSelectStop = {onSelectStop}
  		            />
  		          :
  		            <div className = "p-10 rounded-xl shadow">
  		              <p className = "text-slate-500 font-bold text-center ">No Stops To Show </p>
  		            </div>
  		        }
        		</>
        	}
        </div>
      </DateProvider>
    </div>

  )
}
