import { getDB, clearSyncedRecords } from "./db.tsx"
import { enqueueInTx, notifyOutboxChanged } from "./outbox"
import { stopIdForInvoice } from "./stop_db"

export async function getBilling(id) {
	try{
		const db = await getDB()
  		let item = await db.get('billing_details', id)
  		return item
	}catch(err){
		console.log("err", err)
		return err
	}

}

/** Clears cached invoices, keeping any with changes not yet uploaded. */
export async function deleteAllInvoices(){
  try {
    await clearSyncedRecords('invoices')
  } catch (err) {
    console.error("deleteAllInvoices error:", err)
  }
}

/**
 * Record a payment: the invoice is PAID on this phone and two uploads are
 * queued together (or neither): the PAID status, then the QuickBooks sales
 * receipt. Works offline; both upload when there's signal.
 * The receipt op has no stopID on purpose: a receipt problem is for the office
 * to sort out and must not hold up completing the stop.
 */
export async function recordPayment(invoiceID, receiptBody) {
	const stopID = await stopIdForInvoice(invoiceID)
	const db = await getDB()
	const tx = db.transaction(['invoices', 'outbox'], 'readwrite')
	const existing = await tx.objectStore('invoices').get(invoiceID)
	await tx.objectStore('invoices').put({ ...(existing || { id: invoiceID, invoiceID }), synced: false, status: "PAID" })
	await enqueueInTx(tx, {
		type: 'INVOICE_STATUS',
		key: `invoiceStatus:${invoiceID}`,
		recordKey: `invoices:${invoiceID}`,
		stopID,
		payload: { invoiceID, status: "PAID" },
	})
	const receiptOp = receiptBody
		? await enqueueInTx(tx, {
			type: 'SALES_RECEIPT',
			key: `salesReceipt:${invoiceID}`,
			payload: { invoiceID, body: receiptBody },
		})
		: null
	await tx.done
	notifyOutboxChanged()
	return receiptOp
}

/** Is this invoice's sales receipt still waiting to upload? */
export async function receiptPending(invoiceID) {
	const db = await getDB()
	const ops = await db.getAllFromIndex('outbox', 'by-key', `salesReceipt:${invoiceID}`)
	return ops.length > 0 ? ops[0] : null
}

/** Change an invoice's status locally and queue it for the server. */
export async function updateInvoiceStatus(invoiceID, newstatus) {
	if (invoiceID === undefined || invoiceID === null) return
	const stopID = await stopIdForInvoice(invoiceID)
	const db = await getDB()
	const tx = db.transaction(['invoices', 'outbox'], 'readwrite')
	const existing = await tx.objectStore('invoices').get(invoiceID)
	const updated = { ...(existing || { id: invoiceID, invoiceID }), synced: false, status: newstatus }
	await tx.objectStore('invoices').put(updated)
	await enqueueInTx(tx, {
		type: 'INVOICE_STATUS',
		key: `invoiceStatus:${invoiceID}`,
		recordKey: `invoices:${invoiceID}`,
		stopID,
		payload: { invoiceID, status: newstatus },
	})
	await tx.done
	notifyOutboxChanged()
}


export async function getInvoice(id) {
	try{
		const db = await getDB()
  		let item = await db.get('invoices', id)
  		return item
	}catch(err){
		console.log("err", err)
		return err
	}

}

/**
 * Cache an invoice from the server. Keeps the local copy if it has a status
 * change not yet uploaded. Returns what is stored.
 */
export async function createItem(item) {
	try{
		const db = await getDB()
		const tx = db.transaction('invoices', 'readwrite')
		const existing = await tx.store.get(item.id)
		if (existing && existing.synced === false) {
			await tx.done
			return existing
		}
		const rec = { ...item, invoiceID: item.id, synced: true }
		await tx.store.put(rec)
		await tx.done
		return rec
	}catch(err){
		console.log(err)
	}
}

export const getUnsyncedInvoices = async () => {
  const db = await getDB()
  const allItems = await db.getAll('invoices')
  return allItems.filter((item) => !item.synced)
}
export const markInvoiceAsSynced = async( id ) => {
  const db = await getDB()
  const item = await db.get('invoices', id)
  if (!item) return
  item.synced = true
  await db.put('invoices', item)
}
