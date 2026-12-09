import { getDB, getMeta, setMeta } from './db'
import { getAllOps, enqueue, isTempId, notifyOutboxChanged, OutboxOp } from './outbox'
import { syncRequest, SyncError, FIELD_API, OFFICE_API, QUICKBOOKS_API } from './syncFetch'

// -------------------------------------------------------
// Sync engine
//
// Sends queued changes (lib/outbox.tsx) to the server one at a time, oldest
// first, so they arrive in the order the tester made them (e.g. reports
// before the stop is completed).
//
//   - only one sync runs at a time, across tabs too (Web Locks)
//   - network error / timeout -> stop, retry later with backoff
//   - 401/403                 -> pause until the tester signs in again
//   - 5xx/408/429             -> stop (keeps order), retry with backoff,
//                                give up after MAX_TRANSIENT_ATTEMPTS
//   - other 4xx               -> park the op as "failed" and keep going
//   - a stop is not completed while any change for that stop has failed
//
// Each op's id is sent as an Idempotency-Key so a retry after a lost
// response doesn't create a second line item / assembly.
// -------------------------------------------------------

const MAX_TRANSIENT_ATTEMPTS = 8
const LOCK_NAME = 'abps-outbox-sync'

// ---------------- sync state (for the status indicator) ----------------

export type SyncState = {
  running: boolean
  authRequired: boolean
  lastSyncedAt: number | null
  lastError: string | null
}

let state: SyncState = { running: false, authRequired: false, lastSyncedAt: null, lastError: null }

const setState = (patch: Partial<SyncState>) => {
  state = { ...state, ...patch }
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('sync:state', { detail: state }))
}

export const getSyncState = () => state

// ---------------- local record helpers ----------------

const recordKeyOf = (op: OutboxOp) => op.recordKey

/** Mark the cached record synced once no queued op points at it anymore. */
async function markRecordSyncedIfIdle(recordKey?: string) {
  if (!recordKey) return
  const stillQueued = (await getAllOps()).some((o) => o.recordKey === recordKey)
  if (stillQueued) return

  const [storeName, ...rest] = recordKey.split(':')
  const rawKey = rest.join(':')
  const db = await getDB()
  const tx = db.transaction(storeName, 'readwrite')
  const store = tx.objectStore(storeName)
  // keys may be numbers (server ids) or strings (temp UUIDs); NaN is not a valid key
  const numeric = /^-?\d+(\.\d+)?$/.test(rawKey) ? Number(rawKey) : undefined
  const rec = (await store.get(rawKey)) ?? (numeric !== undefined ? await store.get(numeric) : undefined)
  if (rec) {
    rec.synced = true
    if (storeName === 'lineItems' && Array.isArray(rec.list)) {
      // nothing left to send for this invoice: clear the per-item flags
      rec.list = rec.list.filter((i: any) => i.action !== 'REMOVE').map((i: any) => ({ ...i, action: null }))
    }
    await store.put(rec)
  }
  await tx.done
}

async function resolveId(id: any) {
  if (!isTempId(id)) return id
  const db = await getDB()
  return (await db.get('idMap', id))?.serverId ?? id
}

async function getLocalLineItem(invoiceID: any, itemID: any) {
  const db = await getDB()
  const rec = (await db.get('lineItems', invoiceID)) ?? (await db.get('lineItems', Number(invoiceID)))
  return rec?.list?.find((i: any) => String(i.id) === String(itemID))
}

/** After a line item is created: remember temp -> real id everywhere. */
async function applyLineItemId(invoiceID: any, tempId: string, serverItem: any) {
  const serverId = serverItem.id
  const db = await getDB()
  const tx = db.transaction(['idMap', 'lineItems', 'outbox'], 'readwrite')
  await tx.objectStore('idMap').put({ tempId, serverId })

  const items = tx.objectStore('lineItems')
  const rec = (await items.get(invoiceID)) ?? (await items.get(Number(invoiceID)))
  if (rec?.list) {
    rec.list = rec.list.map((i: any) => (i.id === tempId ? { ...i, id: serverId } : i))
    await items.put(rec)
  }

  // later queued changes that still point at the temp id
  const outbox = tx.objectStore('outbox')
  let cursor = await outbox.openCursor()
  while (cursor) {
    const op = cursor.value
    if (op.payload?.id === tempId) {
      op.payload = { ...op.payload, id: serverId }
      op.key = op.key.replace(tempId, String(serverId))
      await cursor.update(op)
    }
    cursor = await cursor.continue()
  }
  await tx.done
}

