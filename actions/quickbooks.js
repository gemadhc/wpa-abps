import { getToken as getAuthToken } from './session.js'; 
import { authFetch } from '../lib/auth';

const server = process.env.SERVER;
const office = process.env.OFFICE;
const quickbooks = process.env.QUICKBOOKS;
const token_server = process.env.TOKEN_SERVER;

// login token + automatic renewal (lib/auth.tsx)
const fetchWithJWT = (url, options = {}) => authFetch(url, options);

// Calls to our own API go through fetchWithJWT: the API now requires the
// login token on /quickbooks and /backflow. (token_server is Intuit's card
// tokenization endpoint and must NOT receive our token, so it stays plain fetch.)

const items = () => 
	fetchWithJWT(`${quickbooks}/items`, {
    	method: "GET",
    	credentials: "include"
 });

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

const salesReceipt = (salesBody) =>
  fetchWithJWT(`${quickbooks}/salesreceipt/create`, {
    method: "POST",
    body: JSON.stringify(salesBody),
    headers: {
      "Content-Type": "application/json",
    },
  });
  
const sendReceipt = (id, email) =>
  fetchWithJWT(`${quickbooks}/salesreceipt/send`, {
    method: "POST",
    body: JSON.stringify({ salesID: id, email }),
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      "request-Id": "1234", // Optional — can be generated dynamically if needed
    },
  });

const flagAsAdded = (docNumber, quickbooksID, invoiceID, type) => {
  console.log("Flagging as added:", docNumber, quickbooksID, invoiceID, type);
  return fetchWithJWT(`${office}/invoices/inQuickbooks`, {
    method: "POST",
    body: JSON.stringify({
      docNum: docNumber,
      quickbooksID: quickbooksID,
      invoiceID: invoiceID,
      type: type
    }),
    headers: {
      "Content-Type": "application/json",
    },
  });
};

const isConnectedRequest = () =>
  fetchWithJWT(`${quickbooks}/check/is_connected`, {
    method: "GET"
  });

export const isConnected = () => {
  return new Promise(async( resolve, reject) =>{
    try {
      const response = await isConnectedRequest();
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Failed to delete employee");
      resolve( data) ;
    } catch (err) {
      throw err;
    }
  }) 
}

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
    let message = "The card was not charged";
    try { message = JSON.parse(await res.json()).message || message; } catch {}
    const e = new Error(message);
    e.answered = true;
    e.status = res.status;
    throw e;
  }
  const data = await res.json();
  return JSON.parse(data).response;
}

export async function createSalesReceipt(salesBody, invoiceID) {
  console.log("creating sales: ", salesBody, invoiceID)
  const res = await salesReceipt(salesBody);
  if (!res.ok) throw new Error("Failed to create sales receipt");
  const data = await res.json(); 
  console.log("Sales created: ", data)
  if(JSON.parse(data).response.SalesReceipt){
    const myres = JSON.parse(data).response.SalesReceipt
    const res2 = await flagAsAdded(myres.DocNumber, myres.Id, invoiceID, "SALES RECEIPT")
    const data2 = await res2.json()
    return JSON.parse(data).response.SalesReceipt;
  }else{
     return JSON.parse(data).response;
  }
}

export async function emailSalesReceipt(id, email) {
  const res = await sendReceipt(id, email);
  if (!res.ok) throw new Error("Failed to send sales receipt email");
  return await res.json();
}


export const getQuickbooksItems = async () => {
	try {
	    const response = await items();
	    const data = await response.json();
	    if (!response.ok) {
	      throw new Error(data.message || "Failed to update stop");
	    }
	    return JSON.parse(data).response.Item
	} catch (err) {
	    // Always throw error so createAsyncThunk or calling code can catch it
	    throw err;
	} 
}

export const processCash = () => {}
export const processCheck = () =>{}