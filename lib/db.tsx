import { openDB, IDBPDatabase } from 'idb'

export interface Item {
  id: number
  label: string
  action: string
  synced: boolean
}

// -------------------------------------------------------
// Local database
//
// v1: cached day data (stops, invoices, line items, services, reports, ...)
// v2: + outbox  (queued changes waiting to be sent to the server, in order)
//     + idMap   (temporary offline IDs -> real server IDs)
//     + meta    (small key/value flags, e.g. one-time migrations)
//
// Schema changes are numbered migrations. On open, every migration after the
// phone's current version runs in order, inside the upgrade transaction.
// Nothing is ever dropped implicitly.
//
// To change the schema: add MIGRATIONS[n + 1] and bump DB_VERSION to n + 1.
// Never edit a migration that has already shipped.
// -------------------------------------------------------
const DB_NAME = 'offline-db'

type Migration = (db: IDBPDatabase, tx: any, oldVersion: number) => void

const createCacheStore = (db: IDBPDatabase, name: string, keyPath: string) => {
  if (db.objectStoreNames.contains(name)) return
  const store = db.createObjectStore(name, { keyPath })
  store.createIndex('by-synced', 'synced')
}

const MIGRATIONS: Record<number, Migration> = {
  // v1: day data cached for offline use
  1: (db) => {
    createCacheStore(db, 'poplist', 'id')
    createCacheStore(db, 'billing_details', 'invoiceID')
    createCacheStore(db, 'invoices', 'id')
    createCacheStore(db, 'lineItems', 'invoiceID')
    createCacheStore(db, 'reports', 'reportID')
    createCacheStore(db, 'services', 'stopID')
    createCacheStore(db, 'stoplist', 'stopID')
    createCacheStore(db, 'assemblyList', 'assemblyID')
  },

  // v2: outbox (queued changes), idMap (temp -> server ids), meta (flags)
  2: (db, tx, oldVersion) => {
    if (!db.objectStoreNames.contains('outbox')) {
      const outbox = db.createObjectStore('outbox', { keyPath: 'seq', autoIncrement: true })
      outbox.createIndex('by-key', 'key')
      outbox.createIndex('by-status', 'status')
    }
    if (!db.objectStoreNames.contains('idMap')) db.createObjectStore('idMap', { keyPath: 'tempId' })
    if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' })

    // A brand-new install has no pre-outbox data to migrate (lib/sync.tsx
    // migrateLegacyUnsynced). Phones upgrading from v1 leave this unset, so
    // their unsynced v1 changes get queued once.
    if (oldVersion === 0) {
      tx.objectStore('meta').put({ key: 'legacyOutboxMigrated', value: true })
    }
  },
}

const DB_VERSION = Math.max(...Object.keys(MIGRATIONS).map(Number))

let dbPromise: Promise<IDBPDatabase> | null = null

export async function getDB() {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db, oldVersion, newVersion, transaction) {
        for (let v = oldVersion + 1; v <= (newVersion ?? DB_VERSION); v++) {
          MIGRATIONS[v]?.(db, transaction, oldVersion)
        }
      },
      // another tab is still on an older version: let it finish, then reload it
      blocked() {
        console.warn('Local database upgrade is waiting for other tabs of this app to close')
      },
      blocking() {
        dbPromise?.then((db) => db.close())
        dbPromise = null
        if (typeof window !== 'undefined') window.location.reload()
      },
    }).catch((err) => {
      dbPromise = null // allow a retry on the next call
      throw err
    })
  }
  return dbPromise
}

export async function getMeta(key: string) {
  const db = await getDB()
  return (await db.get('meta', key))?.value
}

export async function setMeta(key: string, value: any) {
  const db = await getDB()
  await db.put('meta', { key, value })
}

export async function deleteMeta(key: string) {
  const db = await getDB()
  await db.delete('meta', key)
}

export async function monitorMemory(){
  const quota = await navigator.storage.estimate();
  const usedMB = (quota.usage / 1024 / 1024).toFixed(2);
  const limitMB = (quota.quota / 1024 / 1024).toFixed(2);
  const percent = usedMB / limitMB;
  console.log(`Used: ${usedMB} MB / Total Limit: ${limitMB} MB, ${percent *100}%`);
}

export async function addPop(label) {
  const db = await getDB()
  const myitem: Item = {
    id: crypto.randomUUID(),
    label,
    synced: false,
  }
  await db.add('poplist', myitem )
  return myitem
}

export async function getPops() {
  const db = await getDB()
  return db.getAll('poplist')
}

export async function deletePop(id, action_to_send){
  const db = await getDB()
  const item = await db.get('poplist', id);
  item.action = action_to_send;
  item.synced = false;
  await db.put('poplist', item)
}


export async function getUnsyncedPopList(){
  const db = await getDB()
  const allItems = await db.getAll('poplist')
  return allItems.filter((item) => !item.synced)
}

export async function markAsSynced(id){
  const db = await getDB()
  const item = await db.get('poplist', id)
  if (!item) return
  item.synced = true
  await db.put('poplist', item)
}

// -------------------------------------------------------
// Clear cached records that are safe to drop.
// A record is kept if it has unsynced changes (synced === false) or if any
// queued change in the outbox still points at it. Use this instead of
// deleting whole stores, so a tester's offline work is never wiped.
// -------------------------------------------------------
export async function clearSyncedRecords(storeName: string) {
  const db = await getDB()
  const pendingRecordKeys = new Set(
    (await db.getAll('outbox')).map((op) => op.recordKey).filter(Boolean)
  )
  const tx = db.transaction(storeName, 'readwrite')
  const store = tx.objectStore(storeName)
  const keyPath = store.keyPath as string
  let cursor = await store.openCursor()
  while (cursor) {
    const rec = cursor.value
    const recordKey = `${storeName}:${rec[keyPath]}`
    if (rec.synced !== false && !pendingRecordKeys.has(recordKey)) {
      await cursor.delete()
    }
    cursor = await cursor.continue()
  }
  await tx.done
}
