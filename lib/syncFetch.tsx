import { getFreshToken, getRefreshToken, refreshAccessToken, endSession } from './auth'
import { messageFromBody } from './api'

// -------------------------------------------------------
// Request helper for the sync engine.
// Unlike the actions/* helpers it keeps the HTTP status, so a failure can be
// classified, and it never waits forever on a request that doesn't answer.
// -------------------------------------------------------

export const FIELD_API = process.env.SERVER    // .../field
export const OFFICE_API = process.env.OFFICE   // .../backflow
export const QUICKBOOKS_API = process.env.QUICKBOOKS // .../quickbooks

const TIMEOUT_MS = 20000

export type SyncErrorKind =
  | 'network'    // offline / DNS / connection dropped / timed out  -> retry later
  | 'auth'       // 401/403 - login expired                          -> pause, ask to sign in
  | 'transient'  // 408/429/5xx                                       -> retry later (limited)
  | 'permanent'  // other 4xx - the server rejected this change       -> park as failed

export class SyncError extends Error {
  kind: SyncErrorKind
  status?: number
  constructor(kind: SyncErrorKind, message: string, status?: number) {
    super(message)
    this.kind = kind
    this.status = status
  }
}

type SyncRequestOptions = { method?: string; body?: any; idempotencyKey?: string }

export async function syncRequest(url: string, options: SyncRequestOptions = {}) {
  const token = await getFreshToken() // renewed first if it's about to expire
  if (!token) throw new SyncError('auth', 'Not signed in')
  try {
    return await send(url, options, token)
  } catch (err) {
    // login rejected: renew once with the refresh token and retry
    if (err instanceof SyncError && err.kind === 'auth' && getRefreshToken()) {
      const renewed = await refreshAccessToken(token)
      if (renewed && renewed !== token) return send(url, options, renewed)
    }
    // 401 with no way to renew: the session is over (403 = not allowed, still signed in)
    if (err instanceof SyncError && err.kind === 'auth' && err.status === 401 && !getRefreshToken()) {
      endSession()
    }
    throw err
  }
}

async function send(url: string, { method = 'GET', body, idempotencyKey }: SyncRequestOptions, token: string) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)

  let response: Response
  try {
    response = await fetch(url, {
      method,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'X-Client': 'field-app', // the API logs changes as "<name> (field app)"
        Authorization: `Bearer ${token}`,
        ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch (err: any) {
    throw new SyncError('network', err?.name === 'AbortError' ? 'Request timed out' : 'No connection')
  } finally {
    clearTimeout(timer)
  }

  let data: any = null
  try {
    data = await response.json()
  } catch {
    data = null // empty or non-JSON body (e.g. a proxy error page)
  }

  if (response.ok) return data

  const message = messageFromBody(data) || `Server responded ${response.status}`
  const s = response.status
  if (s === 401 || s === 403) throw new SyncError('auth', s === 403 ? message : 'Login expired', s)
  // 409 = the server is still processing an earlier attempt with this Idempotency-Key
  if (s === 408 || s === 409 || s === 429 || s >= 500) throw new SyncError('transient', message, s)
  throw new SyncError('permanent', message, s)
}
