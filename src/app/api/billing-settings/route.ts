import { NextResponse } from 'next/server';
import { isOwnerAuthorized } from '@/lib/ownerAuth';
import { updateState } from '@/lib/appState';
import { BillingSettings, DEFAULT_BILLING, normalizeBilling } from '@/lib/billing';
import { loadBilling } from '@/lib/billingServer';
import { audit } from '@/lib/audit';

const KEY = 'billing_settings';

// Public: billing screens need the AC charge and day-start hour.
export async function GET() {
  return NextResponse.json({ success: true, settings: await loadBilling() }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(req: Request) {
  if (!(await isOwnerAuthorized(req))) {
    return NextResponse.json({ success: false, message: 'Only the owner can change billing settings.' }, { status: 403 });
  }
  const body = await req.json().catch(() => ({}));
  const next = normalizeBilling(body);
  if (next.acEnabled && next.acValue <= 0) {
    return NextResponse.json({ success: false, message: 'Enter the AC charge amount (or turn the AC charge off).' }, { status: 400 });
  }
  await updateState<BillingSettings, void>(KEY, () => ({ ...DEFAULT_BILLING }), (v) => { Object.assign(v, next); });
  try { await audit('owner', 'billing_settings_changed', { ...next }); } catch {}
  return NextResponse.json({ success: true, settings: next });
}
