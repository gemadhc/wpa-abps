'use client';

import { useState, useMemo, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Loader2, Check, AlertCircle, LockKeyhole, RefreshCw, ShieldCheck, CreditCard, Save, Banknote, FileText, CheckCircle2, ChevronDown, WifiOff } from 'lucide-react';
import { recordPayment, receiptPending } from "../lib/invoice_db";
import { buildSalesReceipt, unlinkedItems, ReceiptPayment } from "../helpers/quickbooks";
import { runSync } from "../lib/sync";
import { classifyCharge, keepKeyForRetry, canFallBack, mustVerify } from "../helpers/payments";
import { createToken, createCharge } from "../actions/quickbooks.js";
import { createPayTraceSale } from "../actions/paytrace.js";
import { useCardMerchant } from "../lib/useCardMerchant";
import { PROTECT_CONTAINER_ID, validateFields, tokenizeCard, resetFields } from "../lib/paytrace";
import { money } from "../lib/format";
import { Button } from "./ui";

// -------------------------------------------------------
// Payment screen: card (PayTrace, QuickBooks as fallback), cash, check.
//
// Card safety rules:
//  - one Idempotency-Key per payment attempt, kept (with the exact request)
//    while the outcome is unknown, so tapping "Check payment" re-asks about
//    the SAME charge instead of charging twice
//  - the invoice is marked PAID only when the merchant approved the money
//  - PayTrace "couldn't confirm" blocks new charges until the office checks
//  - while a charge is running or unconfirmed the method can't be switched
//    (no cash on top of a card charge) and the parent is told not to close
//    the screen (closing would forget the pending charge's key)
// -------------------------------------------------------

type StepId = 'validate' | 'secure' | 'charge' | 'save'
type StepStatus = 'pending' | 'loading' | 'success' | 'error'
type PaymentType = 'CARD' | 'CASH' | 'CHECK'

/** what the payment screen needs from the dialog around it */
export type PaymentLock = 'processing' | 'unconfirmed' | null

const STEP_LABELS: Record<StepId, string> = {
  validate: 'Checking card details',
  secure: 'Securing card',
  charge: 'Charging card',
  save: 'Saving payment',
}
const STEP_ICONS = { validate: ShieldCheck, secure: LockKeyhole, charge: CreditCard, save: Save }
const STEP_ORDER: StepId[] = ['validate', 'secure', 'charge', 'save']

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- charge request bodies differ per merchant
type Pending = { merchant: 'paytrace' | 'quickbooks'; key: string; body: any }

// sales receipt after a payment: none (no QuickBooks customer), creating now,
// created, queued (uploads later), failed (see the sync panel)
type ReceiptState = 'none' | 'creating' | 'created' | 'queued' | 'failed'
const RECEIPT_WAIT_MS = 15000

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const METHODS: { id: PaymentType; label: string; Icon: typeof CreditCard }[] = [
  { id: 'CARD', label: 'Card', Icon: CreditCard },
  { id: 'CASH', label: 'Cash', Icon: Banknote },
  { id: 'CHECK', label: 'Check', Icon: FileText },
]

const inputClass = (error?: string) =>
  `min-h-12 w-full rounded-xl border bg-white px-3 text-base text-slate-900 outline-none focus:ring-2 focus:ring-slate-800 disabled:bg-slate-100 ${
    error ? 'border-red-600' : 'border-slate-300'
  }`

/** Label above the control (never inside it), with an inline error under it. */
function Field({ id, label, error, hint, children }: { id: string; label: string; error?: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-semibold text-slate-700">{label}</label>
      {children}
      {error ? (
        <p id={`${id}-error`} className="text-sm text-red-700">{error}</p>
      ) : hint ? (
        <p className="text-sm text-slate-600">{hint}</p>
      ) : null}
    </div>
  )
}

/** Native select with the label outside and our own arrow (phones centre the value, so labels can't sit inside). */
function Select({ id, value, onChange, disabled, children }: { id: string; value: string; onChange: (e: React.ChangeEvent<HTMLSelectElement>) => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <div className="relative">
      <select id={id} name={id} value={value} onChange={onChange} disabled={disabled} className={`${inputClass()} appearance-none pr-10`}>
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-500" aria-hidden />
    </div>
  )
}

