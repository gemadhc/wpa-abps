// App-wide toast messages (components/Toast.tsx shows them).
//
//   toast('Report saved')                 -> green, "it worked"
//   toast("Couldn't load", 'error')       -> red
//   toast('Waiting for signal', 'info')   -> neutral
//
// For errors from the API use reportError() in lib/api.ts: it picks the message.

export type ToastTone = 'success' | 'error' | 'info'
export const TOAST_EVENT = 'app:toast'

export function toast(message: string, tone: ToastTone = 'success') {
  if (typeof window === 'undefined' || !message) return
  window.dispatchEvent(new CustomEvent(TOAST_EVENT, { detail: { message, tone } }))
}
