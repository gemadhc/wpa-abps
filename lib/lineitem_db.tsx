import { getDB, clearSyncedRecords } from "./db.tsx"
import { enqueueInTx, findPendingInTx, notifyOutboxChanged, isTempId } from "./outbox"
import { stopIdForInvoice } from "./stop_db"

// Line items are cached per invoice: { invoiceID, list: [...items], synced }.
// Each item may carry action "NEW" | "EDIT" | "REMOVE" while a change to it is
// queued (the UI hides REMOVE items and leaves them out of totals).
//
// Every change below reads and writes the invoice's record inside ONE
// transaction together with its outbox op, so changes made at the same time
// can't overwrite each other, and a change is never saved without its op.

async function getRecord(store, invoiceID) {
	return (await store.get(invoiceID)) ?? (await store.get(Number(invoiceID)))
}

async function deleteQueuedOps(tx, key) {
	const store = tx.objectStore('outbox')
	const ops = await store.index('by-key').getAll(key)
	for (const op of ops) {
		if (op.status === 'pending' || op.status === 'failed') await store.delete(op.seq)
	}
}

async function anyQueuedFor(tx, recordKey) {
	const ops = await tx.objectStore('outbox').getAll()
	return ops.some((op) => op.recordKey === recordKey)
}

export async function getLineItem(id) {
	try{
		const db = await getDB()
  		let item = await db.get('lineItems', id)
  		return item
	}catch(err){
		return err
	}
}

export async function getLineItems(invoiceID) {
	try{
		const db = await getDB()
  		let item = await db.get('lineItems', invoiceID)
  		return item
	}catch(err){
		return err
	}
}

/** Clears cached line items, keeping invoices with changes not yet uploaded. */
export async function deleteAllLineItems(){
  try {
    await clearSyncedRecords('lineItems')
  } catch (err) {
    console.error("deleteAllLineItems error:", err)
  }
}

/**
 * Cache an invoice's line items from the server. Keeps the local list if it
 * has changes not yet uploaded. Returns what is stored.
 */
export async function addLineItems(items, invoiceID){
	try{
		const db = await getDB()
		const tx = db.transaction('lineItems', 'readwrite')
		const existing = await tx.store.get(invoiceID)
		if (existing && existing.synced === false) {
			await tx.done
			return existing
		}
		const rec = { invoiceID, list: items, synced: true }
		await tx.store.put(rec)
		await tx.done
		return rec
	}catch(err){
		console.error("addLineItems error:", err)
	}
}

/** Remove a line item. One that was never uploaded is simply dropped. */
export async function removeLineItem (itemID, invoiceID) {
	try{
		const stopID = await stopIdForInvoice(invoiceID)
		const db = await getDB()
		const tx = db.transaction(['lineItems', 'outbox'], 'readwrite')
		const items = tx.objectStore('lineItems')
		const myitem = await getRecord(items, invoiceID)
		if (!myitem?.list) { await tx.done; return }
		const recordKey = `lineItems:${myitem.invoiceID}`

		const pendingCreate = isTempId(itemID) ? await findPendingInTx(tx, `lineItemCreate:${itemID}`) : undefined
		if (pendingCreate) {
			// never reached the server: forget it entirely
			await deleteQueuedOps(tx, `lineItemCreate:${itemID}`)
			await deleteQueuedOps(tx, `lineItem:${itemID}`)
			myitem.list = myitem.list.filter((i) => i.id !== itemID)
			if (!(await anyQueuedFor(tx, recordKey))) myitem.synced = true
			await items.put(myitem)
		} else {
			myitem.list = myitem.list.map((i) => (i.id == itemID ? { ...i, action: "REMOVE" } : i))
			myitem.synced = false
			await items.put(myitem)
			await deleteQueuedOps(tx, `lineItem:${itemID}`) // no point updating it first
			await enqueueInTx(tx, {
				type: 'LINE_ITEM_REMOVE',
				key: `lineItemRemove:${itemID}`,
				recordKey,
				stopID,
				payload: { id: itemID, invoiceID: myitem.invoiceID },
			})
		}
		await tx.done
		notifyOutboxChanged()
	}catch(err){
		console.error("removeLineItem error:", err)
	}
}

