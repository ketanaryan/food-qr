import { NextResponse } from 'next/server';
import { readState } from '@/lib/appState';
import type { KitchenAlert } from '@/lib/kitchenAlerts';

export const dynamic = 'force-dynamic';

// Staff-only via middleware (/api/admin/*). Returns notices from the last 3 hours.
export async function GET() {
  try {
    const row = await readState<{ list: KitchenAlert[] }>('kitchen_alerts');
    const cutoff = Date.now() - 3 * 3600 * 1000;
    const list = (row && Array.isArray(row.value.list) ? row.value.list : []).filter(a => Date.parse(a.at) > cutoff);
    return NextResponse.json({ success: true, alerts: list }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ success: false, alerts: [] }, { status: 503 });
  }
}
