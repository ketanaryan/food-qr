import { NextResponse, after } from 'next/server';
import { verifyTableToken } from '@/lib/security';
import { updateState } from '@/lib/appState';
import { broadcastPing } from '@/lib/live';

export const dynamic = 'force-dynamic';

export type WaiterCall = { table: string; at: number };
export const WAITER_CALLS_KEY = 'waiter_calls';
const CALL_TTL_MS = 10 * 60 * 1000;
const REPEAT_COOLDOWN_MS = 20 * 1000;

// Guest taps "Call waiter". Verified by the signed table token; stored server-side (not a public
// broadcast), so nobody can spam fake alerts onto the staff screens.
export async function POST(req: Request) {
  try {
    const { table, token } = await req.json();
    const cleanTable = String(table || '').trim().slice(0, 30);
    if (!cleanTable || !verifyTableToken(cleanTable, token || null)) {
      return NextResponse.json({ success: false, message: 'Invalid table session' }, { status: 403 });
    }

    const now = Date.now();
    const accepted = await updateState<{ list: WaiterCall[] }, boolean>(
      WAITER_CALLS_KEY,
      () => ({ list: [] }),
      (v) => {
        v.list = (Array.isArray(v.list) ? v.list : []).filter(c => now - c.at < CALL_TTL_MS);
        const existing = v.list.find(c => c.table === cleanTable);
        if (existing && now - existing.at < REPEAT_COOLDOWN_MS) return false;
        v.list = v.list.filter(c => c.table !== cleanTable);
        v.list.push({ table: cleanTable, at: now });
        return true;
      }
    );

    if (accepted) after(() => broadcastPing('alerts', { table: cleanTable }));
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error('waiter-call error:', err);
    return NextResponse.json({ success: false, message: 'Could not reach the waiter, please try again' }, { status: 503 });
  }
}
