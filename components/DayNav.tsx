'use client'
import { useRef } from 'react'
import { ChevronLeft, ChevronRight, CalendarDays } from 'lucide-react'
import { IconButton } from './ui'
import { addDays, formatDay } from '@/lib/format'

type Props = {
  value: string          // yyyy-MM-dd
  today: string          // yyyy-MM-dd
  onChange: (date: string) => void
}

// ‹ Thu, Dec 3 ›  [Today]
// Previous / next day in one tap; tapping the date opens the phone's date picker.
export default function DayNav({ value, today, onChange }: Props) {
  const input = useRef<HTMLInputElement>(null)

  const openPicker = () => {
    const el = input.current
    if (!el) return
    try {
      el.showPicker?.()
    } catch {
      el.focus()
    }
  }

  return (
    <div className="flex items-center gap-1">
      <IconButton label="Previous day" onClick={() => onChange(addDays(value, -1))} className="bg-white border border-slate-300">
        <ChevronLeft className="h-5 w-5" />
      </IconButton>

      <div className="relative flex-1">
        <button
          type="button"
          onClick={openPicker}
          className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold"
          aria-label={`Change day, showing ${formatDay(value)}`}
        >
          <CalendarDays className="h-4 w-4 text-slate-600" aria-hidden />
          {value === today ? `Today · ${formatDay(value)}` : formatDay(value)}
        </button>
        {/* the real picker, invisible, under the button */}
        <input
          ref={input}
          type="date"
          value={value}
          onChange={(e) => e.target.value && onChange(e.target.value)}
          tabIndex={-1}
          aria-hidden
          className="pointer-events-none absolute inset-0 h-full w-full opacity-0"
        />
      </div>

      <IconButton label="Next day" onClick={() => onChange(addDays(value, 1))} className="bg-white border border-slate-300">
        <ChevronRight className="h-5 w-5" />
      </IconButton>

      {value !== today && (
        <button
          type="button"
          onClick={() => onChange(today)}
          className="min-h-11 rounded-xl bg-slate-800 px-3 text-sm font-semibold text-white"
        >
          Today
        </button>
      )}
    </div>
  )
}
