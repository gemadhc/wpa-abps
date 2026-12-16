import { getDB, clearSyncedRecords } from "./db.tsx"

export async function getBilling(id) {
	try{
		const db = await getDB()
  		let item = db.get('billing_details', id)
  		return item
	}catch(err){
		console.log("err", err)
		return err
	}

}

// Billing details are read-only in the field app, so the cache can always be refreshed.
export async function createItem(item) {
	try{
		const db = await getDB()
  		return db.put('billing_details', { ...item, synced: true })
	}catch(err){
		console.log(err)
	}
}


export async function deleteAllBilling(){
  try {
    await clearSyncedRecords('billing_details')
  } catch (err) {
    console.error("deleteAllBilling error:", err)
  }
}
