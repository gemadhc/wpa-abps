import { authFetch } from '../lib/auth';

const office = process.env.OFFICE;
const TIMEOUT_MS = 8000;

/**
 * The merchant the field app charges cards through (office app: Management > Payment Merchants, "Field").
 * Returns { id, name, processor: 'PAYTRACE' | 'QUICKBOOKS', merchant: 'paytrace' | 'quickbooks' } or null
 * when it can't be read (the app then uses PayTrace first, as before).
 */
export async function requestFieldMerchant() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await authFetch(`${office}/merchants/channel/field`, { method: 'GET', signal: controller.signal });
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    return data?.merchant || null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
