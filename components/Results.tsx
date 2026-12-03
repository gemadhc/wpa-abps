'use client';
import { useEffect, useState } from 'react';
import { ReportProvider, useReport } from "../contexts/ReportContext";
import Assembly from './Assembly';
import Initial from './Initial';
import Final from './Final';
import { NumberPadProvider } from '../contexts/NumberPadContext';
import { useRouter } from 'next/navigation';

import { ArrowLeft, SaveAll } from 'lucide-react';

//import { updateReport  } from "../actions/report"
//import { updateAssembly } from "../actions/assembly"



import { updateReport } from "../lib/reports_db"
import { updateAssembly } from "../lib/assemblies_db"
import { updateServiceAssembly, } from "../lib/services_db"
import { runSync } from "../lib/sync"

// ---------------------------------------------------
// Internal Body Component (uses form context only)
// ---------------------------------------------------
function ResultsBody({ closeMe, reloadServices, stopID, onSelectStop }) {
  const [activeTab, setActiveTab] = useState('Device');
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const {formData, restoredAt, discardDraft, clearDraft} = useReport()
  const router = useRouter();

  // Save on the phone and go back. Uploading happens in the background (the
  // sync queue), so a weak signal no longer keeps the tester on this screen.
  const saveAll = async () => {
    if (saving) return
    setSaving(true)
    setSaveError('')
    // a copy: the form's state is never changed in place
    const data = { ...formData, serviceType: formData.state, stopID }
    try {
      await updateAssembly(data)
      await updateServiceAssembly(data)
      await updateReport(data)
    } catch (err: any) {
      console.error("Report save failed:", err)
      setSaveError(`Couldn't save this report on the phone${err?.message ? `: ${err.message}` : ''}. Your entries are kept — try again.`)
      setSaving(false)
      return
    }
    try {
      await clearDraft()
    } catch {
      // the report is saved; a leftover draft is only re-offered next time
    }
    runSync() // upload in the background
    setSaving(false)
    if (onSelectStop) onSelectStop(stopID)
    else closeMe?.()
  }

  return (
    <div className="flex flex-col w-screen h-full  bg-slate-500">
      <div className = "grid grid-cols-20 gap-2 px-10 py-8 bg-slate-800 text-white">
        <h2 className = "col-span-12" >Test Report</h2>
        <button
          disabled={saving}
          onClick={saveAll}
          className="col-span-8 flex items-center justify-center h-10  bg-green-700 text-white 
                     hover:bg-green-600 disabled:bg-gray-400 transition"
        >
          {saving ? (
            <span className="text-base font-medium">Saving...</span>
          ) : (
            <SaveAll className="w-6 h-6" />
          )}
        </button>
        
      </div>
      {saveError && (
        <div role="alert" className="bg-red-50 px-6 py-3 text-sm text-red-700">{saveError}</div>
      )}
      {restoredAt && (
        <div className="flex flex-wrap items-center justify-between gap-2 bg-amber-50 px-6 py-3 text-sm text-amber-900">
          <span>
            Unsaved entries restored (from {new Date(restoredAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}). Tap save to keep them.
          </span>
          <button
            type="button"
            onClick={() => discardDraft().catch(() => {})}
            className="rounded-md border border-amber-400 bg-white px-3 py-1 text-xs font-semibold"
          >
            Discard them
          </button>
        </div>
      )}
      {/* Tabs */}
      <div className="flex flex-row gap-0   border-b border-gray-200 w-full">
        {['Device', 'Initial', 'Repairs'].map((tabName) => (
          <button
            key={tabName}
            onClick={() => setActiveTab(tabName)}
            className={`px-3 py-2 w-full text-sm font-bold transition ${
              activeTab === tabName
                ? 'bg-slate-300 text-slate-700'
                : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
            }`}
          >
            {tabName}
          </button>
        ))}
      </div>

      {/* Scrollable tab content */}
      <div className="flex-1 overflow-y-auto pl-5 pr-10 no-scrollbar bg-slate-100 w-full pt-10">
        {activeTab === 'Device' && <Assembly />}
        {activeTab === 'Initial' && <Initial />}
        {activeTab === 'Repairs' && <Final /> }
      </div>
    </div>
  );
}

// ---------------------------------------------------
// Wrapper that pulls report/device from the context
// ---------------------------------------------------
function ResultsWithContexts({ closeMe, reloadServices, onSelectStop, stopID}) {
  return (
   
    <NumberPadProvider>
      <ResultsBody 
        closeMe={closeMe} 
        reloadServices = {reloadServices} 
        onSelectStop = {onSelectStop}
        stopID = { stopID }
      />
    </NumberPadProvider>
   
  );
}

// ---------------------------------------------------
// Main Export: Only ReportProvider receives props
// ---------------------------------------------------
export default function Results({ report, device=null, closeMe, reloadServices, stopID, onSelectStop }) {
  return (
    <ResultsWithContexts closeMe={closeMe}  reloadServices = {reloadServices} stopID = {stopID} onSelectStop = {onSelectStop} />
  );
}