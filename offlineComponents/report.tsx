'use client'

import { useState, useEffect } from 'react'
import { ChevronLeft } from 'lucide-react'
import Results from "@/components/Results"
import { Button, ReportLoading } from "@/components/ui"
import { useView } from "@/contexts/ViewContext"

import { requestAssembly } from "@/actions/assembly";
import { requestReport } from "@/actions/report";

import { getReport, createItem as createReport } from "@/lib/reports_db"
import { getAssembly, createItem as createAssemblyItem } from "@/lib/assemblies_db"

import { ReportProvider } from "@/contexts/ReportContext";

type Props = {
  reportID: string | number
  deviceID: string | number
  stopID?: string | number
  onSelectStop?: (id: string | number) => void
}

export default function ClientComponent({ reportID, deviceID, stopID }: Props) {
  const [initialReport, setInitialReport] = useState(null);
  const [initialDevice, setInitialDevice] = useState(null);
  const [unavailable, setUnavailable] = useState(false); // not on this phone and no signal
  const { goBack } = useView();

  useEffect(() => {
    const loadReport = async () => {
      const cached = await getReport(reportID);
      if (cached) return cached;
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

    if (!reportID || !deviceID) return; // shown as unavailable below
    Promise.all([loadReport(), loadDevice()])
      .then(([report, device]) => {
        if (!report || !device) return setUnavailable(true);
        setInitialReport(report);
        setInitialDevice(device);
      })
      .catch((err) => {
        // e.g. signal dropped mid-request
        console.warn("Report unavailable:", err)
        setUnavailable(true)
      });
  }, [reportID, deviceID]);

  if (initialReport && initialDevice) {
    return (
      <ReportProvider initialReport={initialReport} initialDevice={initialDevice}>
        <Results stopID={stopID} />
      </ReportProvider>
    );
  }

  // loading: the same placeholder the report shows while it opens its draft
  if (!unavailable && reportID && deviceID) return <ReportLoading onBack={goBack} />

  return (
    <div className="min-h-[100dvh] bg-slate-100 text-slate-900">
      <div className="bg-slate-800 pt-safe text-white">
        <button type="button" onClick={goBack} className="flex min-h-12 items-center gap-1 px-3 font-semibold">
          <ChevronLeft className="h-6 w-6" aria-hidden /> Back
        </button>
      </div>
      {(
        <div className="flex flex-col items-center gap-4 px-6 pt-16 text-center">
          <h2 className="text-lg font-semibold">This report isn&apos;t saved on this phone</h2>
          <p className="text-sm text-slate-700">
            Connect to the internet to open it. Next time, open the stop list while
            online so the day&apos;s reports are saved for offline use.
          </p>
          <Button size="lg" onClick={goBack}>Back</Button>
        </div>
      )}
    </div>
  );
}
