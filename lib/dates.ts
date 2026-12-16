import { formatInTimeZone } from 'date-fns-tz'

// -------------------------------------------------------
// Calendar dates ("yyyy-MM-dd") in the company's time zone.
//
// toISOString() gives the UTC date, which in Washington is already "tomorrow"
// from 4 pm (5 pm in summer): the stop list jumped to the next day and
// evening receipts were dated tomorrow. Everything that needs "today" uses
// these instead. Pacific time on purpose (like the dispatch page), so a phone
// with a wrong time zone setting still shows the right day.
// -------------------------------------------------------

export const BUSINESS_TIME_ZONE = 'America/Los_Angeles'

/** The calendar date of `when` (default: now) in Pacific time, as yyyy-MM-dd. */
export function businessDate(when: Date | number = new Date()): string {
  return formatInTimeZone(when, BUSINESS_TIME_ZONE, 'yyyy-MM-dd')
}

/** yyyy-MM-dd `days` calendar days before (negative: after) a yyyy-MM-dd date. */
export function shiftDate(date: string, days: number): string {
  // noon UTC keeps the arithmetic clear of daylight-saving edges
  const d = new Date(`${date}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() - days)
  return d.toISOString().slice(0, 10)
}