async function saveOp(op: OutboxOp) {
  const db = await getDB()
  await db.put('outbox', op)
}

const stripLocal = ({ synced, action, isNew, ...rest }: any) => rest

// ---------------- handlers: one per op type ----------------

const handlers: Record<string, (op: OutboxOp) => Promise<void>> = {
  async ASSEMBLY_CREATE(op) {
    const { tempId, stopID, addressID } = op.payload
    await syncRequest(`${FIELD_API}/assembly`, {
      method: 'POST',
      body: { stopID, addressID },
      idempotencyKey: op.opId,
    })
    // The server creates assembly + report + service but only returns the
    // serviceID; the real assembly arrives with the stop's services list.
    const db = await getDB()
    await db.delete('assemblyList', tempId)
  },

  async ASSEMBLY_SAVE(op) {
    await syncRequest(`${FIELD_API}/assembly`, {
      method: 'PUT',
      body: { obj: stripLocal(op.payload.data) },
      idempotencyKey: op.opId,
    })
  },

  async REPORT_SAVE(op) {
    await syncRequest(`${FIELD_API}/report`, {
      method: 'PUT',
      body: { obj: stripLocal(op.payload.data) },
      idempotencyKey: op.opId,
    })
  },

  async SERVICE_STATUS(op) {
    const { serviceID, ready, reason } = op.payload
    if (ready) {
      await syncRequest(`${FIELD_API}/service/ready`, { method: 'PUT', body: { id: serviceID }, idempotencyKey: op.opId })
    } else {
      await syncRequest(`${FIELD_API}/service/not-ready`, {
        method: 'PUT',
        body: { id: serviceID, reason: reason ?? '' },
        idempotencyKey: op.opId,
      })
    }
  },

  async LINE_ITEM_CREATE(op) {
    const { tempId, invoiceID } = op.payload
    const created = await syncRequest(`${OFFICE_API}/lineitems`, {
      method: 'POST',
      body: { invoiceID },
      idempotencyKey: op.opId,
    })
    const row = Array.isArray(created?.LineItem) ? created.LineItem[0] : created?.LineItem
    if (!row?.id) throw new SyncError('permanent', 'Server did not return the new line item')

    await applyLineItemId(invoiceID, tempId, row)

    // The server creates a default item; turn this op into an update that
    // sends what the tester entered. Saved first, so a retry updates the
    // item that now exists instead of creating another one.
    op.type = 'LINE_ITEM_UPDATE'
    op.key = `lineItem:${row.id}`
    op.payload = { ...op.payload, id: row.id }
    op.opId = crypto.randomUUID()
    await saveOp(op)
    await handlers.LINE_ITEM_UPDATE(op)
  },

  async LINE_ITEM_UPDATE(op) {
    const { invoiceID } = op.payload
    const id = await resolveId(op.payload.id)
    if (isTempId(id)) throw new SyncError('permanent', 'This line item was never created on the server')

    const local = await getLocalLineItem(invoiceID, id)
    const data = stripLocal({ ...(op.payload.data || {}), ...(local || {}), id })
    await syncRequest(`${OFFICE_API}/lineitems`, { method: 'PUT', body: { id, obj: data }, idempotencyKey: op.opId })
  },

  async LINE_ITEM_REMOVE(op) {
    const { invoiceID } = op.payload
    const id = await resolveId(op.payload.id)
    if (!isTempId(id)) {
      await syncRequest(`${OFFICE_API}/lineitems`, { method: 'DELETE', body: { id }, idempotencyKey: op.opId })
    }
    // remove from the cached invoice either way (a never-created item just disappears)
    const db = await getDB()
    const tx = db.transaction('lineItems', 'readwrite')
    const store = tx.objectStore('lineItems')
    const rec = (await store.get(invoiceID)) ?? (await store.get(Number(invoiceID)))
    if (rec?.list) {
      rec.list = rec.list.filter((i: any) => String(i.id) !== String(id) && i.id !== op.payload.id)
      await store.put(rec)
    }
    await tx.done
  },

  async INVOICE_STATUS(op) {
    const { invoiceID, status } = op.payload
    await syncRequest(`${OFFICE_API}/invoices/status`, {
      method: 'PUT',
      body: { id: invoiceID, newStatus: status },
      idempotencyKey: op.opId,
    })
  },

  // QuickBooks sales receipt for a payment, then flag the invoice as recorded
  // in QuickBooks. The op id is the receipt's requestid in QuickBooks, so a
  // retry after a lost answer returns the same receipt instead of a new one.
  async SALES_RECEIPT(op) {
    const p = op.payload
    if (!p.salesReceiptId) {
      const raw = await syncRequest(`${QUICKBOOKS_API}/salesreceipt/create`, {
        method: 'POST',
        body: p.body,
        idempotencyKey: op.opId,
      })
      const data = typeof raw === 'string' ? JSON.parse(raw) : raw // the API answers with a JSON string
      const receipt = data?.response?.SalesReceipt
      if (!receipt?.Id) throw new SyncError('transient', 'QuickBooks did not return the sales receipt')
      p.salesReceiptId = receipt.Id
      p.salesReceiptDocNumber = receipt.DocNumber ?? p.body?.DocNumber
      await saveOp(op) // the flag step below may fail: never create the receipt twice
    }
    await syncRequest(`${OFFICE_API}/invoices/inQuickbooks`, {
      method: 'POST',
      body: { docNum: p.salesReceiptDocNumber, quickbooksID: p.salesReceiptId, invoiceID: p.invoiceID, type: 'SALES RECEIPT' },
      idempotencyKey: `${op.opId}-flag`,
    })
  },

  async STOP_COMPLETE(op) {
    await syncRequest(`${FIELD_API}/stop/complete`, {
      method: 'PUT',
      body: { stopID: op.payload.stopID, completedOn: op.payload.completedOn },
      idempotencyKey: op.opId,
    })
  },
}

