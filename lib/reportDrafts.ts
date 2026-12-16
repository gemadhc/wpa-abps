import { getMeta, setMeta, deleteMeta, getDB } from './db'

// -------------------------------------------------------
// Unsaved test report entries ("drafts").
//
// What a tester types into a report lives in memory until they tap Save. If
// the phone reloads the app in between (a call, the camera, low memory, an
// update), it was lost. Drafts are written to the phone as they type and
// restored when the report is opened again; Save removes the draft.
// -------------------------------------------------------

export type ReportDraft = { data: Record<string, any>; savedAt: number }

const PREFIX = 'reportDraft:'
const keyFor = (reportID: string | number) => `${PREFIX}${reportID}`
// abandoned drafts are removed after this long
export const DRAFT_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000

export async function getReportDraft(reportID: string | number): Promise<ReportDraft | null> {
  if (reportID === undefined || reportID === null || reportID === '') return null
  const draft = await getMeta(keyFor(reportID))
  return draft?.data ? draft : null
}

export async function saveReportDraft(reportID: string | number, data: Record<string, any>) {
  if (reportID === undefined || reportID === null || reportID === '') return
  await setMeta(keyFor(reportID), { data, savedAt: Date.now() })
}

export async function clearReportDraft(reportID: string | number) {
  if (reportID === undefined || reportID === null || reportID === '') return
  await deleteMeta(keyFor(reportID))
}

/** Remove drafts nobody came back to. */
export async function cleanupOldDrafts(maxAgeMs = DRAFT_MAX_AGE_MS) {
  const db = await getDB()
  const cutoff = Date.now() - maxAgeMs
  for (const m of await db.getAll('meta')) {
    if (typeof m.key === 'string' && m.key.startsWith(PREFIX) && !(m.value?.savedAt >= cutoff)) {
      await db.delete('meta', m.key)
    }
  }
}
