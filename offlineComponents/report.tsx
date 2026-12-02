'use client'

import StopBody from '@/components/StopBody';
import { getStops } from '@/lib/stop_db';
import { useState, useEffect } from 'react'
import Results from "@/components/Results"
import WaterLoader from "@/components/WaterLoader"

import { requestAssembly, createAssembly } from "@/actions/assembly";
import { requestReport } from "@/actions/report";

import { getReport,  createItem as createReport } from "@/lib/reports_db"
import { getAssembly, createItem as createAssemblyItem } from "@/lib/assemblies_db"

import { ReportProvider } from "@/contexts/ReportContext";

export default  function ClientComponent({ reportID, deviceID, stopID,  onSelectStop }) {
	const [initialReport, setInitialReport] = useState(null); 	
	const [initialDevice, setInitialDevice] = useState(null);
	const [unavailable, setUnavailable] = useState(false); // not on this phone and no signal

  const loadReport = async () => {

    const cached = await getReport(reportID);
    if (cached) {
      return cached;
    }
    if (!navigator.onLine) return null;
    const report = await requestReport(reportID);
    createReport({ ...report }, reportID);
    return report;
  };

  const loadDevice = async () => {

    const cached = await getAssembly(deviceID);
    if (cached) return cached;
    if (!navigator.onLine) return null;
    const device = await requestAssembly(deviceID);
    createAssemblyItem({ ...device }, deviceID);
    return device;
    
  };

	const getter = async ()=>{
    try {
      const [report, device] = await Promise.all([loadReport(), loadDevice()])
      if (!report || !device) {
        setUnavailable(true)
        return
      }
      setInitialReport(report);
      setInitialDevice(device);
    } catch (err) {
      // e.g. signal dropped mid-request
      console.warn("Report unavailable:", err)
      setUnavailable(true)
    }
  }

	useEffect(()=>{
    if( reportID && deviceID ){
      getter()
    }
    
	}, [])

  return (
  	<div className = "text-black h-screen w-full bg-white ">	
      {
        initialReport && initialDevice ? 
          <ReportProvider initialReport={initialReport} initialDevice={initialDevice}>
            <Results 
              closeMe={() => setOpenResultsDialog(false)}
              reloadServices={() => reloadServices()}
              saving = { (bool) => setSaving(bool)}
              stopID = {stopID}
              onSelectStop = { onSelectStop }
            />
          </ReportProvider>
        : unavailable ?
          <div className="flex flex-col items-center gap-4 px-6 pt-40 text-center">
            <h2 className="text-lg font-semibold">This report isn't saved on this phone</h2>
            <p className="text-sm text-slate-600">
              Connect to the internet to open it. Next time, open the stop list while
              online so the day's reports are saved for offline use.
            </p>
            <button
              onClick={() => stopID ? onSelectStop?.(stopID) : window.location.assign('/')}
              className="rounded-xl bg-slate-800 px-6 py-3 font-semibold text-white"
            >
              Back
            </button>
          </div>
        :
          <div className="pt-50 text-center">
            <h2>Loading Report</h2>
            <WaterLoader />
          </div>
      }
  		
    </div>
  );
}