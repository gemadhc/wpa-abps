// Small display helpers shared by the stop list, stop details and reports.

/** "08:30" -> "8:30 AM" */
export function formatTime(time?: string | null): string {
  if (!time) return ''
  const [hour, minute = 0] = time.split(':').map(Number)
  if (Number.isNaN(hour)) return ''
  const ampm = hour >= 12 ? 'PM' : 'AM'
  return `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${ampm}`
}

type Timed = { startTime?: string | null; endTime?: string | null }

/** A stop with a customer time window (the default 8:00-16:00 day isn't one). */
export function isTimedStop(stop: Timed | null | undefined): boolean {
  if (!stop?.startTime || !stop?.endTime) return false
  return !(stop.startTime.startsWith('08:00') && stop.endTime.startsWith('16:00'))
}

/** "9:00 AM - 11:00 AM", "10:30 AM" for an exact time, '' when there's no window. */
export function timeWindow(stop: Timed | null | undefined): string {
  if (!isTimedStop(stop)) return ''
  const start = formatTime(stop!.startTime)
  const end = formatTime(stop!.endTime)
  return start === end ? start : `${start} – ${end}`
}

const KEEP_UPPER = new Set(['NE', 'NW', 'SE', 'SW', 'N', 'S', 'E', 'W', 'PO', 'LLC', 'II', 'III', 'IV'])

/** "123 NE MAIN ST" -> "123 NE Main St" (directions and US states stay upper case). */
export function titleCase(text?: string | null): string {
  if (!text) return ''
  return String(text)
    .toLowerCase()
    .replace(/\b([a-z])([a-z']*)/g, (word, first, rest) =>
      KEEP_UPPER.has(word.toUpperCase()) ? word.toUpperCase() : first.toUpperCase() + rest
    )
}

/** Digits only, for tel: links. '' when there's nothing callable. */
export function phoneDigits(phone?: string | null): string {
  return (phone || '').replace(/[^0-9+]/g, '')
}

/** "2026-12-03" -> "Thu, Dec 3" (no time-zone shift: the date is a calendar day). */
export function formatDay(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  if (!y || !m || !d) return isoDate
  return new Date(y, m - 1, d).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })
}

/** Add days to a "yyyy-MM-dd" calendar day. */
export function addDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  const next = new Date(y, m - 1, d + days)
  return `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-${String(next.getDate()).padStart(2, '0')}`
}

export const money = (n: number) => `$${(Number(n) || 0).toFixed(2)}`