// ---------------- queue processing ----------------

let retryTimer: ReturnType<typeof setTimeout> | null = null
let inflightReset = false

function scheduleRetry(attempts: number) {
  if (retryTimer) clearTimeout(retryTimer)
  const delay = Math.min(5000 * 2 ** Math.max(0, attempts - 1), 5 * 60 * 1000) // 5s .. 5min
  retryTimer = setTimeout(() => { retryTimer = null; runSync() }, delay)
}

/** Ops left 'inflight' by a closed tab/app are retried (same Idempotency-Key). */
async function resetInflightOps() {
  if (inflightReset) return
  inflightReset = true
  const db = await getDB()
  for (const op of await db.getAll('outbox')) {
    if (op.status === 'inflight') {
      op.status = 'pending'
      await db.put('outbox', op)
    }
  }
}

async function processQueue() {
  await resetInflightOps()

  while (true) {
    const ops = await getAllOps()
    // a stop isn't completed while any change for that stop has failed
    const stopsWithFailures = new Set(
      ops.filter((o) => o.status === 'failed' && o.stopID != null).map((o) => String(o.stopID))
    )
    const next = ops.find(
      (o) =>
        o.status === 'pending' &&
        !(o.type === 'STOP_COMPLETE' && stopsWithFailures.has(String(o.stopID)))
    )
    if (!next) break

    next.status = 'inflight'
    next.updatedAt = Date.now()
    await saveOp(next)

    try {
      const handler = handlers[next.type]
      if (!handler) throw new SyncError('permanent', `Unknown change type ${next.type}`)
      await handler(next)

      const db = await getDB()
      await db.delete('outbox', next.seq!)
      setState({ authRequired: false, lastError: null, lastSyncedAt: Date.now() })
      // bookkeeping after a successful upload must never turn it into a "failed" op
      try {
        await markRecordSyncedIfIdle(recordKeyOf(next))
        await setMeta('lastSyncedAt', Date.now())
      } catch (bookkeepingErr) {
        console.error('Sync bookkeeping error (upload succeeded):', bookkeepingErr)
      }
    } catch (err: any) {
      const kind = err instanceof SyncError ? err.kind : 'permanent' // unexpected bug: park it, don't loop
      next.lastError = err?.message || String(err)
      next.updatedAt = Date.now()

      if (kind === 'network') {
        next.status = 'pending'
        await saveOp(next)
        setState({ lastError: 'Waiting for a connection' })
        scheduleRetry(1)
        break
      }
      if (kind === 'auth') {
        next.status = 'pending'
        await saveOp(next)
        setState({ authRequired: true, lastError: 'Sign in again to finish syncing' })
        break
      }
      if (kind === 'transient') {
        next.attempts += 1
        next.status = next.attempts >= MAX_TRANSIENT_ATTEMPTS ? 'failed' : 'pending'
        await saveOp(next)
        setState({ lastError: next.lastError })
        if (next.status === 'pending') {
          scheduleRetry(next.attempts)
          break // keep the order: don't skip ahead of this change
        }
        continue
      }
      // permanent
      next.status = 'failed'
      await saveOp(next)
      setState({ lastError: next.lastError })
    } finally {
      notifyOutboxChanged()
    }
  }
}

