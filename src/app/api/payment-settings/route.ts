import { NextResponse } from 'next/server';
import { isOwnerAuthorized } from '@/lib/ownerAuth';
import { readState, updateState } from '@/lib/appState';
import { DEFAULT_PAYMENT, PaymentSettings, UPI_RE, normalizePayment } from '@/lib/payment';
import { audit } from '@/lib/audit';

const KEY = 'payment_settings';

// Public: bills and guest pages need to know where to send the money.
export async function GET() {
  let settings = DEFAULT_PAYMENT;
  try {
    const row = await readState<PaymentSettings>(KEY);
    if (row) settings = normalizePayment(row.value);
  } catch { /* fall back to defaults */ }
  return NextResponse.json({ success: true, settings }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(req: Request) {
  if (!(await isOwnerAuthorized(req))) {
    return NextResponse.json({ success: false, message: 'Only the owner can change payment settings.' }, { status: 403 });
  }
  const body = await req.json().catch(() => ({}));
  const upiId = String(body.upiId || '').trim();
  if (!UPI_RE.test(upiId)) {
    return NextResponse.json({ success: false, message: 'Enter a valid UPI ID, e.g. hotel@okaxis' }, { status: 400 });
  }
  const next = normalizePayment({ ...body, upiId });
  if (body.mode === 'static' && next.mode !== 'static') {
    return NextResponse.json({ success: false, message: 'Upload your QR image first to use Static QR.' }, { status: 400 });
  }
  await updateState<PaymentSettings, void>(KEY, () => ({ ...DEFAULT_PAYMENT }), (v) => { Object.assign(v, next); });
  try { await audit('owner', 'payment_settings_changed', { upiId: next.upiId, mode: next.mode }); } catch {}
  return NextResponse.json({ success: true, settings: next });
}
