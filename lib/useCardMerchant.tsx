'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { requestClientKey } from '../actions/paytrace';
import { quickbooksAvailable } from '../actions/quickbooks';
import { requestFieldMerchant } from '../actions/merchants';
import { setupProtect, CLIENT_KEY_LIFETIME_MS } from './paytrace';

// -------------------------------------------------------
// Picks who processes card payments:
//   0. the office's choice for the field app (Management > Payment Merchants, "Field"):
//      QuickBooks -> straight to QuickBooks; PayTrace (or not readable) -> PayTrace first
//   1. PayTrace (secure fields drawn into #pt_hpf_form)
//   2. QuickBooks Payments, when PayTrace can't be reached or fails
//   3. none: both unavailable -> cash / check only
// -------------------------------------------------------

export type Merchant = 'paytrace' | 'quickbooks' | null
export type MerchantPhase =
  | 'idle'
  | 'connecting'   // getting the PayTrace key + drawing the secure fields
  | 'checking-qb'  // PayTrace failed, checking the QuickBooks connection
  | 'ready'
  | 'expired'      // the PayTrace secure form timed out; reconnect to continue
  | 'unavailable'  // neither merchant can take a card now

export type MerchantState = {
  merchant: Merchant
  phase: MerchantPhase
  notice: string   // why we're on the fallback, or why nothing is available
  expiresAt: number | null
}

const INITIAL: MerchantState = { merchant: null, phase: 'idle', notice: '', expiresAt: null }

export function useCardMerchant(enabled: boolean, busy: boolean) {
  const [state, setState] = useState<MerchantState>(INITIAL)
  const run = useRef(0) // ignore answers from an older connect attempt
  const busyRef = useRef(busy)
  busyRef.current = busy

  // reason '' = QuickBooks is the office's choice, not a fallback
  const fallBack = useCallback(async (reason: string) => {
    const id = ++run.current
    setState({ merchant: null, phase: 'checking-qb', notice: reason, expiresAt: null })
    const ok = await quickbooksAvailable()
    if (id !== run.current) return
    setState(ok
      ? { merchant: 'quickbooks', phase: 'ready', notice: reason ? `${reason} Using QuickBooks instead.` : '', expiresAt: null }
      : { merchant: null, phase: 'unavailable', notice: reason
          ? `${reason} QuickBooks isn't connected either, so cards can't be taken right now. Take cash or check, or try again.`
          : "QuickBooks isn't connected, so cards can't be taken right now. Take cash or check, or try again.", expiresAt: null })
  }, [])

  const connect = useCallback(async () => {
    const id = ++run.current
    setState({ merchant: null, phase: 'connecting', notice: '', expiresAt: null })
    // the office chose QuickBooks for the field: don't try PayTrace
    const chosen = await requestFieldMerchant()
    if (id !== run.current) return
    if (chosen?.merchant === 'quickbooks') {
      await fallBack('')
      return
    }
    // merchant is set first so the #pt_hpf_form container is on screen for setup
    setState({ merchant: 'paytrace', phase: 'connecting', notice: '', expiresAt: null })
    try {
      const { clientKey, protectUrl } = await requestClientKey()
      if (id !== run.current) return
      await setupProtect(clientKey, protectUrl)
      if (id !== run.current) return
      setState({ merchant: 'paytrace', phase: 'ready', notice: '', expiresAt: Date.now() + CLIENT_KEY_LIFETIME_MS })
    } catch (err: any) {
      if (id !== run.current) return
      console.warn('PayTrace unavailable:', err?.message)
      await fallBack("PayTrace isn't available right now.")
    }
  }, [fallBack])

  // connect when card payments are opened (and online)
  useEffect(() => {
    if (enabled && state.phase === 'idle') connect()
  }, [enabled, state.phase, connect])

  // leaving the card screen / going offline: start over next time
  useEffect(() => {
    if (!enabled) {
      run.current++
      setState(INITIAL)
    }
  }, [enabled])

  // the PayTrace key expires: ask to reconnect (never in the middle of a payment)
  useEffect(() => {
    if (state.merchant !== 'paytrace' || state.phase !== 'ready' || !state.expiresAt) return
    const check = () => {
      if (Date.now() >= (state.expiresAt as number) && !busyRef.current) {
        setState((s) => (s.phase === 'ready' ? { ...s, phase: 'expired' } : s))
      }
    }
    const timer = setInterval(check, 1000)
    return () => clearInterval(timer)
  }, [state.merchant, state.phase, state.expiresAt])

  return { ...state, connect, fallBack }
}
