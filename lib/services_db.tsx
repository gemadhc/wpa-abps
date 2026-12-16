import { getDB, clearSyncedRecords } from "./db.tsx"
import { enqueueInTx, notifyOutboxChanged } from "./outbox"

export async function getServices(id) {
	try{
		const db = await getDB()
  		let item = await db.get('services', id)
  		return item
	}catch(err){
		console.log("err", err)
		return err
	}
}

export async function getAllServices(){
	try{
		const db = await getDB()
  		let items = await db.getAll('services')
  		if(items.length == 0 ){
  			return null
  		}else{
  			return items
  		}

	}catch(err){
		console.log("err", err)
		return err
	}
}

/** Clears cached services, keeping any with changes not yet uploaded. */
export async function deleteAllServices(){
  try {
    await clearSyncedRecords('services')
  } catch (err) {
    console.error("deleteAllServices error:", err)
  }
}


export async function updateService(updates){
	const db = await getDB()
	const myitem = await db.get('services', updates.stopID )
	if (!myitem) return
	const updated = { ...updates, synced: false }
	await db.put('services', updated)
}

/**
 * Show an edited serial number / location / test result in the stop's assembly list.
 * Display only: the assembly and report saves carry the real data, so this
 * no longer marks the services as unsynced (the old sync then re-sent every
 * service on the stop as "not ready").
 */
export async function updateServiceAssembly(updates) {
	const db = await getDB();
	const tx = db.transaction('services', 'readwrite')
	// no stop (report opened by its own link): nothing to update on a stop's list
	const myitem = updates.stopID == null ? null : await tx.store.get(updates.stopID);

	if (!myitem || !Array.isArray(myitem.list)) { await tx.done; return; }

	let found = false;
	const updatedList = myitem.list.map(item => {
		if (Number(item.testReportID) === Number(updates.reportID)) {
			found = true;
			return {
				...item,
				state: "Edited",
				location: updates.location,
				serial_number: updates.serial_number,
				// the list shows Passed / Failed from these
				initialTest_pass: updates.initialTest_pass,
				initialTest_fail: updates.initialTest_fail,
			};
		}
		return item;
	});

	if (!found) {
		console.warn("No matching reportID found:", updates.reportID);
		await tx.done
		return;
	}

	await tx.store.put({ ...myitem, list: updatedList });
	await tx.done
}

/**
 * Cache a stop's services from the server. Keeps the local list if it has
 * ready/not-ready changes not yet uploaded. Returns what is stored.
 */
export async function createItem(list, stopID) {
	try{
		const db = await getDB()
		const tx = db.transaction('services', 'readwrite')
		const existing = await tx.store.get(stopID)
		if (existing && existing.synced === false) {
			await tx.done
			return existing
		}
		const rec = { stopID, list, synced: true }
		await tx.store.put(rec)
		await tx.done
		return rec
	}catch(err){
		console.log(err)
	}
}

// Set ready / not ready on some services of a stop, locally + queued.
async function setReadiness(stopID, isReady, reason, onlyServiceID?) {
	const key = Number(stopID)
	const db = await getDB()
	const tx = db.transaction(['services', 'outbox'], 'readwrite')
	const myitem = await tx.objectStore('services').get(key)
	if (!myitem || !Array.isArray(myitem.list)) {
		await tx.done
		console.warn("No cached services for stop", stopID)
		return
	}

	const changed = []
	const updatedList = myitem.list.map((item) => {
		if (onlyServiceID !== undefined && item.serviceID !== onlyServiceID) return item
		changed.push(item.serviceID)
		return { ...item, reason, ready: isReady }
	})
	if (changed.length === 0) {
		await tx.done
		console.warn("No matching service found:", onlyServiceID)
		return
	}

	await tx.objectStore('services').put({ ...myitem, list: updatedList, synced: false })
	for (const serviceID of changed) {
		await enqueueInTx(tx, {
			type: 'SERVICE_STATUS',
			key: `service:${serviceID}`,
			recordKey: `services:${key}`,
			stopID: key,
			payload: { stopID: key, serviceID, ready: isReady, reason },
		})
	}
	await tx.done
	notifyOutboxChanged()
}

export async function markAll(stopID, isReady, reason){
	try {
		await setReadiness(stopID, isReady, reason)
	} catch (err) {
		console.error("markAll error:", err)
	}
}


export async function serviceNotReady( stopID, serviceID, reason, isReady){
	try {
		await setReadiness(stopID, isReady, reason, serviceID)
	} catch (err) {
		console.error("serviceNotReady error:", err)
	}
}


export const getUnsyncedServices = async () => {
  const db = await getDB()
  const allItems = await db.getAll('services')
  return allItems.filter((item) => !item.synced)
}

export const markServiceAsSynced = async(id) => {
  const db = await getDB()
  const item = await db.get('services', id)
  if (!item) return
  item.synced = true
  await db.put('services', item)
}
