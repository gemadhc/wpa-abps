'use client';

import { useState, useMemo, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Loader2, Check, AlertCircle, LockKeyhole, RefreshCw, ShieldCheck, CreditCard, Save } from 'lucide-react';
import { recordPayment, receiptPending } from "../lib/invoice_db";
import { buildSalesReceipt, unlinkedItems, ReceiptPayment } from "../helpers/quickbooks";
import { runSync } from "../lib/sync";
import { classifyCharge, keepKeyForRetry, canFallBack, mustVerify } from "../helpers/payments";
import { createToken, createCharge } from "../actions/quickbooks.js";
import { createPayTraceSale } from "../actions/paytrace.js";
import { useCardMerchant } from "../lib/useCardMerchant";
import { PROTECT_CONTAINER_ID, validateFields, tokenizeCard, resetFields } from "../lib/paytrace";

// -------------------------------------------------------
// Payment screen: card (PayTrace, QuickBooks as fallback), cash, check.
//
// Card safety rules:
//  - one Idempotency-Key per payment attempt, kept (with the exact request)
//    while the outcome is unknown, so tapping "Check payment" re-asks about
//    the SAME charge instead of charging twice
//  - the invoice is marked PAID only when the merchant approved the money
//  - PayTrace "couldn't confirm" blocks new charges until the office checks
// -------------------------------------------------------

type StepId = 'validate' | 'secure' | 'charge' | 'save'
type StepStatus = 'pending' | 'loading' | 'success' | 'error'

const STEP_LABELS: Record<StepId, string> = {
  validate: 'Checking card details',
  secure: 'Securing card',
  charge: 'Charging card',
  save: 'Saving payment',
}
const STEP_ICONS = { validate: ShieldCheck, secure: LockKeyhole, charge: CreditCard, save: Save }
const STEP_ORDER: StepId[] = ['validate', 'secure', 'charge', 'save']

type Pending = { merchant: 'paytrace' | 'quickbooks'; key: string; body: any }

// sales receipt after a payment: none (no QuickBooks customer), creating now,
// created, queued (uploads later), failed (see the sync panel)
type ReceiptState = 'none' | 'creating' | 'created' | 'queued' | 'failed'
const RECEIPT_WAIT_MS = 15000

