import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/serverSupabase';
import { withTimeout } from '@/lib/supabaseBreaker';
import { getClientIp } from '@/lib/env';
import { verifyBillSig } from '@/lib/security';

export const dynamic = 'force-dynamic';

// Public read-only endpoint behind the shareable /bill/[ids] page (sent to guests on WhatsApp).
// Returns ONLY what a printed bill shows: no phone numbers, no raw payment/CRM metadata.
const rate = new Map<string, { count: number; resetAt: number }>();
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of rate) if (v.resetAt <= now) rate.delete(k);
}, 60_000).unref?.();

export async function GET(req: Request) {
  const ip = getClientIp(req);
  const now = Date.now();
  const r = rate.get(ip);
  if (r && r.resetAt > now) {
    if (r.count >= 60) return NextResponse.json({ success: false, message: 'Too many requests' }, { status: 429 });
    r.count += 1;
  } else {
    rate.set(ip, { count: 1, resetAt: now + 60_000 });
  }

  // Each token is "<orderId>.<signature>"; unsigned / forged tokens are ignored, so bills cannot be enumerated.
  const ids = String(new URL(req.url).searchParams.get('ids') || '')
    .split('-')
    .map((tok) => { const [a, sig] = tok.trim().split('.'); const id = parseInt(a, 10); return !isNaN(id) && id > 0 && verifyBillSig(id, sig) ? id : NaN; })
    .filter((x) => !isNaN(x))
    .slice(0, 30);

  if (ids.length === 0) {
    return NextResponse.json({ success: false, message: 'Invalid or expired bill link' }, { status: 404 });
  }

  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await withTimeout(
      () => supabase.from('orders')
        .select('id, table_number, status, items, total_amount, created_at, order_number')
        .in('id', ids)
        .in('status', ['billing', 'completed', 'served', 'ready', 'preparing', 'received']),
      8000
    );
    if (error) throw new Error(error.message);

    const orders = (data || []).map((o: any) => {
      let items = o.items;
      try {
        const parsed = typeof items === 'string' ? JSON.parse(items) : items;
        if (Array.isArray(parsed)) {
          items = JSON.stringify(parsed.filter((i: any) => i && i.id !== 'CUSTOMER_INFO'));
        }
      } catch {}
      return { ...o, items };
    });

    return NextResponse.json({ success: true, orders }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('bill-data error:', err);
    return NextResponse.json({ success: false, message: 'Could not load bill' }, { status: 503 });
  }
}
