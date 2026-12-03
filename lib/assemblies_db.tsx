import { getDB, clearSyncedRecords } from "./db.tsx"
import { enqueueInTx, notifyOutboxChanged } from "./outbox"

export async function getAssembly(id) {
	try{
		const db = await getDB()
  		let item = await db.get('assemblyList', id)
  		return item
	}catch(err){
		console.log("err", err)
		return err
	}

}

/**
 * Save assembly details locally and queue them for the server.
 * The store is keyed by `assemblyID`; report forms carry it as `assembly_id`.
 */
export async function updateAssembly(updates){
	const assemblyID = updates.assemblyID ?? updates.assembly_id
	if (assemblyID === undefined || assemblyID === null) {
		// used to return quietly: the save looked fine but nothing was saved
		throw new Error("This assembly has no id, so it can't be saved")
	}
	const db = await getDB()
	const tx = db.transaction(['assemblyList', 'outbox'], 'readwrite')
	const existing = await tx.objectStore('assemblyList').get(assemblyID)
	const updated = { ...(existing || {}), ...updates, assemblyID, synced: false }
	await tx.objectStore('assemblyList').put(updated)
	await enqueueInTx(tx, {
		type: 'ASSEMBLY_SAVE',
		key: `assembly:${assemblyID}`,
		recordKey: `assemblyList:${assemblyID}`,
		stopID: updates.stopID,
		payload: { assemblyID, data: updates },
	})
	await tx.done
	notifyOutboxChanged()
}

/** Add a new assembly to a stop (created on the server when it syncs). */
export async function addAssembly(addressID, stopID){
	try{
		const db = await getDB()
		const tempId = crypto.randomUUID()
		const tx = db.transaction(['assemblyList', 'outbox'], 'readwrite')
		await tx.objectStore('assemblyList').put({ assemblyID: tempId, isNew: true, stopID, addressID, synced: false })
		await enqueueInTx(tx, {
			type: 'ASSEMBLY_CREATE',
			key: `assemblyCreate:${tempId}`,
			recordKey: `assemblyList:${tempId}`,
			stopID,
			payload: { tempId, stopID, addressID },
		})
		await tx.done
		notifyOutboxChanged()
		return tempId
	}catch(err){
		console.log(err)
	}
}


/** Assemblies added on this phone for a stop that haven't been created on the server yet. */
export async function getPendingAssemblies(stopID) {
	const db = await getDB()
	const all = await db.getAll('assemblyList')
	return all
		.filter((a) => a.isNew && String(a.stopID) === String(stopID))
		.map((a) => ({ assemblyID: a.assemblyID, serviceID: a.assemblyID, pending: true }))
}

/**
 * Cache an assembly from the server. Keeps the local copy if it has changes
 * not yet uploaded. Returns what is stored.
 */
export async function createItem(item, assemblyID ) {
	try{
		const id = Number(assemblyID)
		const db = await getDB()
		const tx = db.transaction('assemblyList', 'readwrite')
		const existing = await tx.store.get(id)
		if (existing && existing.synced === false) {
			await tx.done
			return existing
		}
		const rec = { ...item, assemblyID: id, synced: true }
		await tx.store.put(rec)
		await tx.done
		return rec
	}catch(err){
		console.log(err)
	}
}

/** Clears cached assemblies, keeping any with changes not yet uploaded. */
export async function deleteAllAssemblies(){
  try {
    await clearSyncedRecords('assemblyList')
  } catch (err) {
    console.error("deleteAllAssemblies error:", err)
  }
}

export const getUnsyncedAssemblies = async () => {
  const db = await getDB()
  const allItems = await db.getAll('assemblyList')
  return allItems.filter((item) => !item.synced)
}

export const  markAssemblyAsSynced = async(id) => {
  const db = await getDB()
  const item = await db.get('assemblyList', id)
  if (!item) return
  item.synced = true
  await db.put('assemblyList', item)
}
