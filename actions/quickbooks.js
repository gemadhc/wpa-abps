import { authFetch } from '../lib/auth';
import { apiRequest, messageFromBody } from '../lib/api';

const office = process.env.OFFICE;
const quickbooks = process.env.QUICKBOOKS;
const token_server = process.env.TOKEN_SERVER;

// login token + automatic renewal (lib/auth.tsx)
const fetchWithJWT = (url, options = {}) => authFetch(url, options);

// Calls to our own API go through fetchWithJWT: the API now requires the
// login token on /quickbooks and /backflow. (token_server is Intuit's card
// tokenization endpoint and must NOT receive our token, so it stays plain fetch.)

const token = (card) =>
  fetch(`${token_server}`, {
    method: "POST",
    body: JSON.stringify(card),
    headers: {
      "Content-Type": "application/json",
    },
  });

// idempotencyKey: one per payment attempt. The API passes it to Intuit as the
// Request-Id, so retrying the same attempt can never charge the card twice.
const charge = (chargeBodyWithToken, idempotencyKey) =>
  fetchWithJWT(`${quickbooks}/charge/create`, {
    method: "POST",
    body: JSON.stringify(chargeBodyWithToken),
    headers: {
      "Content-Type": "application/json",
      ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
    },
  });

/** The QuickBooks connection status as the API answers it. Rejects with an ApiError. */
export const isConnected = () =>
  apiRequest(`${quickbooks}/check/is_connected`, { fallback: "Couldn't check the QuickBooks connection" });

/** true when QuickBooks Payments can take a card right now. Never throws. */
export async function quickbooksAvailable(timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchWithJWT(`${quickbooks}/check/is_connected`, { method: "GET", signal: controller.signal });
    if (!res.ok) return false;
    let data = await res.json();
    if (typeof data === "string") data = JSON.parse(data); // the API answers with a JSON string
    return data?.connected === true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export async function createToken(card) {
	const mycard = {
	  card: {
	    name: card.cardName,
	    number: card.cardNumber.replace(/\s/g, ''),
	    expMonth: card.expiryMonth,
	    expYear: card.expiryYear,
	    cvc: card.cvv
	  }
	};
  const res = await token(mycard);
  return await res.json();
}

/**
 * Charge a tokenized card. Throws an Error with:
 *   err.answered = false  -> no response (connection lost / timeout): the
 *                            charge may have happened; retry with the SAME key
 *   err.answered = true   -> the server answered with an error: not charged
 */
export async function createCharge(chargeBodyWithToken, idempotencyKey) {
  let res;
  try {
    res = await charge(chargeBodyWithToken, idempotencyKey);
  } catch (err) {
    const e = new Error("No response from the payment server");
    e.answered = false;
    throw e;
  }
  if (res.status === 409) {
    // the first attempt with this key is still running: ask again, same key
    const e = new Error("The payment is still being processed");
    e.answered = false;
    throw e;
  }
  if (!res.ok) {
    const message = messageFromBody(await res.json().catch(() => null)) || "The card was not charged";
    const e = new Error(message);
    e.answered = true;
    e.status = res.status;
    throw e;
  }
  const data = await res.json();
  return JSON.parse(data).response;
}

// the QuickBooks routes answer with a JSON *string* of { response }
const unwrap = (data) => (typeof data === "string" ? JSON.parse(data) : data)?.response;

export async function createSalesReceipt(salesBody, invoiceID) {
  const response = unwrap(
    await apiRequest(`${quickbooks}/salesreceipt/create`, { method: "POST", body: salesBody, fallback: "Failed to create sales receipt" })
  );
  const receipt = response?.SalesReceipt;
  if (!receipt) return response;
  await apiRequest(`${office}/invoices/inQuickbooks`, {
    method: "POST",
    body: { docNum: receipt.DocNumber, quickbooksID: receipt.Id, invoiceID, type: "SALES RECEIPT" },
    fallback: "The receipt was created but couldn't be linked to the invoice",
  });
  return receipt;
}

export const emailSalesReceipt = (id, email) =>
  apiRequest(`${quickbooks}/salesreceipt/send`, {
    method: "POST",
    body: { salesID: id, email },
    fallback: "Failed to send sales receipt email",
  });

export const getQuickbooksItems = async () =>
  unwrap(await apiRequest(`${quickbooks}/items`, { fallback: "Couldn't load the QuickBooks items" }))?.Item;

export const processCash = () => {}
export const processCheck = () =>{}