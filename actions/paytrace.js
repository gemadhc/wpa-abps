import { authFetch } from '../lib/auth';
import { saleOutcomeFromStatus } from '../helpers/payments';

const office = process.env.OFFICE;
const TIMEOUT_MS = 15000;

/** Client key for PayTrace's secure fields. Throws if PayTrace isn't available. */
export async function requestClientKey() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await authFetch(`${office}/paytrace`, { method: 'GET', signal: controller.signal });
    const data = await res.json().catch(() => null);
    const clientKey = data?.data?.clientKey;
    if (!res.ok || !clientKey) throw new Error(data?.message || 'PayTrace is not available right now');
    return { clientKey, protectUrl: data?.protectUrl };
  } catch (err) {
    if (err?.name === 'AbortError') throw new Error('PayTrace took too long to answer');
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Charge the card through PayTrace. Never throws for an answer from the
 * server; returns { outcome, message, transactionId, answered }.
 *   answered = false: no answer (dropped connection) or still processing ->
 *   retry with the SAME body and key; the API replays the first result.
 * No client-side timeout: aborting a sale that's in progress would only turn
 * an answer into "unknown".
 */
export async function createPayTraceSale(body, idempotencyKey) {
  let res;
  try {
    res = await authFetch(`${office}/paytrace/sale`, {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
    });
  } catch {
    return { answered: false, outcome: 'unknown', message: 'No answer from the payment server' };
  }
  if (res.status === 409) {
    return { answered: false, outcome: 'unknown', message: 'The payment is still being processed' };
  }
  const data = await res.json().catch(() => null);
  return {
    answered: true,
    outcome: data?.outcome || saleOutcomeFromStatus(res.status),
    message: data?.message,
    transactionId: data?.transactionId,
    status: res.status,
  };
}