export default function PaymentApp({
  amount,
  invoiceID,
  lineItems,
  billing,
  address,
  invoice,
  customer,
  reload,
  closeMe
}) {

  const currentDate = new Date();

  const months = useMemo(() => ([
    { value: "01", label: "Jan" }, { value: "02", label: "Feb" },
    { value: "03", label: "Mar" }, { value: "04", label: "Apr" },
    { value: "05", label: "May" }, { value: "06", label: "Jun" },
    { value: "07", label: "Jul" }, { value: "08", label: "Aug" },
    { value: "09", label: "Sep" }, { value: "10", label: "Oct" },
    { value: "11", label: "Nov" }, { value: "12", label: "Dec" }
  ]), []);

  const years = useMemo(() => {
    const currentYear = currentDate.getFullYear();
    return Array.from({ length: 30 }, (_, i) => String(currentYear + i));
  }, []);

  const [paymentType, setPaymentType] = useState('CARD');
  const [paid, setPaid] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [cashAmount, setCashAmount] = useState(amount);
  const [checkNumber, setCheckNumber] = useState('');
  const [feedback, setFeedback] = useState<{ message: string; type: string; details?: string[] }>({ message: '', type: '' });
  const [isOnline, setIsOnline] = useState(true);
  const [savedOffline, setSavedOffline] = useState(false); // paid while offline, waiting to upload
  const [steps, setSteps] = useState<Partial<Record<StepId, StepStatus>>>({});
  const [offerFallback, setOfferFallback] = useState(false);  // PayTrace failed without charging
  const [needsVerify, setNeedsVerify] = useState(false);      // PayTrace may have charged: office must check

  // the exact charge request whose answer we're still waiting for
  const pendingRef = useRef<Pending | null>(null);
  const [hasPending, setHasPending] = useState(false);
  // set once a merchant approved a charge: this screen never charges again
  const chargedRef = useRef(false);
  const approvedRef = useRef<ReceiptPayment | null>(null); // the approved charge, for the receipt
  const [receiptState, setReceiptState] = useState<ReceiptState>('none');

  useEffect(() => {
    const update = () => setIsOnline(navigator.onLine);
    update();
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);

  const cardActive = paymentType === 'CARD' && isOnline && !paid;
  const card = useCardMerchant(cardActive, isProcessing);

  const inputClass = "peer w-full h-14 rounded-xl border border-gray-300 px-3 pt-5 pb-2 text-base focus:ring-2 focus:ring-green-600 outline-none"
  const labelClass =  `absolute left-3 top-2 text-xs text-gray-500 transition-all peer-placeholder-shown:top-4 peer-placeholder-shown:text-sm
        peer-focus:top-2 peer-focus:text-xs peer-focus:text-green-700`
  const [cardData, setCardData] = useState({
    cardName: '',
    cardNumber: '',
    expiryMonth: String(currentDate.getMonth() + 1).padStart(2, '0'),
    expiryYear: String(currentDate.getFullYear()),
    cvv: '',
    zip: billing?.zipcode || '',
    email: billing?.email || '',
  });

  useEffect(() => {
    setFeedback({ message: '', type: '' });
  }, [paymentType]);

  // switched to QuickBooks: the "use QuickBooks instead" offer is done
  useEffect(() => {
    if (card.merchant === 'quickbooks') setOfferFallback(false);
  }, [card.merchant]);

  const setPending = (p: Pending | null) => {
    pendingRef.current = p;
    setHasPending(!!p);
  };

  const step = (id: StepId, status: StepStatus) => setSteps((s) => ({ ...s, [id]: status }));
  const failStep = () => setSteps((s) => {
    const current = STEP_ORDER.find((id) => s[id] === 'loading');
    return current ? { ...s, [current]: 'error' } : s;
  });

  // ---------------- INPUT COMPONENTS ----------------

  const FloatingSelect = ({ label, value, onChange, children }) => (
    <div className="relative">
      <select
        value={value}
        onChange={onChange}
        disabled={isProcessing}
        className="peer w-full h-14 rounded-xl border border-gray-300 px-3 pt-5 pb-2 text-base
        focus:ring-2 focus:ring-green-600 outline-none"
      >
        {children}
      </select>
      <label className="absolute left-3 top-2 text-xs text-gray-500">
        {label}
      </label>
    </div>
  );

  // ---------------- CORE HELPERS ----------------

  // Line items must be linked to QuickBooks items: they become the receipt's lines.
  const receiptProblem = () => {
    if (!lineItems?.length) return 'This invoice has no line items, so a sales receipt can\'t be created.';
    const missing = unlinkedItems(lineItems);
    if (missing.length) {
      const names = missing.map((i) => i.description || 'Item').join(', ');
      return `Link these line items to a QuickBooks item first (needed for the sales receipt): ${names}.`;
    }
    if (!customer) return 'This customer isn\'t linked to QuickBooks, so a sales receipt can\'t be created.';
    return null;
  };

  const finishSuccess = async (payment: ReceiptPayment) => {
    // PAID + the sales receipt are saved on the phone and queued in one step:
    // can't fail half-way after the money was taken, and upload when online.
    const receiptBody = customer
      ? buildSalesReceipt({ invoice, address, billing, customerId: customer, lineItems, email: cardData.email, payment })
      : null;
    await recordPayment(invoiceID, receiptBody);
    const offline = !navigator.onLine;
    setSavedOffline(offline);
    setPaid(true);
    setFeedback({
      message: offline ? 'Payment saved on this phone — uploads when online' : 'Payment complete',
      type: 'success',
    });
    followReceipt(!!receiptBody, offline); // not awaited: the payment itself is done
  };

  // Upload now and show whether the sales receipt made it to QuickBooks.
  const followReceipt = async (hasReceipt: boolean, offline: boolean) => {
    let result: ReceiptState = hasReceipt ? 'queued' : 'none';
    try {
      if (hasReceipt && !offline) {
        setReceiptState('creating');
        await Promise.race([runSync(), new Promise((r) => setTimeout(r, RECEIPT_WAIT_MS))]);
        const op = await receiptPending(invoiceID);
        result = !op ? 'created' : op.status === 'failed' ? 'failed' : 'queued';
      } else {
        runSync();
      }
    } catch {
      result = 'queued';
    }
    setReceiptState(result);
    reload();
    setTimeout(() => {
      closeMe();
      setPaid(false);
      setIsProcessing(false);
    }, result === 'created' ? 1500 : 3500);
  };

  // card approved: record PAID (the money is taken, so never charge again)
  const recordApproved = async (transactionId: string | number, merchant: 'paytrace' | 'quickbooks') => {
    chargedRef.current = true;
    approvedRef.current = { method: 'CARD', merchant, transactionId };
    setPending(null);
    step('charge', 'success');
    step('save', 'loading');
    try {
      await finishSuccess(approvedRef.current);
      step('save', 'success');
    } catch (err) {
      console.error("Charge approved but saving PAID failed:", err);
      step('save', 'error');
      setIsProcessing(false);
      setFeedback({ message: 'The card WAS charged. Saving the paid status failed — tap the button to retry saving (no new charge).', type: 'error' });
    }
  };

  const stop = (message: string, type = 'error', details?: string[]) => {
    failStep();
    setIsProcessing(false);
    setFeedback({ message, type, details });
  };

  const safeSubmit = async (fn) => {
    if (isProcessing) return;
    setIsProcessing(true);
    try {
      await fn();
    } catch (err: any) {
      console.error(err);
      stop(err?.message ? `Something went wrong: ${err.message}` : 'Something went wrong');
    }
  };

  // ---------------- CARD: PAYTRACE ----------------

  const sendPayTrace = async (pending: Pending) => {
    step('charge', 'loading');
    const result = await createPayTraceSale(pending.body, pending.key);

    if (!result.answered) {
      // keep the same request + key: asking again returns the first answer
      return stop("We couldn't confirm the charge (connection problem). Tap “Check payment” — the card won't be charged twice.");
    }
    if (result.outcome === 'approved') return recordApproved(result.transactionId, 'paytrace');

    setPending(null);
    if (result.outcome === 'declined') {
      return stop(`Card declined${result.message ? `: ${result.message}` : ''}. Try another card or take cash/check.`);
    }
    if (result.outcome === 'auth') {
      return stop('Your login expired before the card was sent — the card was NOT charged. Sign in again and retry.');
    }
    if (mustVerify(result.outcome)) {
      setNeedsVerify(true);
      return stop(`PayTrace didn't confirm the charge — the card MAY have been charged. Don't charge it again: call the office to check PayTrace for invoice ${invoiceID}.`);
    }
    if (canFallBack(result.outcome)) {
      if (result.outcome === 'unavailable') {
        // PayTrace stopped answering before charging: switch now
        stop('PayTrace stopped responding — the card was NOT charged. Enter the card again below.', 'info');
        return card.fallBack('PayTrace stopped responding.');
      }
      setOfferFallback(true);
      return stop(`PayTrace couldn't process the card — it was NOT charged.${result.message ? ` (${result.message})` : ''}`);
    }
    return stop('The payment failed — the card was NOT charged.');
  };

  const payWithPayTrace = async () => {
    if (card.phase === 'expired') {
      return stop('The secure card form timed out. Tap “Reload secure form” and enter the card again.');
    }
    if (card.phase !== 'ready') return stop('The secure card form is still loading.');

    step('validate', 'loading');
    const errors = await validateFields();
    if (errors.length) return stop('Check the card details:', 'error', errors);
    step('validate', 'success');

    step('secure', 'loading');
    const tokens = await tokenizeCard();
    step('secure', 'success');

    const pending: Pending = {
      merchant: 'paytrace',
      key: crypto.randomUUID(),
      body: {
        amount,
        ...tokens,
        invoice_id: invoiceID,
        billing: {
          name: cardData.cardName,
          street: billing?.street,
          city: billing?.city,
          state: billing?.state,
          zip: cardData.zip,
        },
      },
    };
    setPending(pending);
    await sendPayTrace(pending);
  };

  // ---------------- CARD: QUICKBOOKS ----------------

  const sendQuickbooks = async (pending: Pending) => {
    step('charge', 'loading');
    let charge;
    try {
      charge = await createCharge(pending.body, pending.key);
    } catch (err: any) {
      if (!keepKeyForRetry({ answered: err?.answered !== false })) setPending(null);
      return stop(
        err?.answered === false
          ? "We couldn't confirm the charge (connection problem). Tap “Check payment” — the card won't be charged twice."
          : `Card not charged: ${err?.message || 'payment failed'}`
      );
    }

    const outcome = classifyCharge(charge);
    if (!keepKeyForRetry({ answered: true, outcome })) setPending(null);

    if (outcome === 'declined') return stop('Card declined. Try another card or take cash/check.');
    if (outcome === 'unconfirmed') {
      // Never mark PAID unless Intuit approved the money.
      return stop(`The payment wasn't confirmed (status: ${charge?.status || 'unknown'}). Tap “Check payment” — the card won't be charged twice.`);
    }
    await recordApproved(charge.id, 'quickbooks');
  };

  const payWithQuickbooks = async () => {
    step('validate', 'loading');
    if (!cardData.cardNumber || !cardData.cvv) return stop('Enter the card number and CVV.');
    step('validate', 'success');

    step('secure', 'loading');
    let tokenRes;
    try {
      tokenRes = await createToken(cardData);
    } catch {
      return stop("Couldn't reach the card processor. Check the connection and try again.");
    }
    if (!tokenRes?.value) return stop('Invalid card — check the number, expiry and CVV.');
    step('secure', 'success');

    const pending: Pending = {
      merchant: 'quickbooks',
      key: crypto.randomUUID(),
      body: { currency: 'USD', amount, token: tokenRes.value },
    };
    setPending(pending);
    await sendQuickbooks(pending);
  };

  // ---------------- HANDLERS ----------------

  const handleCardPayment = (e) => safeSubmit(async () => {
    e.preventDefault();
    setFeedback({ message: '', type: '' });
    setOfferFallback(false);

    if (chargedRef.current) {
      // the money was already taken; only finishing the bookkeeping is left
      setSteps({ validate: 'success', secure: 'success', charge: 'success', save: 'loading' });
      try {
        await finishSuccess(approvedRef.current!);
      } catch {
        stop('Saving the paid status failed again — the card WAS charged. Tap the button to retry saving.');
      }
      return;
    }

    if (!navigator.onLine) {
      setIsProcessing(false);
      return setFeedback({ message: 'Card payments need a connection. Cash and check can be recorded offline.', type: 'error' });
    }

    // re-ask about the charge we never heard back from (same request + key)
    const pending = pendingRef.current;
    if (pending) {
      setSteps({ validate: 'success', secure: 'success' });
      return pending.merchant === 'paytrace' ? sendPayTrace(pending) : sendQuickbooks(pending);
    }

    if (needsVerify) return stop("Waiting for the office to check PayTrace. Don't charge this card again.");

    // checked before charging: once the money is taken the receipt must be possible
    const problem = receiptProblem();
    if (problem) {
      setIsProcessing(false);
      return setFeedback({ message: problem, type: 'error' });
    }

    if (!cardData.cardName || !cardData.zip || !cardData.email) {
      setIsProcessing(false);
      return setFeedback({ message: 'Fill in the name on the card, billing ZIP code and email.', type: 'error' });
    }

    setSteps({});
    if (card.merchant === 'paytrace') return payWithPayTrace();
    if (card.merchant === 'quickbooks') return payWithQuickbooks();
    setIsProcessing(false);
    setFeedback({ message: 'Card payments are not available right now.', type: 'error' });
  });

  const handleChange = (e) =>{
    const { name, value } = e.target;
    setCardData((prev) => ({ ...prev, [name]: value }))
  }

  const handleCashPayment = (e) => safeSubmit(async () => {
    e.preventDefault();

    if (!cardData.email || !cashAmount) {
      setIsProcessing(false);
      return setFeedback({ message: 'Missing info', type: 'error' });
    }
    const problem = receiptProblem();
    if (problem) {
      setIsProcessing(false);
      return setFeedback({ message: problem, type: 'error' });
    }

    setFeedback({ message: 'Recording cash...', type: 'info' });
    await finishSuccess({ method: 'CASH' });
  });

  const handleCheckPayment = (e) => safeSubmit(async () => {
    e.preventDefault();

    if (!cardData.email || !checkNumber) {
      setIsProcessing(false);
      return setFeedback({ message: 'Missing info', type: 'error' });
    }
    const problem = receiptProblem();
    if (problem) {
      setIsProcessing(false);
      return setFeedback({ message: problem, type: 'error' });
    }

    setFeedback({ message: 'Recording check...', type: 'info' });
    await finishSuccess({ method: 'CHECK', checkNumber });
  });

  const switchToQuickbooks = async () => {
    setOfferFallback(false);
    setFeedback({ message: '', type: '' });
    setSteps({});
    await resetFields();
    card.fallBack('Switched from PayTrace.');
  };

  const officeConfirmedNoCharge = () => {
    setNeedsVerify(false);
    setPending(null);
    setSteps({});
    setFeedback({ message: 'OK — enter the card again to retry.', type: 'info' });
    card.connect(); // fresh secure form + key
  };

  // ---------------- UI ----------------

  const merchantLabel = card.merchant === 'paytrace' ? 'PayTrace' : card.merchant === 'quickbooks' ? 'QuickBooks' : null;
  const cardBlocked = paymentType === 'CARD' && (
    !isOnline ||
    (!chargedRef.current && !hasPending && (needsVerify || card.phase !== 'ready'))
  );

  const payLabel = isProcessing
    ? 'Processing...'
    : paymentType !== 'CARD'
      ? `Pay $${amount}`
      : !isOnline
        ? 'Card needs a connection'
        : chargedRef.current
          ? 'Retry saving payment'
          : hasPending
            ? 'Check payment'
            : needsVerify
              ? 'Waiting for the office'
              : card.phase === 'connecting' || card.phase === 'checking-qb' || card.phase === 'idle'
                ? 'Connecting…'
                : card.phase === 'unavailable'
                  ? 'Cards unavailable'
                  : card.phase === 'expired'
                    ? 'Secure form timed out'
                    : `Pay $${amount}`;

  const showSteps = paymentType === 'CARD' && Object.keys(steps).length > 0;

  return (
    <div className="relative bg-white max-w-md mx-auto h-full flex flex-col">

      {/* SUCCESS OVERLAY */}
      <AnimatePresence>
        {paid && (
          <motion.div className="absolute inset-0 bg-white flex flex-col items-center justify-center gap-2 z-50 px-6 text-center">
            <div className="text-xl font-bold text-green-700">Paid</div>
            {merchantLabel && paymentType === 'CARD' && (
              <div className="text-sm text-gray-500">Card processed by {merchantLabel}</div>
            )}
            {savedOffline && (
              <div className="text-sm text-amber-700">Saved on this phone — uploads when online</div>
            )}
            <ReceiptStatus state={receiptState} />
            {receiptState !== 'creating' && (
              <button
                type="button"
                onClick={() => { closeMe(); setPaid(false); setIsProcessing(false); }}
                className="mt-3 rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700"
              >
                Close
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* PROCESSING OVERLAY: progress steps; blocks the screen mid-charge */}
      {isProcessing && paymentType === 'CARD' && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-white/90 px-6" aria-live="polite" aria-busy="true">
          <div className="w-full max-w-xs rounded-2xl border border-gray-200 bg-white p-5 shadow-lg">
            <div className="mb-4 flex items-center gap-2 text-base font-semibold">
              <Loader2 className="h-5 w-5 animate-spin text-green-700" />
              Processing ${amount}
            </div>
            <StepList steps={steps} merchant={merchantLabel} />
            <p className="mt-4 flex items-center gap-1.5 text-xs text-gray-500">
              <LockKeyhole className="h-3.5 w-3.5" /> Don't close this screen or lock the phone.
            </p>
          </div>
        </div>
      )}

      {/* HEADER */}
      <div className="p-4 border-b flex gap-10">
        <div>
          <div className="text-xs text-gray-500">Amount</div>
          <div className="text-3xl font-bold">${amount}</div>
        </div>

        <div className="flex-1">
          <FloatingSelect
            label="Payment Type"
            value={paymentType}
            onChange={(e) => setPaymentType(e.target.value)}
          >
            <option value="CARD">Card</option>
            <option value="CASH">Cash</option>
            <option value="CHECK">Check</option>
          </FloatingSelect>
        </div>
      </div>

      {/* BODY */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4 pb-32">

        {feedback.message && (
          <div role={feedback.type === 'error' ? 'alert' : 'status'} className={`text-sm p-3 rounded-lg ${
            feedback.type === 'error'
              ? 'bg-red-50 text-red-700'
              : feedback.type === 'success'
              ? 'bg-green-50 text-green-700'
              : 'bg-blue-50 text-blue-700'
          }`}>
            {feedback.message}
            {feedback.details && feedback.details.length > 0 && (
              <ul className="mt-1 list-disc pl-5">
                {feedback.details.map((d, i) => <li key={i}>{d}</li>)}
              </ul>
            )}
          </div>
        )}

        {/* the last attempt's steps stay visible after a failure */}
        {showSteps && !isProcessing && !paid && (
          <div className="rounded-lg border border-gray-200 p-3">
            <StepList steps={steps} merchant={merchantLabel} />
          </div>
        )}

        {paymentType === 'CARD' && !isOnline && (
          <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
            No connection — card payments need signal. Cash and check can be recorded now and upload later.
          </div>
        )}

        {paymentType === 'CARD' && isOnline && (
          <MerchantStatus
            phase={card.phase}
            merchant={merchantLabel}
            notice={card.notice}
            expiresAt={card.expiresAt}
            onRetry={card.connect}
          />
        )}

        {paymentType === 'CARD' && offerFallback && !isProcessing && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
            PayTrace couldn't take this card. You can charge it through QuickBooks instead (the card will need to be entered again).
            <button
              type="button"
              onClick={switchToQuickbooks}
              className="mt-2 block w-full rounded-lg bg-amber-500 py-2 font-semibold text-black"
            >
              Use QuickBooks instead
            </button>
          </div>
        )}

        {paymentType === 'CARD' && needsVerify && !isProcessing && (
          <div className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800">
            <p className="font-semibold">Don't charge this card again yet.</p>
            <p className="mt-1">PayTrace didn't confirm whether invoice {invoiceID} was charged. Ask the office to look it up in PayTrace.</p>
            <ul className="mt-2 list-disc pl-5 text-xs">
              <li>If it <b>was</b> charged: the office marks the invoice paid.</li>
              <li>If it <b>wasn't</b>: tap the button below and take the payment again.</li>
            </ul>
            <button
              type="button"
              onClick={officeConfirmedNoCharge}
              className="mt-2 block w-full rounded-lg border border-red-300 bg-white py-2 font-semibold text-red-700"
            >
              Office confirmed: not charged — try again
            </button>
          </div>
        )}

        {paymentType === 'CARD' && isOnline && card.merchant && (
          <form onSubmit={handleCardPayment} className="space-y-3">
            <div className = "relative">
              <input
                className = {inputClass}
                name = "cardName"
                autoComplete="cc-name"
                placeholder=" "
                value={cardData.cardName}
                onChange={handleChange}
              />
              <label className = { labelClass}>Name on Card</label>
            </div>

            {card.merchant === 'paytrace' && (
              <div className="relative min-h-[11rem] rounded-xl border border-gray-300 p-2">
                {/* PayTrace draws its secure card fields in here */}
                <div id={PROTECT_CONTAINER_ID} className={card.phase === 'ready' ? '' : 'opacity-0'} />
                {card.phase !== 'ready' && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-sm text-gray-500">
                    {card.phase === 'expired' ? (
                      <>
                        <span>The secure card form timed out.</span>
                        <button type="button" onClick={card.connect} className="flex items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-2 text-xs font-semibold text-white">
                          <RefreshCw className="h-3.5 w-3.5" /> Reload secure form
                        </button>
                      </>
                    ) : (
                      <>
                        <Loader2 className="h-6 w-6 animate-spin text-green-700" />
                        Loading secure card form…
                      </>
                    )}
                  </div>
                )}
              </div>
            )}

            {card.merchant === 'quickbooks' && (
              <>
                <div className="relative">
                  <input
                    name = "cardNumber"
                    inputMode="numeric"
                    autoComplete="cc-number"
                    placeholder=" "
                    value={cardData.cardNumber}
                    onChange={handleChange}
                    className={ inputClass}
                  />
                  <label className = {labelClass}> Card Number</label>
                </div>
                <div className = "flex gap-2">
                  <div className="w-full relative">
                    <select
                      name = "expiryMonth"
                      value={cardData.expiryMonth}
                      onChange={handleChange}
                      className={ inputClass}
                    >
                      {months.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
                    </select>
                    <label className = {labelClass}> Exp. Month</label>
                  </div>
                  <div className="w-full relative">
                    <select
                      name = "expiryYear"
                      value={cardData.expiryYear}
                      onChange={handleChange}
                      className={ inputClass}
                    >
                      {years.map(y => <option key={y} value={y}>{y}</option>)}
                    </select>
                    <label className = {labelClass}> Exp. Year</label>
                  </div>
                </div>
                <div className="relative">
                  <input
                    name = "cvv"
                    inputMode="numeric"
                    autoComplete="cc-csc"
                    placeholder=" "
                    value={cardData.cvv}
                    onChange={handleChange}
                    className={ inputClass}
                  />
                  <label className = {labelClass}> CVV</label>
                </div>
              </>
            )}

            <div className="relative">
              <input
                name = "zip"
                inputMode="numeric"
                autoComplete="postal-code"
                placeholder=" "
                value={cardData.zip}
                onChange={handleChange}
                className={ inputClass}
              />
              <label className = {labelClass}>Billing ZIP code</label>
            </div>
            <div className="relative">
              <input
                name = "email"
                inputMode="email"
                placeholder=" "
                value={cardData.email}
                onChange={handleChange}
                className={ inputClass}
              />
              <label className = {labelClass}>Email Address</label>
            </div>
          </form>
        )}

        {paymentType === 'CASH' && (
          <form onSubmit={handleCashPayment} className="space-y-3">
            <div className="relative">
              <input
                name = "amount"
                inputMode="numeric"
                value={`$${cashAmount}`}
                onChange={handleChange}
                className={ inputClass}
              />
              <label className = {labelClass}>Cash Amount </label>
            </div>
            <div className="relative">
              <input
                name = "email"
                inputMode="email"
                value={cardData.email}
                onChange={handleChange}
                className={ inputClass}
              />
              <label className = {labelClass}>Email Address</label>
            </div>
          </form>
        )}

        {paymentType === 'CHECK' && (
          <form onSubmit={handleCheckPayment} className="space-y-3">
            <div className="relative">
              <input
                name = "checkNumber"
                value={checkNumber}
                onChange={(e)=> setCheckNumber( e.target.value.toUpperCase().replace( /[^a-zA-Z0-9]/g, "") ) }
                className={ inputClass}
              />
              <label className = {labelClass}>Check Number</label>
            </div>

            <div className="relative">
              <input
                name = "email"
                inputMode="email"
                value={cardData.email}
                onChange={handleChange}
                className={ inputClass}
              />
              <label className = {labelClass}>Email Address</label>
            </div>
          </form>
        )}
      </div>

      {/* STICKY SUBMIT */}
      <div className="sticky bottom-0 bg-white p-4 border-t">
        <button
          type="button"
          onClick={
            paymentType === 'CARD'
              ? handleCardPayment
              : paymentType === 'CASH'
              ? handleCashPayment
              : handleCheckPayment
          }
          disabled={isProcessing || cardBlocked}
          className={`flex w-full items-center justify-center gap-2 py-4 rounded-xl text-lg font-semibold text-white transition
            ${isProcessing || cardBlocked
              ? 'bg-gray-400 pointer-events-none'
              : 'bg-green-700 active:scale-95'}
          `}
        >
          {isProcessing && <Loader2 className="h-5 w-5 animate-spin" />}
          {payLabel}
        </button>
      </div>
    </div>
  );
}

// ---------------- SUB COMPONENTS ----------------

function ReceiptStatus({ state }: { state: ReceiptState }) {
  if (state === 'none') return null;
  if (state === 'creating') {
    return (
      <div className="mt-2 flex items-center gap-2 text-sm text-gray-600">
        <Loader2 className="h-4 w-4 animate-spin" /> Creating sales receipt in QuickBooks…
      </div>
    );
  }
  if (state === 'created') {
    return (
      <div className="mt-2 flex items-center gap-2 text-sm text-green-700">
        <Check className="h-4 w-4" /> Sales receipt created in QuickBooks
      </div>
    );
  }
  if (state === 'failed') {
    return (
      <div className="mt-2 max-w-xs text-sm text-red-700">
        <span className="font-medium">The sales receipt couldn't be created.</span> The payment is saved. Open the sync panel to retry.
      </div>
    );
  }
  return (
    <div className="mt-2 max-w-xs text-sm text-amber-700">
      Sales receipt saved on this phone — it's sent to QuickBooks automatically.
    </div>
  );
}

function StepList({ steps, merchant }: { steps: Partial<Record<StepId, StepStatus>>; merchant: string | null }) {
  return (
    <ol className="space-y-2.5">
      {STEP_ORDER.map((id) => {
        const status = steps[id] || 'pending';
        const Icon = STEP_ICONS[id];
        const label = id === 'charge' && merchant ? `Charging card via ${merchant}` : STEP_LABELS[id];
        return (
          <li key={id} className="flex items-center gap-2.5 text-sm">
            <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
              status === 'success' ? 'bg-green-100 text-green-700'
                : status === 'loading' ? 'bg-blue-100 text-blue-600'
                : status === 'error' ? 'bg-red-100 text-red-600'
                : 'bg-gray-100 text-gray-400'
            }`}>
              {status === 'success' ? <Check className="h-4 w-4" />
                : status === 'loading' ? <Loader2 className="h-4 w-4 animate-spin" />
                : status === 'error' ? <AlertCircle className="h-4 w-4" />
                : <Icon className="h-3.5 w-3.5" />}
            </span>
            <span className={status === 'pending' ? 'text-gray-400' : status === 'error' ? 'text-red-700' : 'text-gray-800'}>
              {label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function MerchantStatus({ phase, merchant, notice, expiresAt, onRetry }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!expiresAt) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [expiresAt]);

  if (phase === 'connecting' || phase === 'idle') {
    return (
      <div className="flex items-center gap-2 rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
        <Loader2 className="h-4 w-4 animate-spin" /> Connecting to PayTrace…
      </div>
    );
  }
  if (phase === 'checking-qb') {
    return (
      <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
        {notice && <p>{notice}</p>}
        <p className="mt-1 flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Checking QuickBooks connection…</p>
      </div>
    );
  }
  if (phase === 'unavailable') {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
        {notice}
        <button type="button" onClick={onRetry} className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg bg-slate-800 py-2 text-xs font-semibold text-white">
          <RefreshCw className="h-3.5 w-3.5" /> Try again
        </button>
      </div>
    );
  }

  const secondsLeft = expiresAt ? Math.max(0, Math.ceil((expiresAt - now) / 1000)) : null;
  return (
    <div className="space-y-2">
      {notice && <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">{notice}</div>}
      <div className="flex items-center justify-between text-xs text-gray-500">
        <span className="flex items-center gap-1.5"><LockKeyhole className="h-3.5 w-3.5" /> Processed by <b>{merchant}</b></span>
        {merchant === 'PayTrace' && secondsLeft !== null && phase === 'ready' && (
          <span className={secondsLeft <= 60 ? 'text-amber-700' : ''}>
            Secure form: {String(Math.floor(secondsLeft / 60)).padStart(2, '0')}:{String(secondsLeft % 60).padStart(2, '0')}
          </span>
        )}
      </div>
    </div>
  );
}
