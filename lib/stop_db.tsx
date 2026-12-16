import { getDB, clearSyncedRecords } from "./db.tsx"
import { enqueueInTx, notifyOutboxChanged } from "./outbox"
import { businessDate } from "./dates"

export interface StopOffline {
    stopID: number
    startTime: string
    endTime: string
    accountId: number
    status: string
    contact: string
    phone: string
    requestor: string
    comment: string
    invoiceID: number
    isPlumbing: boolean
    tester_name: string
    addressID: number
    location_name: string
    street: string
    city: string
    state: string
    zipcode: string
    gate_code: string
    note: string
    action: string
    dispatchDate?: string   // the dispatch date this stop was downloaded for
  	synced: boolean
}

export async function getStops() {
  const db = await getDB()
  return db.getAll('stoplist')
}

/** Stops saved for a dispatch date - used to show the list when offline. */
export async function getStopsForDate(date: string) {
  const all = await getStops()
  return all.filter((s) => s.dispatchDate === date)
}

/**
 * Cache a stop from the server. Never overwrites a stop with unsynced local
 * changes (e.g. completed offline, not uploaded yet). Returns what is stored.
 */
export async function createStop(item, dispatchDate?: string) {
	try{
		const db = await getDB()
    const tx = db.transaction('stoplist', 'readwrite')
    const existing = await tx.store.get(item.stopID)
    if (existing && existing.synced === false) {
      if (dispatchDate && !existing.dispatchDate) {
        existing.dispatchDate = dispatchDate
        await tx.store.put(existing)
      }
      await tx.done
      return existing
    }
    const rec = { ...item, synced: true, dispatchDate: dispatchDate ?? existing?.dispatchDate }
    await tx.store.put(rec)
    await tx.done
    return rec
	}catch(err){
		console.error("createStop error:", err)
		return
	}
}

/** Complete a stop locally and queue the completion for the server. */
export async function updateStop(mystop){
	const db = await getDB()
  const tx = db.transaction(['stoplist', 'outbox'], 'readwrite')
	const existing = await tx.objectStore('stoplist').get(mystop.stopID)
	const updated = { ...(existing || {}), ...mystop, synced: false, status: 'COMPLETED' }
	await tx.objectStore('stoplist').put(updated)
  await enqueueInTx(tx, {
    type: 'STOP_COMPLETE',
    key: `stopComplete:${mystop.stopID}`,
    recordKey: `stoplist:${mystop.stopID}`,
    stopID: mystop.stopID,
    // the day it was completed here, even if it uploads later (invoice due date)
    payload: { stopID: mystop.stopID, completedOn: businessDate() },
  })
  await tx.done
  notifyOutboxChanged()
}

/** Clears cached stops, keeping any with changes not yet uploaded. */
export async function deleteAllStops(){
  try {
    await clearSyncedRecords('stoplist')
  } catch (err) {
    console.error("deleteAllStops error:", err)
  }
}

export const getUnsyncedStops = async () => {
  const db = await getDB()
  const allItems = await db.getAll('stoplist')
  return allItems.filter((item) => !item.synced)
}
export const markStopAsSynced = async(id) => {
  const db = await getDB()
  const item = await db.get('stoplist', id)
  if (!item) return
  item.synced = true
  await db.put('stoplist', item)
}

/** stopID for an invoice, from cached stops (tags queued changes by stop). */
export async function stopIdForInvoice(invoiceID) {
  const stops = await getStops()
  return stops.find((s) => String(s.invoiceID) === String(invoiceID))?.stopID
}
