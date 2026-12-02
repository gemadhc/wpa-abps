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