/** Remove an item from the cached list only (no server change). */
export async function removeFromLocal(invoiceID, itemID) {
	const db = await getDB();
	const tx = db.transaction('lineItems', 'readwrite')
	const myitem = await getRecord(tx.store, invoiceID);
	if (myitem?.list) {
		myitem.list = myitem.list.filter((item) => item.id !== itemID);
		await tx.store.put(myitem);
	}
	await tx.done
}

/** Add a default "Backflow Inspection" line item (created on the server when it syncs). */
export async function createLineItem(invoiceID){
	try{
		const stopID = await stopIdForInvoice(invoiceID)
		const db = await getDB()
		const tx = db.transaction(['lineItems', 'outbox'], 'readwrite')
		const items = tx.objectStore('lineItems')
		const myitem = (await getRecord(items, invoiceID)) || { invoiceID, list: [] }

		const obj = {
			action: "NEW",
			amount: 65.0,
			description: '',
			quantity: 1,
			unitPriceDefined: 65.0,
			invoiceID,
			item: "Backflow Inspection",
			qb_id: "221",
			sku: 200,
			taxable: false,
			id: crypto.randomUUID(),
		}
		myitem.list = [...(myitem.list || []), obj]
		myitem.synced = false
		await items.put(myitem)
		await enqueueInTx(tx, {
			type: 'LINE_ITEM_CREATE',
			key: `lineItemCreate:${obj.id}`,
			recordKey: `lineItems:${myitem.invoiceID}`,
			stopID,
			payload: { tempId: obj.id, invoiceID: myitem.invoiceID, data: obj },
		})
		await tx.done
		notifyOutboxChanged()
		return obj
	}catch(err){
		console.error("createLineItem error:", err)
	}
}

/** Edit a line item locally and queue the change. */
export async function updateLineItem(invoiceID, updates){
	try{
		const stopID = await stopIdForInvoice(invoiceID)
		const db = await getDB()
		const tx = db.transaction(['lineItems', 'outbox'], 'readwrite')
		const items = tx.objectStore('lineItems')
		const myitem = await getRecord(items, invoiceID)
		if (!myitem?.list) { await tx.done; return }
		const recordKey = `lineItems:${myitem.invoiceID}`

		// not uploaded yet? fold the edit into its pending create
		const pendingCreate = isTempId(updates.id) ? await findPendingInTx(tx, `lineItemCreate:${updates.id}`) : undefined

		let edited
		myitem.list = myitem.list.map((item) => {
			if (item.id !== updates.id) return item
			edited = { ...item, ...updates, action: pendingCreate ? "NEW" : "EDIT" }
			return edited
		})
		if (!edited) { await tx.done; return }
		myitem.synced = false
		await items.put(myitem)

		if (pendingCreate) {
			pendingCreate.payload = { ...pendingCreate.payload, data: edited }
			pendingCreate.updatedAt = Date.now()
			await tx.objectStore('outbox').put(pendingCreate)
		} else {
			await enqueueInTx(tx, {
				type: 'LINE_ITEM_UPDATE',
				key: `lineItem:${updates.id}`,
				recordKey,
				stopID,
				payload: { id: updates.id, invoiceID: myitem.invoiceID, data: edited },
			})
		}
		await tx.done
		notifyOutboxChanged()
	}catch(err){
		console.error("updateLineItem error:", err)
	}
}

// Kept for compatibility; temp -> server id mapping now happens in lib/sync.tsx.
export async function updateLineItemID(invoiceID, updates){
	const db = await getDB()
	const tx = db.transaction('lineItems', 'readwrite')
	const myitem = await getRecord(tx.store, invoiceID)
	if (myitem?.list) {
		myitem.list = myitem.list.map((item) => (item.id === updates.oldID ? { ...item, ...updates } : item))
		await tx.store.put(myitem)
	}
	await tx.done
}

export const getUnsyncedLineItems = async () => {
  const db = await getDB()
  const allItems = await db.getAll('lineItems')
  return allItems.filter((item) => !item.synced)
}

export const  markLineItemAsSynced = async(id) => {
  const db = await getDB()
  const item = await db.get('lineItems', id)
  if (!item) return
  item.list = item.list.map((i) => ({ ...i, action: null }))
  item.synced = true
  await db.put('lineItems', item)
}
