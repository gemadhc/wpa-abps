// -------------------------------------------------------
// PayTrace Protect.js: secure card fields hosted by PayTrace.
//
// The card number, expiry and CVV are typed into PayTrace's own fields (an
// iframe inside #pt_hpf_form); our app only ever sees a one-time token.
// The script is loaded on demand (only when a card payment is opened) from
// the URL the API gives with the client key, so the script and the key always
// come from the same PayTrace environment (sandbox or production).
// -------------------------------------------------------

export const PROTECT_CONTAINER_ID = 'pt_hpf_form'
// PayTrace client keys expire; refresh before then (PayTrace allows ~20 min)
export const CLIENT_KEY_LIFETIME_MS = 15 * 60 * 1000

const DEFAULT_PROTECT_URL = process.env.PAYTRACE_PROTECT_URL || 'https://protect.sandbox.paytrace.com/js/protect.min.js'
const LOAD_TIMEOUT_MS = 15000

const pt = () => (typeof window === 'undefined' ? null : (window as any).PTPayment)

let scriptPromise: Promise<any> | null = null
let loadedFrom: string | null = null

/** Load Protect.js once. Rejects (and allows a later retry) if it can't load. */
export function loadProtectJs(url = DEFAULT_PROTECT_URL): Promise<any> {
  if (pt() && loadedFrom === url) return Promise.resolve(pt())
  if (scriptPromise && loadedFrom === url) return scriptPromise

  loadedFrom = url
  scriptPromise = new Promise((resolve, reject) => {
    document.querySelectorAll('script[data-paytrace-protect]').forEach((s) => s.remove())
    const script = document.createElement('script')
    script.src = url
    script.async = true
    script.dataset.paytraceProtect = 'true'
    const fail = (message: string) => {
      clearTimeout(timer)
      script.remove()
      scriptPromise = null
      loadedFrom = null
      reject(new Error(message))
    }
    const timer = setTimeout(() => fail('PayTrace took too long to load'), LOAD_TIMEOUT_MS)
    script.onload = () => {
      clearTimeout(timer)
      if (pt()) resolve(pt())
      else fail('PayTrace secure fields did not load')
    }
    script.onerror = () => fail("Couldn't load PayTrace secure fields")
    document.head.appendChild(script)
  })
  return scriptPromise
}

async function waitForContainer(id: string, timeoutMs = 3000) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    const el = document.getElementById(id)
    if (el) return el
    await new Promise((r) => setTimeout(r, 50))
  }
  throw new Error('Payment form is not on screen')
}

/** Draw PayTrace's secure card fields into #pt_hpf_form. */
export async function setupProtect(clientKey: string, protectUrl?: string) {
  const PT = await loadProtectJs(protectUrl || DEFAULT_PROTECT_URL)
  const el = await waitForContainer(PROTECT_CONTAINER_ID)
  el.innerHTML = '' // a reconnect must not stack a second set of fields
  await PT.setup({ authorization: { clientKey } })
}

/** Turn PayTrace's error shapes into readable messages. */
export function normalizeErrors(errs: any): string[] {
  if (!errs) return []
  if (typeof errs === 'object' && !Array.isArray(errs) && !(errs instanceof Error) && Object.keys(errs).length === 0) return []
  const list = Array.isArray(errs) ? errs : [errs]
  return [...new Set(list.map((e) =>
    typeof e === 'string' ? e : e?.description || e?.message || e?.detail || e?.error || JSON.stringify(e)
  ))]
}

/** Check the secure fields (number, expiry, CVV). Resolves with error messages. */
export function validateFields(timeoutMs = 15000): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const PT = pt()
    if (!PT) return reject(new Error('The secure card form is not ready'))
    const timer = setTimeout(() => reject(new Error('The secure card form stopped responding')), timeoutMs)
    try {
      PT.validate((errs: any) => {
        clearTimeout(timer)
        resolve(normalizeErrors(errs))
      })
    } catch (err) {
      clearTimeout(timer)
      reject(err)
    }
  })
}

/** Exchange the typed card for a one-time PayTrace token. */
export async function tokenizeCard(): Promise<{ hpf_token: string; enc_key: string }> {
  const PT = pt()
  if (!PT) throw new Error('The secure card form is not ready')
  const result = await PT.process()
  const hpf_token = result?.message?.hpf_token
  const enc_key = result?.message?.enc_key
  if (!hpf_token || !enc_key) throw new Error("Couldn't secure the card details. Check them and try again.")
  return { hpf_token, enc_key }
}

export async function resetFields() {
  try {
    await pt()?.reset?.()
  } catch {
    // the fields are redrawn on the next setup anyway
  }
}
