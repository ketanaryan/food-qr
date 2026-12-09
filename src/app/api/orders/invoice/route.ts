import { NextResponse } from 'next/server';
import { isStaffAuthorized } from '@/lib/staffAuth';
import { isOwnerAuthorized } from '@/lib/ownerAuth';
import { allocateInvoiceNo } from '@/lib/invoice';

export const dynamic = 'force-dynamic';

// Staff-only: returns the (stable) sequential invoice number for a bill's order ids.
export async function POST(req: Request) {
  try {
    if (!((await isStaffAuthorized(req)) || (await isOwnerAuthorized(req)))) {
      return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 403 });
    }
    const { orderIds } = await req.json();
    const ids = Array.isArray(orderIds)
      ? orderIds.map((x: any) => parseInt(String(x), 10)).filter((n: number) => n > 0).slice(0, 100)
      : [];
    if (ids.length === 0) return NextResponse.json({ success: false, message: 'No order ids' }, { status: 400 });
    const invoiceNo = await allocateInvoiceNo(ids);
    return NextResponse.json({ success: true, invoiceNo });
  } catch (e) {
    return NextResponse.json({ success: false, message: 'Could not allocate invoice number' }, { status: 503 });
  }
}
