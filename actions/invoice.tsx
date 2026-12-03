import { apiRequest } from '../lib/api';
const server = process.env.SERVER;
const office = process.env.OFFICE;

// Failures reject with an ApiError (lib/api.ts).

export const requestBilling = async (id) => {
  const data = await apiRequest<{ Billing?: unknown[] }>(`${server}/invoice/billing?` + new URLSearchParams({ id }), {
    fallback: "Couldn't load the billing details",
  });
  return data?.Billing?.length ? data.Billing[0] : null;
};

export const requestInvoice = async (id) => {
  const data = await apiRequest<{ invoice?: unknown }>(`${server}/invoice?` + new URLSearchParams({ id }), {
    fallback: "Couldn't load the invoice",
  });
  return data?.invoice;
};

export const requestItems = async (id) => {
  const data = await apiRequest<{ list?: unknown[] }>(`${server}/invoice/lineitems?` + new URLSearchParams({ id }), {
    fallback: "Couldn't load the line items",
  });
  return data?.list;
};

export const updateItem = (id, obj) =>
  apiRequest(`${office}/lineitems`, { method: 'PUT', body: { id, obj }, fallback: "Couldn't update the line item" });

export const removeItem = (id) =>
  apiRequest(`${office}/lineitems`, { method: 'DELETE', body: { id }, fallback: "Couldn't remove the line item" });

export const requestQuickbooksID = (customerID) =>
  apiRequest(`${office}/customers/quickbooksID?` + new URLSearchParams({ customerID }), {
    fallback: "Couldn't look up the QuickBooks customer",
  });

export const createItem = (invoiceID) =>
  apiRequest(`${office}/lineitems`, { method: 'POST', body: { invoiceID }, fallback: "Couldn't add the line item" });

export const updateStatus = (id, newStatus) =>
  apiRequest(`${office}/invoices/status`, { method: 'PUT', body: { id, newStatus }, fallback: "Couldn't update the invoice status" });

export const updateLineItemStatus = (item) =>
  apiRequest(`${office}/lineitems/sync`, { method: 'PUT', body: { item }, fallback: "Couldn't update the line item" });
