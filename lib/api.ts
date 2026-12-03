import { authFetch } from './auth'
import { toast } from './toast'

// -------------------------------------------------------
// One way to call our API and one way to fail.
//
// The server answers every error as
//   HTTP <status>  { success: false, code, message }
// (v2_abps_erp_api/util/httpError.js). apiRequest() turns that - or a dropped
// connection / timeout - into an ApiError, so every screen can:
//
//   try { const data = await requestStop(id) }
//   catch (err) { setError(userMessage(err)) }   // or reportError(err) for a toast
//
// The sync engine (lib/syncFetch.tsx) reads errors the same way via
// messageFromBody(), and classifies them for retrying.
// -------------------------------------------------------

export type ApiErrorKind =
  | 'network'      // offline, DNS, connection dropped, timed out
  | 'auth'         // 401 - not signed in / sign-in expired / account inactive
  | 'forbidden'    // 403 - e.g. PASSWORD_SETUP_REQUIRED
  | 'not_found'    // 404
  | 'rejected'     // other 4xx - the server refused this input (message says why)
  | 'server'       // 5xx

export class ApiError extends Error {
  kind: ApiErrorKind
  status?: number
  code?: string
  data?: unknown
  constructor(kind: ApiErrorKind, message: string, opts: { status?: number; code?: string; data?: unknown } = {}) {
    super(message)
    this.name = 'ApiError'
    this.kind = kind
    this.status = opts.status
    this.code = opts.code
    this.data = opts.data
  }
}

export const kindFromStatus = (status: number): ApiErrorKind =>
  status === 401 ? 'auth'
  : status === 403 ? 'forbidden'
  : status === 404 ? 'not_found'
  : status >= 500 ? 'server'
  : 'rejected'

/** The human message in an error body, whatever its (old or new) shape. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- error bodies come in several legacy shapes
export function messageFromBody(data: any): string | undefined {
  if (!data) return undefined
  if (typeof data === 'string') {
    // some QuickBooks routes answer with a JSON string
    try { return messageFromBody(JSON.parse(data)) } catch { return undefined }
  }
  const m = data.message ?? data.error?.message ?? data.err?.message
  return typeof m === 'string' && m.trim() ? m : undefined
}

const DEFAULT_TIMEOUT_MS = 20000

type ApiRequestOptions = {
  method?: string
  body?: unknown              // sent as JSON
  headers?: Record<string, string>
  timeoutMs?: number
  /** message when the server gives none */
  fallback?: string
}

/**
 * Call our API with the login token (renewed when needed).
 * Resolves with the parsed JSON body; rejects with an ApiError.
 */
export async function apiRequest<T = unknown>(url: string, opts: ApiRequestOptions = {}): Promise<T> {
  const { method = 'GET', body, headers, timeoutMs = DEFAULT_TIMEOUT_MS, fallback = 'The request failed' } = opts
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  let res: Response
  try {
    res = await authFetch(url, {
      method,
      headers,
      signal: controller.signal,
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch (err) {
    const timedOut = (err as Error)?.name === 'AbortError'
    throw new ApiError('network', timedOut ? 'The server took too long to answer' : 'No connection to the server')
  } finally {
    clearTimeout(timer)
  }

  let data: unknown = null
  const text = await res.text().catch(() => '')
  if (text) {
    try { data = JSON.parse(text) } catch { data = null } // non-JSON (e.g. a proxy error page)
  }

  if (!res.ok) {
    const code = (data as { code?: string } | null)?.code
    throw new ApiError(kindFromStatus(res.status), messageFromBody(data) || fallback, { status: res.status, code, data })
  }
  return data as T
}

/** What to show a person for any error (ApiError or not). */
export function userMessage(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (err instanceof ApiError) {
    switch (err.kind) {
      case 'network':
        return `${err.message}. Check your connection and try again.`
      case 'auth':
        return err.code === 'ACCOUNT_INACTIVE' ? err.message : 'Your sign-in has expired. Please sign in again.'
      case 'server':
        return err.message || fallback
      default:
        return err.message || fallback
    }
  }
  if (err instanceof Error && err.message) return err.message
  return fallback
}

/** Log an error and show it in the app-wide toast. Safe to use as a .catch() handler. */
export function reportError(err: unknown, fallback?: string) {
  const message = userMessage(err, fallback)
  console.error(message, err)
  toast(message, 'error')
}
