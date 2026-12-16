'use client';

import { useState, useEffect } from 'react';
import { Pencil, Trash2, PlusCircle, X } from 'lucide-react';
import { Dialog } from '@headlessui/react';
import { getQuickbooksItems } from "../actions/quickbooks.js"
import { removeLineItem, createLineItem, updateLineItem } from "@/lib/lineitem_db"
import { syncLineItems } from "@/lib/sync"
import { reportError } from "@/lib/api"
import { toast } from "@/lib/toast"
import { money } from "@/lib/format"
import { Button, ConfirmDialog, IconButton } from "./ui"

const inputClass = "mt-1 min-h-11 w-full rounded-xl border border-slate-300 px-3 text-base";

function EditForm({ lineItem, invoiceID, reloadItems, onClose }) {
  const [itemOptions, setItemOptions] = useState([]);
  const [message, setMessage] = useState(null)
  const [formData, setFormData] = useState({
    description: "",
    quantity: 1,
    unitPriceDefined: 0.01,
    taxable: false,
    notes: "",
    qb_id: "",
    item: "",
  });

  useEffect(() => {
    getQuickbooksItems()
      .then((data) => setItemOptions(data || []))
      // offline or QuickBooks not connected: the picker stays empty, nothing else breaks
      .catch((err) => console.warn("QuickBooks items unavailable:", err?.message));
  }, []);

  useEffect(() => {
    if (!lineItem) return;
    setFormData({
      ...lineItem,
      description: lineItem.description || "",
      quantity: Number(lineItem.quantity ?? 0.5),
      unitPriceDefined: Number(lineItem.unitPriceDefined ?? 0.01),
      taxable: lineItem.taxable || false,
      notes: lineItem.notes || "",
      qb_id: lineItem.qb_id || "",
      item: lineItem.item || "",
    });
  }, [lineItem]);

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    setFormData(prev => {
      let updated;
      if (type === "checkbox") {
        updated = { ...prev, [name]: checked };
      } else if (name == "quantity" || name == "unitPriceDefined") {
        updated = { ...prev, [name]: value == 0 ? '' : value };
      } else {
        updated = { ...prev, [name]: String(value).replace(/^0+(?!$)/, "") };
      }

      if (name === "qb_id") {
        const selected = itemOptions.find(opt => opt.Id === value);
        if (selected) {
          updated.qb_id = selected.Id;
          updated.item = selected.Description;
          updated.description = selected.Name;
          updated.unitPriceDefined = Number(selected.UnitPrice ?? 0);
        }
      }
      updated.amount = updated.quantity * updated.unitPriceDefined;
      return updated;
    });
  };

  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setMessage(null)
    if (formData.quantity == '' || formData.quantity == 0) return setMessage("Enter a quantity.");
    if (formData.unitPriceDefined == 0 || formData.unitPriceDefined == '') return setMessage("Enter a unit price.");
    setSaving(true);
    try {
      await updateLineItem(invoiceID, formData);
      toast('Line item saved');
      syncLineItems().catch(() => {});
      await reloadItems();
      onClose();
    } catch (err) {
      reportError(err, "Couldn't save the line item. Try again.");
    } finally {
      setSaving(false);
    }
  };

  const total = (formData.quantity * formData.unitPriceDefined) || 0;

  return (
    <form onSubmit={handleSubmit} className="space-y-4 px-5 pb-safe text-slate-900">
      {message && <div role="alert" className="rounded-xl bg-amber-100 p-3 text-sm text-amber-900">{message}</div>}

      <label className="block text-sm font-semibold">
        Item
        <select name="qb_id" onChange={handleChange} className={inputClass} value={formData.qb_id}>
          <option value="">{itemOptions.length ? 'Select an item' : 'Items load when online'}</option>
          {itemOptions.map(opt => (
            <option key={opt.Id} value={opt.Id}>{opt.Name}</option>
          ))}
        </select>
      </label>

      <label className="block text-sm font-semibold">
        Description
        <textarea name="description" value={formData.description} onChange={handleChange} rows={3} className={`${inputClass} py-2`} />
      </label>

      <div className="grid grid-cols-2 gap-3">
        <label className="block text-sm font-semibold">
          Quantity
          <input type="number" inputMode="decimal" name="quantity" min={1} step={0.5} value={formData.quantity} onChange={handleChange} className={inputClass} />
        </label>
        <label className="block text-sm font-semibold">
          Unit price
          <input type="number" inputMode="decimal" name="unitPriceDefined" min="0.01" step="0.01" value={formData.unitPriceDefined} onChange={handleChange} className={inputClass} />
        </label>
      </div>

      <label className="flex min-h-11 items-center gap-3 text-base">
        <input type="checkbox" name="taxable" checked={formData.taxable} onChange={handleChange} className="h-6 w-6 accent-slate-800" />
        Taxable
      </label>

      <div className="flex justify-between rounded-xl bg-slate-100 p-3 font-semibold">
        <span>Line total</span>
        <span>{money(total)}</span>
      </div>

      <Button type="submit" size="lg" block loading={saving}>Save changes</Button>
    </form>
  );
}

