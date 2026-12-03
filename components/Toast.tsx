'use client'
import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react'
import { TOAST_EVENT, ToastTone } from '@/lib/toast'

const SHOW_MS: Record<ToastTone, number> = { success: 3000, info: 4000, error: 6000 }

const TONES: Record<ToastTone, { box: string; Icon: typeof Info }> = {
  success: { box: 'bg-green-700 text-white', Icon: CheckCircle2 },
  error: { box: 'bg-red-600 text-white', Icon: AlertTriangle },
  info: { box: 'bg-slate-800 text-white', Icon: Info },
}

// One toast at a time, top of the screen, above everything.
// Send messages with toast() (lib/toast.ts) or reportError() (lib/api.ts).
export default function Toast() {
  const [current, setCurrent] = useState<{ message: string; tone: ToastTone } | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => {
    const onToast = (e: Event) => {
      const detail = (e as CustomEvent<{ message?: string; tone?: ToastTone }>).detail
      if (!detail?.message) return
      const tone = detail.tone || 'success'
      setCurrent({ message: detail.message, tone })
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => setCurrent(null), SHOW_MS[tone])
    }
    window.addEventListener(TOAST_EVENT, onToast)
    return () => {
      window.removeEventListener(TOAST_EVENT, onToast)
      if (timer.current) clearTimeout(timer.current)
    }
  }, [])

  if (!current) return null
  const { box, Icon } = TONES[current.tone]

  return (
    <div
      role={current.tone === 'error' ? 'alert' : 'status'}
      className={`fixed left-3 right-3 z-[80] mx-auto flex max-w-md items-start gap-2 rounded-xl px-4 py-3 text-sm shadow-lg ${box}`}
      style={{ top: 'calc(env(safe-area-inset-top, 0px) + 0.75rem)' }}
    >
      <Icon className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
      <p className="flex-1 text-sm">{current.message}</p>
      <button
        type="button"
        aria-label="Dismiss"
        onClick={() => setCurrent(null)}
        className="-m-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg"
      >
        <X className="h-5 w-5" />
      </button>
    </div>
  )
}