let running: Promise<void> | null = null
let rerun = false

/**
 * Send everything that is queued. Safe to call any time and from anywhere:
 * if a sync is already running, it runs once more afterwards and callers
 * wait for that.
 */
export function runSync(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve()
  if (running) {
    rerun = true
    return running
  }
  // eslint-disable-next-line prefer-const -- referenced inside its own initializer (after `await null`)
  let run!: Promise<void>
  run = (async () => {
    // Yield first: if this run finished synchronously (e.g. offline), its
    // `finally` would clear `running` before `running = run` below, leaving it
    // stuck on a finished promise and blocking every later sync.
    await null
    setState({ running: true })
    try {
      // queue data left by the previous app version before anything else,
      // even offline, so it can't mix with changes made in this version
      await migrateLegacyUnsynced()
      do {
        rerun = false
        if (navigator.onLine === false) break // definitely offline; 'online' event restarts
        const locks: any = (navigator as any).locks
        if (locks?.request) await locks.request(LOCK_NAME, () => processQueue())
        else await processQueue()
      } while (rerun)
    } catch (err) {
      console.error('Sync run failed:', err)
    } finally {
      setState({ running: false })
      if (running === run) running = null
    }
  })()
  running = run
  return run
}

// ---------------- failed changes: retry / discard ----------------

/** Try a failed change again. */
export async function retryChange(seq: number) {
  const db = await getDB()
  const op = await db.get('outbox', seq)
  if (!op) return
  op.status = 'pending'
  op.attempts = 0
  op.lastError = null
  op.updatedAt = Date.now()
  await db.put('outbox', op)
  notifyOutboxChanged()
  return runSync()
}

/**
 * Drop a failed change the tester decided not to send. The cached record is
 * marked synced once nothing else is queued for it, so it can refresh from
 * the server again.
 */
export async function discardChange(seq: number) {
  const db = await getDB()
  const op = await db.get('outbox', seq)
  if (!op) return
  await db.delete('outbox', seq)
  await markRecordSyncedIfIdle(op.recordKey)
  notifyOutboxChanged()
  return runSync() // e.g. a stop completion that was waiting on this change
}

// ---------------- one-time migration of pre-outbox data ----------------

/**
 * Phones running the previous version may hold changes marked synced:false
 * with no outbox ops. Queue them once, in dependency order, fixing the cases
 * the old sync got stuck on (edited/removed items that were never created).
 */
