"use client";
// Offline-safe KOT queue for staff devices. If the network drops while punching an order, the order is
// saved on the device and re-sent automatically when the connection returns. Each queued order carries
// an Idempotency-Key, so a retry can never create a duplicate in the kitchen.
const LS_KEY = 'wb_offline_orders';
const EVT = 'wb-offline-changed';

export type QueuedOrder = { key: string; body: unknown; ts: number };

function read(): QueuedOrder[] {
  try { const v = JSON.parse(localStorage.getItem(LS_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}
function write(list: QueuedOrder[]) {
  try { localStorage.setItem(LS_KEY, JSON.stringify(list)); } catch {}
  window.dispatchEvent(new Event(EVT));
}

export const newKey = () =>
  (typeof crypto !== 'undefined' && 'randomUUID' in crypto) ? crypto.randomUUID() : `k-${Date.now()}-${Math.random().toString(36).slice(2)}`;
export const pendingCount = () => (typeof window === 'undefined' ? 0 : read().length);
export const onQueueChange = (fn: () => void) => { window.addEventListener(EVT, fn); return () => window.removeEventListener(EVT, fn); };

export function enqueueOrder(key: string, body: unknown) {
  const list = read();
  if (!list.some(q => q.key === key)) list.push({ key, body, ts: Date.now() });
  write(list);
}

/** True when the failure is a connectivity problem (worth queueing), not a server rejection. */
export const isNetworkError = (e: unknown) =>
  e instanceof TypeError || (typeof navigator !== 'undefined' && !navigator.onLine);

let flushing = false;
/** Sends queued orders in order. Returns how many were delivered. */
export async function flushQueue(): Promise<number> {
  if (flushing || typeof window === 'undefined') return 0;
  flushing = true;
  let sent = 0;
  try {
    for (const q of read()) {
      try {
        const res = await fetch('/api/orders', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Idempotency-Key': q.key },
          body: JSON.stringify(q.body),
        });
        // Delivered, or permanently rejected (bad request): drop it. Auth / rate-limit / server errors: keep & retry later.
        const permanent = res.ok || (res.status >= 400 && res.status < 500 && ![401, 403, 408, 429].includes(res.status));
        if (!permanent) break;
        write(read().filter(x => x.key !== q.key));
        if (res.ok) sent++;
      } catch {
        break; // still offline
      }
    }
  } finally {
    flushing = false;
  }
  return sent;
}
