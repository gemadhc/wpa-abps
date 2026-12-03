import { getDB, clearSyncedRecords } from "./db.tsx"
import { enqueueInTx, notifyOutboxChanged } from "./outbox"

export async function getReport(id) {
	try{
		const db = await getDB()
  		let item = await db.get('reports', id)
  		return item
	}catch(err){
		console.log("err", err)
		return err
	}

}

/**
 * Save a test report locally and queue it for the server.
 * (Previously a report that wasn't cached yet was silently not saved.)
 */
export async function updateReport(updates){
	const reportID = Number(updates.reportID)
	if (!reportID) {
		// used to return quietly: the save looked fine but nothing was saved
		throw new Error("This report has no report number, so it can't be saved")
	}
	const db = await getDB()
	const tx = db.transaction(['reports', 'outbox'], 'readwrite')
	const existing = await tx.objectStore('reports').get(reportID)
	const updated = { ...(existing || {}), ...updates, reportID, synced: false }
	await tx.objectStore('reports').put(updated)
	await enqueueInTx(tx, {
		type: 'REPORT_SAVE',
		key: `report:${reportID}`,
		recordKey: `reports:${reportID}`,
		stopID: updates.stopID,
		payload: { reportID, data: updates },
	})
	await tx.done
	notifyOutboxChanged()
}


/**
 * Cache a report from the server. Keeps the local copy if it has changes
 * not yet uploaded. Returns what is stored.
 */
export async function createItem(item, reportID) {
	try{
		const id = Number(reportID)
		const db = await getDB()
		const tx = db.transaction('reports', 'readwrite')
		const existing = await tx.store.get(id)
		if (existing && existing.synced === false) {
			await tx.done
			return existing
		}
		const rec = { ...item, reportID: id, synced: true }
		await tx.store.put(rec)
		await tx.done
		return rec
	}catch(err){
		console.log(err)
	}
}

/** Clears cached reports, keeping any with changes not yet uploaded. */
export async function deleteAllReports(){
  try {
    await clearSyncedRecords('reports')
  } catch (err) {
    console.error("deleteAllReports error:", err)
  }
}

export const getUnsyncedReports = async () => {
  const db = await getDB()
  const allItems = await db.getAll('reports')
  return allItems.filter((item) => !item.synced)
}

export const  markReportAsSynced = async(id) => {
  const db = await getDB()
  const item = await db.get('reports', id)
  if (!item) return
  item.synced = true
  await db.put('reports', item)
}