async function migrateLegacyUnsynced() {
  if (await getMeta('legacyOutboxMigrated')) return
  const db = await getDB()
  const stops = await db.getAll('stoplist')
  const stopForInvoice = (invoiceID: any) => stops.find((s: any) => String(s.invoiceID) === String(invoiceID))?.stopID

  for (const a of (await db.getAll('assemblyList')).filter((r: any) => r.synced === false)) {
    if (a.isNew) {
      await enqueue({ type: 'ASSEMBLY_CREATE', key: `assemblyCreate:${a.assemblyID}`, recordKey: `assemblyList:${a.assemblyID}`,
        stopID: a.stopID, payload: { tempId: a.assemblyID, stopID: a.stopID, addressID: a.addressID } })
    } else {
      await enqueue({ type: 'ASSEMBLY_SAVE', key: `assembly:${a.assemblyID}`, recordKey: `assemblyList:${a.assemblyID}`,
        stopID: a.stopID, payload: { assemblyID: a.assemblyID, data: a } })
    }
  }
  for (const r of (await db.getAll('reports')).filter((x: any) => x.synced === false)) {
    await enqueue({ type: 'REPORT_SAVE', key: `report:${r.reportID}`, recordKey: `reports:${r.reportID}`,
      stopID: r.stopID, payload: { reportID: r.reportID, data: r } })
  }
  for (const s of (await db.getAll('services')).filter((x: any) => x.synced === false)) {
    for (const item of s.list || []) {
      if (typeof item.ready !== 'boolean') continue // never explicitly set by the tester
      await enqueue({ type: 'SERVICE_STATUS', key: `service:${item.serviceID}`, recordKey: `services:${s.stopID}`,
        stopID: s.stopID, payload: { stopID: s.stopID, serviceID: item.serviceID, ready: item.ready, reason: item.reason } })
    }
  }
  for (const li of (await db.getAll('lineItems')).filter((x: any) => x.synced === false)) {
    const stopID = stopForInvoice(li.invoiceID)
    for (const item of li.list || []) {
      const base = { recordKey: `lineItems:${li.invoiceID}`, stopID }
      const temp = isTempId(item.id)
      if (item.action === 'NEW' || (item.action === 'EDIT' && temp)) {
        await enqueue({ ...base, type: 'LINE_ITEM_CREATE', key: `lineItemCreate:${item.id}`,
          payload: { tempId: item.id, invoiceID: li.invoiceID, data: item } })
      } else if (item.action === 'EDIT') {
        await enqueue({ ...base, type: 'LINE_ITEM_UPDATE', key: `lineItem:${item.id}`,
          payload: { id: item.id, invoiceID: li.invoiceID, data: item } })
      } else if (item.action === 'REMOVE' && !temp) {
        await enqueue({ ...base, type: 'LINE_ITEM_REMOVE', key: `lineItemRemove:${item.id}`,
          payload: { id: item.id, invoiceID: li.invoiceID } })
      }
    }
    if ((li.list || []).some((i: any) => i.action === 'REMOVE' && isTempId(i.id))) {
      // removed before it was ever created: nothing to send, just drop it
      li.list = li.list.filter((i: any) => !(i.action === 'REMOVE' && isTempId(i.id)))
      await db.put('lineItems', li)
    }
  }
  for (const inv of (await db.getAll('invoices')).filter((x: any) => x.synced === false)) {
    await enqueue({ type: 'INVOICE_STATUS', key: `invoiceStatus:${inv.id}`, recordKey: `invoices:${inv.id}`,
      stopID: stopForInvoice(inv.id), payload: { invoiceID: inv.id, status: inv.status } })
  }
  for (const s of stops.filter((x: any) => x.synced === false)) {
    await enqueue({ type: 'STOP_COMPLETE', key: `stopComplete:${s.stopID}`, recordKey: `stoplist:${s.stopID}`,
      stopID: s.stopID, payload: { stopID: s.stopID } })
  }
  await setMeta('legacyOutboxMigrated', true)
}

// ---------------- old entry points (kept so existing components work) ----------------
// Every component used to sync its own store in its own order; they all now
// run the one ordered queue.

export const syncItems = () => runSync()
export const syncStops = () => runSync()
export const syncInvoices = () => runSync()
export const syncLineItems = () => runSync()
export const syncServices = () => runSync()
export const syncReports = () => runSync()
export const syncAssemblies = () => runSync()
