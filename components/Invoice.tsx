'use client';

import { useState, useEffect } from 'react';
import { Dialog } from '@headlessui/react';
import { X, RotateCcw, Ban, DollarSign } from 'lucide-react';

import LineItems from './LineItems';
import PaymentApp, { PaymentLock } from './PaymentApp';
import { Button, ConfirmDialog, IconButton } from './ui';
import { updateInvoiceStatus } from "../lib/invoice_db";
import { syncInvoices } from "../lib/sync";
import { requestQuickbooksID } from "../actions/invoice";
import { getMeta, setMeta } from "../lib/db";
import { reportError } from "../lib/api";
import { toast } from "../lib/toast";
import { money } from "../lib/format";

const STATUS_STYLES: Record<string, string> = {
  PAID: "bg-green-100 text-green-800",
  VOID: "bg-red-100 text-red-800",
  VOIDED: "bg-red-100 text-red-800",
  SCHEDULED: "bg-slate-100 text-slate-800",
};

export default function Invoice({
  items = [],
  billing,
  invoice,
  reload,
  address,
  reloadItems,
  loadingItems = true
}) {
  const [statusLoading, setStatusLoading] = useState(false);
  const [openPaymentDialog, setOpenPaymentDialog] = useState(false);
  const [confirmVoid, setConfirmVoid] = useState(false);
  const [mycustomer, setMyCustomer] = useState(null);
  const [paymentLock, setPaymentLock] = useState<PaymentLock>(null);
  const [confirmClosePayment, setConfirmClosePayment] = useState(false);

  const closePayment = () => { setOpenPaymentDialog(false); setPaymentLock(null); };
  // X button, tapping outside, Escape: never mid-charge; ask first if a charge is unconfirmed
  const requestClosePayment = () => {
    if (paymentLock === 'processing') return;
    if (paymentLock === 'unconfirmed') return setConfirmClosePayment(true);
    closePayment();
  };

  const isVoided = ["VOID", "VOIDED"].includes(String(invoice?.status || '').toUpperCase());
  const isPaid = String(invoice?.status || '').toUpperCase() === 'PAID';

  const total = items.reduce((sum, itm) => {
    if (itm.action === "REMOVE") return sum;
    return sum + itm.quantity * itm.unitPriceDefined;
  }, 0);

  // The customer's QuickBooks id enables payments. It's saved on the phone
  // (also by the day download), so cash/check can be taken offline.
  useEffect(() => {
    if (!invoice?.customerID) return;
    const key = `qbCustomer:${invoice.customerID}`;
    getMeta(key).then((saved) => { if (saved) setMyCustomer(saved); }).catch(() => {});
    if (!navigator.onLine) return;
    requestQuickbooksID(invoice.customerID).then((data) => {
      const id = data?.Customer?.[0]?.quickbooksID;
      if (id) {
        setMyCustomer(id);
        setMeta(key, id).catch(() => {});
      }
    }).catch(() => {});
  }, [invoice]);

  // ---------------- ACTIONS ----------------
  const setStatus = async (status: string) => {
    setStatusLoading(true);
    try {
      await updateInvoiceStatus(invoice.id, status);
      toast(status === 'VOID' ? 'Invoice voided' : 'Invoice restored');
      syncInvoices().catch(() => {});
      await reload();
    } catch (err) {
      reportError(err, "Couldn't change the invoice status. Try again.");
    } finally {
      setStatusLoading(false);
      setConfirmVoid(false);
    }
  };

  // Why payment isn't possible right now (null = it is). Cash/check work offline;
  // the payment screen itself explains that cards need signal.
  const paymentBlocked =
    isPaid ? 'This invoice is already paid.'
    : isVoided ? 'This invoice is void.'
    : total <= 0 ? 'Add the work performed before taking payment.'
    : !mycustomer ? "This customer isn't linked to QuickBooks yet. Ask the office to link them, then reopen the stop with signal."
    : null;

  return (
    <div className="space-y-3 text-slate-900">
      {/* HEADER */}
      <div className="flex items-center justify-between rounded-2xl bg-white px-4 py-3">
        <p className="text-lg font-semibold">Invoice #{invoice.id}</p>
        <span className={`rounded-full px-3 py-1 text-sm font-bold ${STATUS_STYLES[String(invoice.status).toUpperCase()] || "bg-slate-100 text-slate-800"}`}>
          {statusLoading ? "Updating…" : invoice.status}
        </span>
      </div>

      {/* PAYMENT */}
      <div className="rounded-2xl bg-white p-4">
        <div className="mb-3 flex items-baseline justify-between">
          <span className="text-base font-semibold">Total</span>
          <span className="text-2xl font-bold">{money(total)}</span>
        </div>
        <Button
          variant="success"
          size="lg"
          block
          disabled={!!paymentBlocked}
          onClick={() => setOpenPaymentDialog(true)}
        >
          <DollarSign className="h-5 w-5" aria-hidden /> Take payment
        </Button>
        {paymentBlocked && <p className="mt-2 text-sm text-slate-700">{paymentBlocked}</p>}
      </div>

      {/* BILLING */}
      <div className="rounded-2xl bg-white px-4 py-3 text-sm">
        <p className="mb-1 text-base font-semibold">Billing to</p>
        {billing ? (
          <p className="leading-relaxed text-slate-700">
            {billing.name}<br />
            {billing.street}<br />
            {billing.city}, {billing.state} {billing.zipcode}<br />
            {billing.phone}<br />
            {billing.email}
          </p>
        ) : (
          <p className="text-slate-600">No billing info</p>
        )}
      </div>

      {/* LINE ITEMS */}
      <div className="rounded-2xl bg-white px-4 py-3">
        <p className="mb-2 text-base font-semibold">Work performed</p>
        <LineItems
          items={items}
          invoiceID={invoice.id}
          reloadItems={reloadItems}
        />
      </div>

      {/* VOID / RESTORE (rare, kept below the work) */}
      {!isPaid && (
        isVoided ? (
          <Button variant="secondary" block loading={statusLoading} onClick={() => setStatus('Scheduled')}>
            <RotateCcw className="h-4 w-4" aria-hidden /> Restore invoice
          </Button>
        ) : (
          <Button variant="secondary" block className="!text-red-700" onClick={() => setConfirmVoid(true)}>
            <Ban className="h-4 w-4" aria-hidden /> Void invoice
          </Button>
        )
      )}

      <ConfirmDialog
        open={confirmVoid}
        title="Void this invoice?"
        tone="danger"
        confirmLabel="Void invoice"
        busy={statusLoading}
        onConfirm={() => setStatus('VOID')}
        onCancel={() => setConfirmVoid(false)}
      >
        The customer won&apos;t be charged for invoice #{invoice.id}. You can restore it later.
      </ConfirmDialog>

      {/* PAYMENT DIALOG */}
      <Dialog
        open={openPaymentDialog}
        onClose={requestClosePayment}
        className="relative z-50"
      >
        <div className="fixed inset-0 bg-black/30" aria-hidden />

        <div className="fixed inset-0 flex items-center justify-center sm:p-4 text-black">
          <Dialog.Panel className="flex h-[100dvh] w-full flex-col overflow-y-auto bg-white sm:h-auto sm:max-h-[90dvh] sm:max-w-md sm:rounded-2xl">
            <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white px-4 pt-safe">
              <Dialog.Title className="py-3 text-lg font-semibold">Take payment</Dialog.Title>
              <IconButton
                label={paymentLock === 'processing' ? "Can't close while the card is being charged" : 'Close payment'}
                onClick={requestClosePayment}
                disabled={paymentLock === 'processing'}
              >
                <X className="h-6 w-6" />
              </IconButton>
            </div>

            <PaymentApp
              amount={total}
              invoiceID={invoice.id}
              lineItems={items}
              billing={billing}
              address={address}
              invoice={invoice}
              customer={mycustomer}
              reload={() => reload()}
              closeMe={closePayment}
              onLockChange={setPaymentLock}
            />
          </Dialog.Panel>
        </div>
      </Dialog>

      {/* closing with a card charge that isn't confirmed would forget it */}
      <ConfirmDialog
        open={confirmClosePayment}
        title="Close with an unconfirmed charge?"
        tone="danger"
        confirmLabel="Close anyway"
        cancelLabel="Stay and finish the payment"
        onConfirm={() => { setConfirmClosePayment(false); closePayment(); }}
        onCancel={() => setConfirmClosePayment(false)}
      >
        The card may already have been charged for invoice #{invoice.id}. Stay and tap
        <strong> “Check payment”</strong> (or follow the instructions on screen) so the card isn&apos;t
        charged twice. If you close, call the office before taking payment again.
      </ConfirmDialog>
    </div>
  );
}
