import { NextResponse, after } from 'next/server';
import { isStaffAuthorized } from '@/lib/staffAuth';
import { isOwnerAuthorized } from '@/lib/ownerAuth';
import { readState, updateState } from '@/lib/appState';
import { broadcastPing } from '@/lib/live';
import { WAITER_CALLS_KEY, type WaiterCall } from '@/app/api/waiter-call/route';

export const dynamic = 'force-dynamic';
const CALL_TTL_MS = 10 * 60 * 1000;

async function authorized(req: Request) {
  return (await isStaffAuthorized(req)) || (await isOwnerAuthorized(req));
}

export async function GET(req: Request) {
  if (!(await authorized(req))) return NextResponse.json({ success: false }, { status: 401 });
  try {
    const row = await readState<{ list: WaiterCall[] }>(WAITER_CALLS_KEY);
    const now = Date.now();
    const calls = (row?.value.list || []).filter(c => now - c.at < CALL_TTL_MS);
    return NextResponse.json({ success: true, calls }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ success: true, calls: [] });
  }
}

// Staff dismisses a call: { table }
export async function POST(req: Request) {
  if (!(await authorized(req))) return NextResponse.json({ success: false }, { status: 401 });
  try {
    const { table } = await req.json();
    const cleanTable = String(table || '').trim();
    await updateState<{ list: WaiterCall[] }, void>(WAITER_CALLS_KEY, () => ({ list: [] }), (v) => {
      v.list = (Array.isArray(v.list) ? v.list : []).filter(c => c.table !== cleanTable);
    });
    after(() => broadcastPing('alerts'));
    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ success: false }, { status: 503 });
  }
}
