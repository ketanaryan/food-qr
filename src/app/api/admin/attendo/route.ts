import { NextResponse } from 'next/server';
import { isOwnerAuthorized } from '@/lib/ownerAuth';
import { readState, updateState } from '@/lib/appState';

// Staff, attendance, advances, leaves and payroll lock live in Supabase (app_state row "attendo"),
// so every device sees the same data and it is included in the nightly backup.
const KEY = 'attendo';
const ALLOWED = new Set([
  'hwb_attendo_staff',
  'hwb_attendo_attendance',
  'hwb_attendo_monthly_attendance_v3',
  'hwb_attendo_advances',
  'hwb_attendo_leaves',
  'hwb_attendo_logs',
  'hwb_attendo_locked',
]);
type Slices = { slices: Record<string, string> };

export async function GET(req: Request) {
  if (!(await isOwnerAuthorized(req))) return NextResponse.json({ success: false, message: 'Owner only' }, { status: 403 });
  try {
    const row = await readState<Slices>(KEY);
    return NextResponse.json({ success: true, slices: row?.value?.slices || {} }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e: any) {
    return NextResponse.json({ success: false, message: e?.message || 'read failed' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  if (!(await isOwnerAuthorized(req))) return NextResponse.json({ success: false, message: 'Owner only' }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const key = String(body.key || '');
  const value = typeof body.value === 'string' ? body.value : '';
  if (!ALLOWED.has(key)) return NextResponse.json({ success: false, message: 'Unknown key' }, { status: 400 });
  if (value.length > 800_000) return NextResponse.json({ success: false, message: 'Too large' }, { status: 413 });
  try { JSON.parse(value); } catch { return NextResponse.json({ success: false, message: 'Invalid data' }, { status: 400 }); }
  // When the client is only migrating its old local copy, never overwrite what the server already has.
  const onlyIfMissing = body.onlyIfMissing === true;
  try {
    const saved = await updateState<Slices, boolean>(KEY, () => ({ slices: {} }), (v) => {
      if (!v.slices) v.slices = {};
      if (onlyIfMissing && v.slices[key] !== undefined) return false;
      v.slices[key] = value;
      return true;
    });
    return NextResponse.json({ success: true, saved });
  } catch (e: any) {
    return NextResponse.json({ success: false, message: e?.message || 'save failed' }, { status: 500 });
  }
}