const groupCardNumber = (raw: string) => raw.replace(/\D/g, '').slice(0, 19).replace(/(\d{4})(?=\d)/g, '$1 ')

export default function PaymentApp({
  amount,
  invoiceID,
  lineItems,
  billing,
  address,
  invoice,
  customer,
  reload,
  closeMe,
  onLockChange,
}) {

  const currentDate = new Date();

  const months = useMemo(() => ([
    { value: "01", label: "01 – Jan" }, { value: "02", label: "02 – Feb" },
    { value: "03", label: "03 – Mar" }, { value: "04", label: "04 – Apr" },
    { value: "05", label: "05 – May" }, { value: "06", label: "06 – Jun" },
    { value: "07", label: "07 – Jul" }, { value: "08", label: "08 – Aug" },
    { value: "09", label: "09 – Sep" }, { value: "10", label: "10 – Oct" },
    { value: "11", label: "11 – Nov" }, { value: "12", label: "12 – Dec" }
  ]), []);

  const years = useMemo(() => {
    const currentYear = currentDate.getFullYear();
    return Array.from({ length: 20 }, (_, i) => String(currentYear + i));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // no signal when the screen opens: start on cash (cards need a connection)
  const [paymentType, setPaymentType] = useState<PaymentType>(() =>
    typeof navigator !== 'undefined' && navigator.onLine === false ? 'CASH' : 'CARD'
  );
  const [paid, setPaid] = useState(false);
  const [paidMethod, setPaidMethod] = useState<PaymentType | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [cashReceived, setCashReceived] = useState('');
  const [checkNumber, setCheckNumber] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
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
  const [charged, setCharged] = useState(false); // same, for rendering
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

  const [cardData, setCardData] = useState({
    cardName: billing?.name || '',
    cardNumber: '',
    expiryMonth: String(currentDate.getMonth() + 1).padStart(2, '0'),
    expiryYear: String(currentDate.getFullYear()),
    cvv: '',
    zip: billing?.zipcode || '',
    email: billing?.email || '',
  });

  // a card charge is running, unconfirmed, or approved-but-not-saved: the
  // method can't change and the dialog must not close
  const cardLocked = hasPending || needsVerify || charged;
  const lock: PaymentLock = isProcessing ? 'processing' : cardLocked && !paid ? 'unconfirmed' : null;
  useEffect(() => { onLockChange?.(lock); }, [lock, onLockChange]);

  useEffect(() => {
    setFeedback({ message: '', type: '' });
    setErrors({});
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

  // ---------------- VALIDATION ----------------

  const emailError = () =>
    !cardData.email.trim() ? 'Enter an email for the receipt.'
    : !EMAIL_RE.test(cardData.email.trim()) ? 'That email doesn\'t look right.'
    : '';

  /** inline field errors; returns true when everything is filled in */
  const validate = (fields: Record<string, string>) => {
    const found = Object.fromEntries(Object.entries(fields).filter(([, msg]) => msg));
    setErrors(found);
    if (Object.keys(found).length) {
      setFeedback({ message: 'Fix the highlighted fields.', type: 'error' });
      return false;
    }
    return true;
  };

  const cashDue = Number(amount) || 0;
  const received = cashReceived === '' ? null : Number(cashReceived);
  const changeDue = received !== null && !Number.isNaN(received) ? received - cashDue : null;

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
      ? buildSalesReceipt({ invoice, address, billing, customerId: customer, lineItems, email: cardData.email.trim(), payment })
      : null;
    await recordPayment(invoiceID, receiptBody);
    const offline = !navigator.onLine;
    setSavedOffline(offline);
    setPaidMethod(payment.method as PaymentType);
    setPaid(true);
    setFeedback({ message: '', type: '' });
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
    }, result === 'created' ? 2000 : 4000);
  };

  // card approved: record PAID (the money is taken, so never charge again)
  const recordApproved = async (transactionId: string | number, merchant: 'paytrace' | 'quickbooks') => {
    chargedRef.current = true;
    setCharged(true);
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

  const safeSubmit = async (fn: () => Promise<unknown>) => {
    if (isProcessing) return;
    setIsProcessing(true);
    try {
      await fn();
    } catch (err) {
      console.error(err);
      const message = err instanceof Error ? err.message : '';
      stop(message ? `Something went wrong: ${message}` : 'Something went wrong');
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
    const fieldErrors = await validateFields();
    if (fieldErrors.length) return stop('Check the card details:', 'error', fieldErrors);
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
          name: cardData.cardName.trim(),
          street: billing?.street,
          city: billing?.city,
          state: billing?.state,
          zip: cardData.zip.trim(),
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
    } catch (err) {
      const e = err as { answered?: boolean; message?: string };
      if (!keepKeyForRetry({ answered: e?.answered !== false })) setPending(null);
      return stop(
        e?.answered === false
          ? "We couldn't confirm the charge (connection problem). Tap “Check payment” — the card won't be charged twice."
          : `Card not charged: ${e?.message || 'payment failed'}`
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
    const digits = cardData.cardNumber.replace(/\D/g, '');
    const ok = validate({
      cardNumber: digits.length < 13 ? 'Enter the full card number.' : '',
      cvv: !/^\d{3,4}$/.test(cardData.cvv) ? 'Enter the 3 or 4 digit security code.' : '',
    });
    if (!ok) return stop('Check the card details.');
    step('validate', 'success');

    step('secure', 'loading');
    let tokenRes;
    try {
      tokenRes = await createToken({ ...cardData, cardNumber: digits });
    } catch {
      return stop("Couldn't reach the card processor. Check the connection and try again.");
    }
    if (!tokenRes?.value) return stop('Invalid card — check the number, expiry and security code.');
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

  const handleCardPayment = (e?: React.FormEvent) => safeSubmit(async () => {
    e?.preventDefault();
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

    const filled = validate({
      cardName: !cardData.cardName.trim() ? 'Enter the name on the card.' : '',
      zip: !/^\d{5}(-?\d{4})?$/.test(cardData.zip.trim()) ? 'Enter the 5-digit billing ZIP code.' : '',
      email: emailError(),
    });
    if (!filled) {
      setIsProcessing(false);
      return;
    }

    setSteps({});
    if (card.merchant === 'paytrace') return payWithPayTrace();
    if (card.merchant === 'quickbooks') return payWithQuickbooks();
    setIsProcessing(false);
    setFeedback({ message: 'Card payments are not available right now.', type: 'error' });
  });

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    const next = name === 'cardNumber' ? groupCardNumber(value)
      : name === 'cvv' ? value.replace(/\D/g, '').slice(0, 4)
      : name === 'zip' ? value.replace(/[^\d-]/g, '').slice(0, 10)
      : value;
    setCardData((prev) => ({ ...prev, [name]: next }));
    clearError(name);
  };

  function clearError(name: string) {
    if (errors[name]) setErrors((prev) => { const rest = { ...prev }; delete rest[name]; return rest; });
  }

  const handleCashPayment = (e?: React.FormEvent) => safeSubmit(async () => {
    e?.preventDefault();
    setFeedback({ message: '', type: '' });

    const ok = validate({
      email: emailError(),
      cashReceived: received !== null && (Number.isNaN(received) || received < cashDue)
        ? `Less than the ${money(cashDue)} due — collect the full amount.`
        : '',
    });
    if (!ok) { setIsProcessing(false); return; }
    const problem = receiptProblem();
    if (problem) {
      setIsProcessing(false);
      return setFeedback({ message: problem, type: 'error' });
    }

    await finishSuccess({ method: 'CASH' });
  });

  const handleCheckPayment = (e?: React.FormEvent) => safeSubmit(async () => {
    e?.preventDefault();
    setFeedback({ message: '', type: '' });

    const ok = validate({
      checkNumber: !checkNumber ? 'Enter the check number.' : '',
      email: emailError(),
    });
    if (!ok) { setIsProcessing(false); return; }
    const problem = receiptProblem();
    if (problem) {
      setIsProcessing(false);
      return setFeedback({ message: problem, type: 'error' });
    }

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
    (!charged && !hasPending && (needsVerify || card.phase !== 'ready'))
  );

  const payLabel = isProcessing
    ? 'Processing…'
    : paymentType === 'CASH'
      ? `Record cash · ${money(amount)}`
      : paymentType === 'CHECK'
        ? `Record check${checkNumber ? ` #${checkNumber}` : ''} · ${money(amount)}`
        : !isOnline
          ? 'Card needs a connection'
          : charged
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
                      : `Charge ${money(amount)}`;

  const submit = paymentType === 'CARD' ? handleCardPayment : paymentType === 'CASH' ? handleCashPayment : handleCheckPayment;
  const showSteps = paymentType === 'CARD' && Object.keys(steps).length > 0;
  const err = (name: string) => errors[name];
  const describedBy = (name: string) => (errors[name] ? `${name}-error` : undefined);

  const emailField = (
    <Field id="email" label="Email for the receipt" error={err('email')}>
      <input
        id="email"
        name="email"
        type="email"
        inputMode="email"
        autoComplete="email"
        autoCapitalize="none"
        spellCheck={false}
        value={cardData.email}
        onChange={handleChange}
        disabled={isProcessing}
        aria-invalid={!!err('email')}
        aria-describedby={describedBy('email')}
        className={inputClass(err('email'))}
      />
    </Field>
  );

  return (
    <div className="relative mx-auto flex h-full w-full max-w-md flex-col bg-white text-slate-900">

      {/* SUCCESS */}
      <AnimatePresence>
        {paid && (
          <motion.div
            role="status"
            aria-live="assertive"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="absolute inset-0 z-50 flex flex-col items-center justify-center gap-2 bg-white px-6 text-center"
          >
            <CheckCircle2 className="animate-pop-in h-20 w-20 text-green-600" aria-hidden />
            <div className="text-2xl font-bold text-green-800">Paid {money(amount)}</div>
            <div className="text-base text-slate-700">
              {paidMethod === 'CARD' ? `Card${merchantLabel ? ` · processed by ${merchantLabel}` : ''}`
                : paidMethod === 'CASH' ? `Cash${changeDue && changeDue > 0 ? ` · change due ${money(changeDue)}` : ''}`
                : `Check #${checkNumber}`}
            </div>
            {savedOffline && (
              <div className="text-sm text-amber-800">Saved on this phone — uploads when you have signal</div>
            )}
            <ReceiptStatus state={receiptState} />
            {receiptState !== 'creating' && (
              <Button variant="secondary" size="lg" className="mt-3" onClick={() => { closeMe(); setPaid(false); setIsProcessing(false); }}>
                Done
              </Button>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* PROCESSING: progress steps; blocks the screen mid-charge */}
      {isProcessing && paymentType === 'CARD' && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-white/90 px-6" role="alertdialog" aria-live="polite" aria-busy="true" aria-label="Processing payment">
          <div className="w-full max-w-xs rounded-2xl border border-slate-200 bg-white p-5 shadow-lg">
            <div className="mb-4 flex items-center gap-2 text-base font-semibold">
              <Loader2 className="h-5 w-5 animate-spin text-slate-800" aria-hidden />
              Charging {money(amount)}
            </div>
            <StepList steps={steps} merchant={merchantLabel} />
            <p className="mt-4 flex items-center gap-1.5 text-sm text-slate-700">
              <LockKeyhole className="h-4 w-4" aria-hidden /> Don&apos;t close this screen or lock the phone.
            </p>
          </div>
        </div>
      )}

      {/* AMOUNT + METHOD */}
      <div className="space-y-3 border-b border-slate-200 p-4">
        <div>
          <p className="text-sm text-slate-600">
            Amount due{invoiceID ? ` · Invoice #${invoiceID}` : ''}{billing?.name ? ` · ${billing.name}` : ''}
          </p>
          <p className="text-4xl font-bold tabular-nums">{money(amount)}</p>
        </div>

        <div role="radiogroup" aria-label="Payment method" className="grid grid-cols-3 gap-2">
          {METHODS.map(({ id, label, Icon }) => {
            const selected = paymentType === id;
            const disabled = isProcessing || paid || (cardLocked && id !== 'CARD');
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={selected}
                disabled={disabled}
                onClick={() => setPaymentType(id)}
                className={`flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-xl border-2 text-sm font-semibold transition disabled:opacity-40 ${
                  selected ? 'border-slate-800 bg-slate-800 text-white' : 'border-slate-300 bg-white text-slate-800'
                }`}
              >
                <Icon className="h-5 w-5" aria-hidden />
                {label}
                {id === 'CARD' && !isOnline && <span className="text-xs font-normal">needs signal</span>}
              </button>
            );
          })}
        </div>
        {cardLocked && !paid && (
          <p className="text-sm text-slate-700">
            A card charge is in progress for this invoice — finish it before choosing another method.
          </p>
        )}
      </div>

      {/* BODY */}
      <div className="flex-1 space-y-4 overflow-y-auto p-4">

        {feedback.message && (
          <div role={feedback.type === 'error' ? 'alert' : 'status'} className={`rounded-xl p-3 text-sm ${
            feedback.type === 'error'
              ? 'bg-red-50 text-red-800'
              : feedback.type === 'success'
              ? 'bg-green-50 text-green-800'
              : 'bg-slate-100 text-slate-800'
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
          <div className="rounded-xl border border-slate-200 p-3">
            <StepList steps={steps} merchant={merchantLabel} />
          </div>
        )}

        {paymentType === 'CARD' && !isOnline && (
          <div className="flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
            <WifiOff className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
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
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
            PayTrace couldn&apos;t take this card. You can charge it through QuickBooks instead (the card will need to be entered again).
            <Button variant="warning" block className="mt-2" onClick={switchToQuickbooks}>
              Use QuickBooks instead
            </Button>
          </div>
        )}

        {paymentType === 'CARD' && needsVerify && !isProcessing && (
          <div className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-900">
            <p className="font-semibold">Don&apos;t charge this card again yet.</p>
            <p className="mt-1">PayTrace didn&apos;t confirm whether invoice {invoiceID} was charged. Ask the office to look it up in PayTrace.</p>
            <ul className="mt-2 list-disc pl-5">
              <li>If it <b>was</b> charged: the office marks the invoice paid.</li>
              <li>If it <b>wasn&apos;t</b>: tap the button below and take the payment again.</li>
            </ul>
            <Button variant="secondary" block className="mt-2 !text-red-700" onClick={officeConfirmedNoCharge}>
              Office confirmed: not charged — try again
            </Button>
          </div>
        )}

        {paymentType === 'CARD' && isOnline && card.merchant && (
          <form onSubmit={handleCardPayment} className="space-y-4" noValidate>
            <Field id="cardName" label="Name on card" error={err('cardName')}>
              <input
                id="cardName"
                name="cardName"
                autoComplete="cc-name"
                autoCapitalize="words"
                value={cardData.cardName}
                onChange={handleChange}
                disabled={isProcessing || cardLocked}
                aria-invalid={!!err('cardName')}
                aria-describedby={describedBy('cardName')}
                className={inputClass(err('cardName'))}
              />
            </Field>

            {card.merchant === 'paytrace' && (
              <div className="flex flex-col gap-1">
                <span className="text-sm font-semibold text-slate-700">Card details</span>
                <div className="relative min-h-[11rem] rounded-xl border border-slate-300 p-2">
                  {/* PayTrace draws its secure card fields in here */}
                  <div id={PROTECT_CONTAINER_ID} className={card.phase === 'ready' ? '' : 'opacity-0'} />
                  {card.phase !== 'ready' && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-sm text-slate-600">
                      {card.phase === 'expired' ? (
                        <>
                          <span>The secure card form timed out.</span>
                          <Button onClick={card.connect}><RefreshCw className="h-4 w-4" aria-hidden /> Reload secure form</Button>
                        </>
                      ) : (
                        <>
                          <Loader2 className="h-6 w-6 animate-spin text-slate-800" aria-hidden />
                          Loading secure card form…
                        </>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {card.merchant === 'quickbooks' && (
              <>
                <Field id="cardNumber" label="Card number" error={err('cardNumber')}>
                  <input
                    id="cardNumber"
                    name="cardNumber"
                    inputMode="numeric"
                    autoComplete="cc-number"
                    placeholder="1234 5678 9012 3456"
                    value={cardData.cardNumber}
                    onChange={handleChange}
                    disabled={isProcessing || cardLocked}
                    aria-invalid={!!err('cardNumber')}
                    aria-describedby={describedBy('cardNumber')}
                    className={`${inputClass(err('cardNumber'))} tabular-nums tracking-wider`}
                  />
                </Field>
                <div className="grid grid-cols-3 gap-2">
                  <Field id="expiryMonth" label="Exp. month">
                    <Select id="expiryMonth" value={cardData.expiryMonth} onChange={handleChange} disabled={isProcessing || cardLocked}>
                      {months.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
                    </Select>
                  </Field>
                  <Field id="expiryYear" label="Exp. year">
                    <Select id="expiryYear" value={cardData.expiryYear} onChange={handleChange} disabled={isProcessing || cardLocked}>
                      {years.map(y => <option key={y} value={y}>{y}</option>)}
                    </Select>
                  </Field>
                  <Field id="cvv" label="Security code" error={err('cvv')}>
                    <input
                      id="cvv"
                      name="cvv"
                      inputMode="numeric"
                      autoComplete="cc-csc"
                      placeholder="123"
                      value={cardData.cvv}
                      onChange={handleChange}
                      disabled={isProcessing || cardLocked}
                      aria-invalid={!!err('cvv')}
                      aria-describedby={describedBy('cvv')}
                      className={`${inputClass(err('cvv'))} tabular-nums`}
                    />
                  </Field>
                </div>
              </>
            )}

            <Field id="zip" label="Billing ZIP code" error={err('zip')}>
              <input
                id="zip"
                name="zip"
                inputMode="numeric"
                autoComplete="postal-code"
                value={cardData.zip}
                onChange={handleChange}
                disabled={isProcessing || cardLocked}
                aria-invalid={!!err('zip')}
                aria-describedby={describedBy('zip')}
                className={`${inputClass(err('zip'))} tabular-nums`}
              />
            </Field>
            {emailField}
          </form>
        )}

        {paymentType === 'CASH' && (
          <form onSubmit={handleCashPayment} className="space-y-4" noValidate>
            <Field
              id="cashReceived"
              label="Cash received (optional)"
              error={err('cashReceived')}
              hint={changeDue !== null && !Number.isNaN(changeDue) && changeDue >= 0
                ? `Change due: ${money(changeDue)}`
                : 'Enter what the customer handed you to work out the change.'}
            >
              <div className="relative">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-base text-slate-600" aria-hidden>$</span>
                <input
                  id="cashReceived"
                  name="cashReceived"
                  type="text"
                  inputMode="decimal"
                  placeholder={cashDue.toFixed(2)}
                  value={cashReceived}
                  onChange={(e) => {
                    setCashReceived(e.target.value.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1'));
                    clearError('cashReceived');
                  }}
                  disabled={isProcessing}
                  aria-invalid={!!err('cashReceived')}
                  aria-describedby={describedBy('cashReceived')}
                  className={`${inputClass(err('cashReceived'))} pl-7 tabular-nums`}
                />
              </div>
            </Field>
            {emailField}
          </form>
        )}

        {paymentType === 'CHECK' && (
          <form onSubmit={handleCheckPayment} className="space-y-4" noValidate>
            <Field id="checkNumber" label="Check number" error={err('checkNumber')}>
              <input
                id="checkNumber"
                name="checkNumber"
                inputMode="text"
                autoCapitalize="characters"
                autoComplete="off"
                value={checkNumber}
                onChange={(e) => {
                  setCheckNumber(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''));
                  clearError('checkNumber');
                }}
                disabled={isProcessing}
                aria-invalid={!!err('checkNumber')}
                aria-describedby={describedBy('checkNumber')}
                className={`${inputClass(err('checkNumber'))} tabular-nums`}
              />
            </Field>
            {emailField}
          </form>
        )}
      </div>

      {/* STICKY SUBMIT: the amount is always on the button */}
      <div className="sticky bottom-0 border-t border-slate-200 bg-white p-4 pb-safe">
        <Button
          variant="success"
          size="lg"
          block
          className="!min-h-14 text-lg"
          loading={isProcessing}
          disabled={cardBlocked}
          onClick={() => submit()}
        >
          {payLabel}
        </Button>
      </div>
    </div>
  );
}

// ---------------- SUB COMPONENTS ----------------

function ReceiptStatus({ state }: { state: ReceiptState }) {
  if (state === 'none') return null;
  if (state === 'creating') {
    return (
      <div className="mt-2 flex items-center gap-2 text-sm text-slate-700">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Creating sales receipt in QuickBooks…
      </div>
    );
  }
  if (state === 'created') {
    return (
      <div className="mt-2 flex items-center gap-2 text-sm text-green-800">
        <Check className="h-4 w-4" aria-hidden /> Sales receipt created in QuickBooks
      </div>
    );
  }
  if (state === 'failed') {
    return (
      <div className="mt-2 max-w-xs text-sm text-red-800">
        <span className="font-semibold">The sales receipt couldn&apos;t be created.</span> The payment is saved. Open the sync panel to retry.
      </div>
    );
  }
  return (
    <div className="mt-2 max-w-xs text-sm text-amber-800">
      Sales receipt saved on this phone — it&apos;s sent to QuickBooks automatically.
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
                : status === 'loading' ? 'bg-slate-200 text-slate-800'
                : status === 'error' ? 'bg-red-100 text-red-600'
                : 'bg-slate-100 text-slate-500'
            }`}>
              {status === 'success' ? <Check className="h-4 w-4" aria-hidden />
                : status === 'loading' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                : status === 'error' ? <AlertCircle className="h-4 w-4" aria-hidden />
                : <Icon className="h-3.5 w-3.5" aria-hidden />}
            </span>
            <span className={status === 'pending' ? 'text-slate-500' : status === 'error' ? 'text-red-800' : 'text-slate-900'}>
              {label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function MerchantStatus({ phase, merchant, notice, expiresAt, onRetry }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!expiresAt) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [expiresAt]);

  if (phase === 'connecting' || phase === 'idle') {
    return (
      <div className="flex items-center gap-2 rounded-xl bg-slate-100 p-3 text-sm text-slate-700">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Connecting to PayTrace…
      </div>
    );
  }
  if (phase === 'checking-qb') {
    return (
      <div className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
        {notice && <p>{notice}</p>}
        <p className="mt-1 flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Checking QuickBooks connection…</p>
      </div>
    );
  }
  if (phase === 'unavailable') {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
        {notice}
        <Button block className="mt-2" onClick={onRetry}>
          <RefreshCw className="h-4 w-4" aria-hidden /> Try again
        </Button>
      </div>
    );
  }

  const secondsLeft = expiresAt ? Math.max(0, Math.ceil((expiresAt - now) / 1000)) : null;
  return (
    <div className="space-y-2">
      {notice && <div className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{notice}</div>}
      <div className="flex items-center justify-between text-sm text-slate-600">
        <span className="flex items-center gap-1.5"><LockKeyhole className="h-4 w-4" aria-hidden /> Secure payment · <b>{merchant}</b></span>
        {merchant === 'PayTrace' && secondsLeft !== null && phase === 'ready' && (
          <span className={secondsLeft <= 60 ? 'font-semibold text-amber-800' : ''} aria-label={`Secure form expires in ${Math.floor(secondsLeft / 60)} minutes ${secondsLeft % 60} seconds`}>
            Form expires in {String(Math.floor(secondsLeft / 60)).padStart(2, '0')}:{String(secondsLeft % 60).padStart(2, '0')}
          </span>
        )}
      </div>
    </div>
  );
}
