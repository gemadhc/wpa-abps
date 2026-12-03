// -------------------------------------------------------
// Login tokens for the field app.
//
// The access token (jwtToken) lasts 1 hour. With a refresh token (issued at
// login, valid 30 days, rotated on every use) the app renews the access token
// by itself, so testers aren't asked to sign in every hour or after a day
// offline. Every API call goes through authFetch():
//   - renews the access token first if it expires within 2 minutes
//   - on a 401, renews once and retries
//   - one refresh at a time, across tabs too (Web Locks); a tab that waited
//     re-reads the token another tab just stored instead of refreshing again
// If renewing isn't possible (no refresh token, revoked, expired) the request
// just fails as before and the app asks the tester to sign in.
// -------------------------------------------------------

const OFFICE = process.env.OFFICE
const RENEW_BEFORE_MS = 2 * 60 * 1000
const REFRESH_TIMEOUT_MS = 15000

const ls = () => (typeof localStorage === 'undefined' ? null : localStorage)

export const getAccessToken = () => ls()?.getItem('jwtToken') ?? null
export const getRefreshToken = () => ls()?.getItem('refreshToken') ?? null

// The sign-in lives in exactly three keys: jwtToken, refreshToken and user.
// (Older versions also kept a 'session' copy of all of it - see migrateLegacySession.)

/** Save tokens from login, refresh or a password change. */
export function storeTokens(token: string, refreshToken?: string | null) {
  const store = ls()
  if (!store) return
  store.setItem('jwtToken', token)
  if (refreshToken) store.setItem('refreshToken', refreshToken)
}

export function storeUser(user: unknown) {
  ls()?.setItem('user', JSON.stringify(user))
}

export function getStoredUser<T = unknown>(): T | null {
  try {
    return JSON.parse(ls()?.getItem('user') || 'null')
  } catch {
    return null
  }
}

/** Fold the old 'session' key (token + refreshToken + user copies) into the three keys above. */
export function migrateLegacySession() {
  const store = ls()
  const raw = store?.getItem('session')
  if (!store || raw == null) return
  try {
    const old = JSON.parse(raw)
    if (old?.token && !store.getItem('jwtToken')) store.setItem('jwtToken', old.token)
    if (old?.refreshToken && !store.getItem('refreshToken')) store.setItem('refreshToken', old.refreshToken)
    if (old?.user && !store.getItem('user')) store.setItem('user', JSON.stringify(old.user))
  } catch {
    // malformed: nothing worth keeping
  }
  store.removeItem('session')
}

/** Forget the sign-in on this device (queued offline changes in IndexedDB are kept). */
export function clearTokens() {
  for (const key of ['jwtToken', 'refreshToken', 'user', 'session']) ls()?.removeItem(key)
}

/** When the access token expires (ms), from its payload; null if unknown. */
export function tokenExpiresAt(token: string | null) {
  if (!token) return null
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    const payload = JSON.parse(atob(part + '='.repeat((4 - (part.length % 4)) % 4)))
    return typeof payload.exp === 'number' ? payload.exp * 1000 : null
  } catch {
    return null
  }
}

const expiresSoon = (token: string | null) => {
  const exp = tokenExpiresAt(token)
  return exp !== null && exp - Date.now() < RENEW_BEFORE_MS
}

async function callRefresh(): Promise<string | null> {
  const refreshToken = getRefreshToken()
  if (!refreshToken) return null
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REFRESH_TIMEOUT_MS)
  try {
    const res = await fetch(`${OFFICE}/session/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
      signal: controller.signal,
    })
    if (res.status === 401) {
      ls()?.removeItem('refreshToken') // revoked / expired: a real sign-in is needed
      return null
    }
    if (!res.ok) return null // server trouble: keep the refresh token, try later
    const data = await res.json()
    if (!data?.token) return null
    storeTokens(data.token, data.refreshToken)
    return data.token
  } catch {
    return null // offline / timed out: try later
  } finally {
    clearTimeout(timer)
  }
}

let refreshing: Promise<string | null> | null = null

/**
 * Get a new access token. `rejectedToken` is the token that just failed (or
 * is about to expire): if another tab already replaced it, that one is used.
 */
export function refreshAccessToken(rejectedToken?: string | null): Promise<string | null> {
  if (refreshing) return refreshing
  const work = async () => {
    const current = getAccessToken()
    if (current && current !== rejectedToken && !expiresSoon(current)) return current
    return callRefresh()
  }
  const locks: any = typeof navigator !== 'undefined' ? (navigator as any).locks : null
  refreshing = (locks?.request ? locks.request('abps-token-refresh', work) : work())
    .finally(() => { refreshing = null })
  return refreshing!
}

/** The access token to use now, renewed first if it's about to expire. */
export async function getFreshToken() {
  const token = getAccessToken()
  if (!token) return null
  if (expiresSoon(token) && getRefreshToken() && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
    return (await refreshAccessToken(token)) ?? token
  }
  return token
}

/** fetch() with the login token; renews it when needed and retries once on 401. */
export async function authFetch(url: string, options: RequestInit = {}) {
  const send = (token: string | null) =>
    fetch(url, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...((options.headers as Record<string, string>) || {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    })

  const token = await getFreshToken()
  let res = await send(token)
  if (res.status === 401 && getRefreshToken()) {
    const renewed = await refreshAccessToken(token)
    if (renewed && renewed !== token) res = await send(renewed)
  }
  return res
}