export default function LineItems({ items: initialItems = [], invoiceID, reloadItems }) {
  const [items, setItems] = useState(initialItems);
  const [removingId, setRemovingId] = useState<number | null>(null)
  const [confirmRemove, setConfirmRemove] = useState(null)
  const [creating, setCreating] = useState(false)
  const [selectedItem, setSelectedItem] = useState(null);

  useEffect(() => { setItems(initialItems); }, [initialItems]);

  const handleRemove = async () => {
    const itm = confirmRemove;
    if (!itm) return;
    setRemovingId(itm.id)
    try {
      await removeLineItem(itm.id, invoiceID)
      toast('Line item removed')
      syncLineItems().catch(() => {})
      await reloadItems();
    } catch (err) {
      reportError(err, "Couldn't remove the line item. Try again.");
    } finally {
      setRemovingId(null)
      setConfirmRemove(null)
    }
  };

  const handleAddNewItem = async () => {
    setCreating(true)
    try {
      await createLineItem(invoiceID)
      syncLineItems().catch(() => {})
      await reloadItems();
    } catch (err) {
      reportError(err, "Couldn't add a line item. Try again.");
    } finally {
      setCreating(false)
    }
  };

  const visible = items.filter((itm) => itm?.action !== "REMOVE");

  return (
    <div>
      <Dialog open={!!selectedItem} onClose={() => setSelectedItem(null)} className="relative z-50">
        <div className="fixed inset-0 bg-black/50" aria-hidden />
        <div className="fixed inset-0 flex items-end justify-center sm:items-center sm:p-4">
          <Dialog.Panel className="max-h-[95dvh] w-full overflow-y-auto rounded-t-2xl bg-white sm:max-w-md sm:rounded-2xl">
            <div className="mb-3 flex items-center justify-between border-b border-slate-200 px-5 py-2">
              <Dialog.Title className="text-lg font-semibold">Edit line item</Dialog.Title>
              <IconButton label="Close" onClick={() => setSelectedItem(null)}><X className="h-6 w-6" /></IconButton>
            </div>
            <EditForm
              lineItem={selectedItem}
              invoiceID={invoiceID}
              reloadItems={reloadItems}
              onClose={() => setSelectedItem(null)}
            />
          </Dialog.Panel>
        </div>
      </Dialog>

      <ConfirmDialog
        open={!!confirmRemove}
        title="Remove this line item?"
        tone="danger"
        confirmLabel="Remove"
        busy={removingId != null}
        onConfirm={handleRemove}
        onCancel={() => setConfirmRemove(null)}
      >
        {confirmRemove?.item || confirmRemove?.description || 'This item'} will be taken off the invoice.
      </ConfirmDialog>

      {visible.length ? (
        <ul className="divide-y divide-slate-100">
          {visible.map((itm) => (
            <li key={itm.id} className="flex items-start gap-2 py-3">
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-slate-900">{itm.item || itm.description || 'Item'}</p>
                {itm.description && itm.item && <p className="text-sm text-slate-600">{itm.description}</p>}
                <p className="mt-1 text-sm text-slate-700">
                  {itm.quantity} × {money(itm.unitPriceDefined)} = <strong>{money(itm.quantity * itm.unitPriceDefined)}</strong>
                </p>
              </div>
              <IconButton label={`Edit ${itm.item || 'line item'}`} onClick={() => setSelectedItem(itm)} className="border border-slate-300 text-slate-800">
                <Pencil className="h-5 w-5" />
              </IconButton>
              <IconButton
                label={`Remove ${itm.item || 'line item'}`}
                disabled={removingId === itm.id}
                onClick={() => setConfirmRemove(itm)}
                className="border border-red-200 text-red-700"
              >
                <Trash2 className="h-5 w-5" />
              </IconButton>
            </li>
          ))}
        </ul>
      ) : (
        <p className="py-3 text-sm text-slate-600">No work added yet.</p>
      )}

      <Button variant="secondary" block className="mt-2" loading={creating} onClick={handleAddNewItem}>
        <PlusCircle className="h-5 w-5" aria-hidden /> Add line item
      </Button>
    </div>
  );
}
