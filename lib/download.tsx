import { getDB, getMeta, setMeta } from './db'
import { getAllOps } from './outbox'
import { businessDate, shiftDate } from './dates'
import { cleanupOldDrafts } from './reportDrafts'

import { requestServices } from '../actions/stop'
import { requestBilling, requestInvoice, requestItems, requestQuickbooksID } from '../actions/invoice'
import { requestReport } from '../actions/report'
import { requestAssembly } from '../actions/assembly'

import { createItem as cacheBilling } from './billing_db'
import { createItem as cacheInvoice } from './invoice_db'
import { createItem as cacheServices } from './services_db'
import { createItem as cacheReport } from './reports_db'
import { createItem as cacheAssembly } from './assemblies_db'
import { addLineItems } from './lineitem_db'

// -------------------------------------------------------
// "Download the day": save everything a tester needs for each stop on the
// phone - billing, invoice, line items, services, and every service's test
// report and assembly - so the whole day works without signal.
//
// Always fetches fresh data; the cache writers keep any local copy that has
// changes not uploaded yet. A stop is marked ready only when all of its data
// was saved.
// -------------------------------------------------------

export type DownloadProgress = { done: number; total: number; failed: number; running: boolean }

const READY_KEY = 'offlineReady' // { [stopID]: { date, at } }
export const KEEP_DAYS = 3

export async function getOfflineReady(): Promise<Record<string, { date: string; at: number }>> {
  return (await getMeta(READY_KEY)) || {}
}

async function markStopReady(stopID, date) {
  const ready = await getOfflineReady()
  ready[String(stopID)] = { date, at: Date.now() }
  await setMeta(READY_KEY, ready)
}

async function downloadStop(stop) {
  const [, , , services] = await Promise.all([
    requestBilling(stop.invoiceID).then((bill) => cacheBilling({ ...bill, invoiceID: stop.invoiceID })),
    requestInvoice(stop.invoiceID).then(async (inv) => {
      await cacheInvoice(inv)
      // the customer's QuickBooks id enables taking payment (cash/check work offline)
      if (inv?.customerID) {
        const qb = await requestQuickbooksID(inv.customerID).catch(() => null)
        const id = qb?.Customer?.[0]?.quickbooksID
        if (id) await setMeta(`qbCustomer:${inv.customerID}`, id)
      }
    }),
    requestItems(stop.invoiceID).then((items) => addLineItems(items, stop.invoiceID)),
    requestServices(stop.stopID).then(async (list) => (await cacheServices(list, stop.stopID))?.list ?? list),
  ])

  await Promise.all(
    (services || []).flatMap((s) => [
      s.testReportID ? requestReport(s.testReportID).then((r) => cacheReport({ ...r }, s.testReportID)) : null,
      s.assemblyID ? requestAssembly(s.assemblyID).then((a) => cacheAssembly({ ...a }, s.assemblyID)) : null,
    ].filter(Boolean))
  )
}

let current: Promise<DownloadProgress> | null = null

/** Save every stop of a day for offline use. One download at a time. */
export function downloadDay(date: string, stops: any[], onProgress?: (p: DownloadProgress) => void) {
  if (current) return current
  current = (async () => {
    const progress: DownloadProgress = { done: 0, total: stops.length, failed: 0, running: true }
    onProgress?.({ ...progress })
    for (const stop of stops) {
      try {
        await downloadStop(stop)
        await markStopReady(stop.stopID, date)
        progress.done++
      } catch (err) {
        console.warn('Offline download failed for stop', stop.stopID, err)
        progress.failed++
      }
      onProgress?.({ ...progress })
    }
    progress.running = false
    onProgress?.({ ...progress })
    try {
      await cleanupOldDays()
    } catch (err) {
      console.warn('Cleanup of old offline data failed:', err)
    }
    return progress
  })().finally(() => { current = null })
  return current
}

// same Pacific-time "yyyy-MM-dd" as DateContext
const daysAgo = (n: number) => shiftDate(businessDate(), n)

/**
 * Remove saved days older than KEEP_DAYS. A stop and everything saved for it
 * is only removed if nothing of it is waiting to upload.
 */
export async function cleanupOldDays(keepDays = KEEP_DAYS) {
  const cutoff = daysAgo(keepDays)
  const db = await getDB()
  const queued = new Set((await getAllOps()).map((o) => o.recordKey).filter(Boolean))
  const isFree = (store: string, key: any, rec: any) => rec && rec.synced !== false && !queued.has(`${store}:${key}`)

  const ready = await getOfflineReady()
  const stops = await db.getAll('stoplist')
  for (const stop of stops) {
    // untagged stops come from the previous app version: treat them as old
    if (stop.dispatchDate && stop.dispatchDate >= cutoff) continue
    if (!isFree('stoplist', stop.stopID, stop)) continue

    const services = await db.get('services', stop.stopID)
    const tx = db.transaction(
      ['stoplist', 'invoices', 'billing_details', 'lineItems', 'services', 'reports', 'assemblyList'],
      'readwrite'
    )
    const del = async (store: string, key: any) => {
      if (key === undefined || key === null) return
      const rec = await tx.objectStore(store).get(key)
      if (isFree(store, key, rec)) await tx.objectStore(store).delete(key)
    }
    await del('invoices', stop.invoiceID)
    await del('billing_details', stop.invoiceID)
    await del('lineItems', stop.invoiceID)
    for (const s of services?.list || []) {
      await del('reports', s.testReportID)
      await del('assemblyList', s.assemblyID)
    }
    await del('services', stop.stopID)
    await tx.objectStore('stoplist').delete(stop.stopID)
    await tx.done
    delete ready[String(stop.stopID)]
  }
  await setMeta(READY_KEY, ready)

  // saved bin lists for old dates
  for (const m of await db.getAll('meta')) {
    const match = /^bins:(\d{4}-\d{2}-\d{2})$/.exec(m.key)
    if (match && match[1] < cutoff) await db.delete('meta', m.key)
  }

  // unsaved report entries nobody came back to
  await cleanupOldDrafts()
}
