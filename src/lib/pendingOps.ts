// Prevents "flicker back" after an optimistic click: a poll that STARTED before the click can return the
// old status and overwrite the screen for a second. Pending actions are remembered for a short time and
// re-applied on top of every server response until the server agrees (or the action fails / times out).
const TTL_MS = 10000;
const status = new Map<number, { status: string; until: number }>();
const removed = new Map<number, number>();

export function setPendingStatus(id: number, s: string) { status.set(Number(id), { status: s, until: Date.now() + TTL_MS }); }
export function setPendingRemoved(ids: number[]) { const u = Date.now() + TTL_MS; ids.forEach(i => removed.set(Number(i), u)); }
export function clearPending(ids: number[]) { ids.forEach(i => { status.delete(Number(i)); removed.delete(Number(i)); }); }

export function reconcile<T extends { id: number; status: string }>(list: T[]): T[] {
  const now = Date.now();
  const out: T[] = [];
  for (const o of list) {
    const id = Number(o.id);
    const r = removed.get(id);
    if (r !== undefined) { if (r > now) continue; removed.delete(id); }
    const p = status.get(id);
    if (p) {
      if (p.until <= now || o.status === p.status) status.delete(id);
      else { out.push({ ...o, status: p.status }); continue; }
    }
    out.push(o);
  }
  return out;
}
