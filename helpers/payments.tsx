// -------------------------------------------------------
// Card payment rules (kept pure so they can be tested).
//
// An invoice is only marked PAID when Intuit reports the money as approved.
// (Previously anything that wasn't DECLINED/CANCELLED - including errors and
// "QuickBooks not connected" - counted as paid.)
// -------------------------------------------------------

export type ChargeOutcome = 'approved' | 'declined' | 'unconfirmed'

const APPROVED = ['CAPTURED', 'AUTHORIZED', 'SETTLED']
const DECLINED = ['DECLINED', 'CANCELLED']

export function classifyCharge(charge: any): ChargeOutcome {
  const status = String(charge?.status ?? '').toUpperCase()
  if (APPROVED.includes(status)) return 'approved'
  if (DECLINED.includes(status)) return 'declined'
  return 'unconfirmed'
}

/**
 * Should the next attempt reuse this attempt's idempotency key?
 *  - no answer at all (connection lost / timed out): the charge may have gone
 *    through -> reuse the key, so Intuit returns the original result instead
 *    of charging the card a second time
 *  - the server answered (approved, declined, or an error response): the
 *    outcome is known -> a new attempt gets a new key
 */
export function keepKeyForRetry({ answered, outcome }: { answered: boolean; outcome?: ChargeOutcome }) {
  if (!answered) return true
  return outcome === 'unconfirmed'
}

// -------------------------------------------------------
// PayTrace sale outcomes (the API's /paytrace/sale answers)
// -------------------------------------------------------

export type SaleOutcome = 'approved' | 'declined' | 'error' | 'unavailable' | 'unknown' | 'auth'

/** Outcome from the HTTP status when the body doesn't say. */
export function saleOutcomeFromStatus(status: number): SaleOutcome {
  if (status >= 200 && status < 300) return 'approved'
  if (status === 401 || status === 403) return 'auth'       // our login was refused: nothing was sent
  if (status === 402) return 'declined'
  if (status === 400 || status === 502) return 'error'
  if (status === 503) return 'unavailable'
  return 'unknown'                                           // 504, other 5xx: may have been charged
}

/** PayTrace definitely did NOT charge the card and QuickBooks can be tried instead. */
export const canFallBack = (outcome: SaleOutcome) => outcome === 'error' || outcome === 'unavailable'

/** The card may have been charged: block new charges until someone checks. */
export const mustVerify = (outcome: SaleOutcome) => outcome === 'unknown'
