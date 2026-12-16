import { getDB } from './db'

// -------------------------------------------------------
// Outbox: every change a tester makes is recorded here as an operation and
// sent to the server in order by lib/sync.tsx.
//
//   status: 'pending'  - waiting to be sent
//           'inflight' - being sent right now (reset to pending on app start)
//           'failed'   - the server rejected it; needs the tester's attention
//
// `key` identifies what the op changes (e.g. "report:123"). A newer change to
// the same thing replaces the older queued one instead of adding another.
// `recordKey` ("<store>:<id>") ties the op to the cached record it came from,
// so that record is never cleared or overwritten while the op is queued.
// -------------------------------------------------------

export type OpType =
  | 'ASSEMBLY_CREATE'
  | 'ASSEMBLY_SAVE'
  | 'REPORT_SAVE'
  | 'SERVICE_STATUS'
  | 'LINE_ITEM_CREATE'
  | 'LINE_ITEM_UPDATE'
  | 'LINE_ITEM_REMOVE'
  | 'INVOICE_STATUS'
  | 'SALES_RECEIPT'
  | 'STOP_COMPLETE'

export interface OutboxOp {
  seq?: number
  opId: string            // also sent as the Idempotency-Key header
  type: OpType
  key: string
  recordKey?: string
  stopID?: number | string
  payload: any
  status: 'pending' | 'inflight' | 'failed'
  attempts: number
  lastError?: string | null
  createdAt: number
  updatedAt: number
}

// IDs made up offline are UUIDs; server IDs are numbers
export const isTempId = (id: unknown) =>
  typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)

export function notifyOutboxChanged() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('outbox:changed'))
}

type NewOp = Pick<OutboxOp, 'type' | 'key' | 'payload'> & Partial<Pick<OutboxOp, 'recordKey' | 'stopID'>>

/**
 * Queue an op inside an existing readwrite transaction that includes 'outbox',
 * so the local change and its queued op are saved together (or not at all).
 * Call notifyOutboxChanged() after the transaction completes.
 */
export async function enqueueInTx(tx: any, op: NewOp) {
  const store = tx.objectStore('outbox')
  const now = Date.now()
  const sameKey: OutboxOp[] = await store.index('by-key').getAll(op.key)
  const existing = sameKey.find((o) => o.status === 'pending' || o.status === 'failed')

  if (existing) {
    // newer change supersedes the queued one (and gives a failed one a fresh try)
    existing.payload = { ...existing.payload, ...op.payload }
    existing.recordKey = op.recordKey ?? existing.recordKey
    existing.stopID = op.stopID ?? existing.stopID
    existing.status = 'pending'
    existing.attempts = 0
    existing.lastError = null
    existing.updatedAt = now
    await store.put(existing)
    return existing
  }

  const rec: OutboxOp = {
    opId: crypto.randomUUID(),
    status: 'pending',
    attempts: 0,
    lastError: null,
    createdAt: now,
    updatedAt: now,
    ...op,
  }
  rec.seq = await store.add(rec)
  return rec
}

/** Queue a single op in its own transaction. */
export async function enqueue(op: NewOp) {
  const db = await getDB()
  const tx = db.transaction('outbox', 'readwrite')
  const rec = await enqueueInTx(tx, op)
  await tx.done
  notifyOutboxChanged()
  return rec
}

/** Pending (not in-flight) op with this key, if any - for custom merging. */
export async function findPendingInTx(tx: any, key: string): Promise<OutboxOp | undefined> {
  const ops: OutboxOp[] = await tx.objectStore('outbox').index('by-key').getAll(key)
  return ops.find((o) => o.status === 'pending' || o.status === 'failed')
}

export async function getAllOps(): Promise<OutboxOp[]> {
  const db = await getDB()
  return db.getAll('outbox') // ordered by seq = order the changes were made
}

export async function getOutboxSummary() {
  const ops = await getAllOps()
  return {
    pending: ops.filter((o) => o.status !== 'failed').length,
    failed: ops.filter((o) => o.status === 'failed'),
  }
}

/**
 * Changes for this stop (or these cached records) still waiting to upload or
 * being uploaded. While any are, the server's copy is out of date: asking it
 * for the stop's assemblies / invoice would bring back the old values.
 * Parked (failed) changes don't count - they are shown in the sync panel.
 */
export async function hasUploadsPending(stopID: unknown, recordKeys: string[] = []) {
  const ops = await getAllOps()
  return ops.some(
    (o) =>
      o.status !== 'failed' &&
      ((stopID != null && o.stopID != null && String(o.stopID) === String(stopID)) ||
        (o.recordKey != null && recordKeys.includes(o.recordKey)))
  )
}

/** Ops still queued for a cached record (e.g. "lineItems:4521"). */
export async function hasQueuedOpsFor(recordKey: string) {
  const ops = await getAllOps()
  return ops.some((o) => o.recordKey === recordKey)
}

// Retry / discard of failed changes live in lib/sync.tsx (retryChange,
// discardChange) because discarding also has to update the cached record.
