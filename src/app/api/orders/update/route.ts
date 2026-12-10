import { NextResponse, after } from 'next/server';
import { isStaffAuthorized, isCashierAuthorized } from '@/lib/staffAuth';
import { isOwnerAuthorized } from '@/lib/ownerAuth';
import { verifyTableToken } from '@/lib/security';
import { withTimeout } from '@/lib/supabaseBreaker';
import { getSupabaseAdmin } from '@/lib/serverSupabase';
import { broadcastPing } from '@/lib/live';
import { allocateInvoiceNo } from '@/lib/invoice';
import { audit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

const ALLOWED_STATUSES = [
  'billing',
  'completed',
  'received',
  'pending',
  'preparing',
  'ready',
  'served',
  'archived',
  'rejected',
  'confirmed_reservation',
];

const META_ITEM_IDS = new Set(['NOTE', 'SETTLEMENT_INFO', 'PAYMENT_METHOD', 'CUSTOMER_INFO', 'RESERVATION_DETAILS']);
const GST_RATE = 0.05;
const SERVICE_CHARGE_RATE = 0.05;
const DB_TIMEOUT_MS = 8000;
// Staff may give up to this much discount; more needs the owner (logged-in owner session)
const STAFF_MAX_DISCOUNT_PCT = 20;

function parseItems(raw: unknown): any[] {
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function foodSubtotal(items: any[]): number {
  let total = 0;
  for (const i of items) {
    if (!i || META_ITEM_IDS.has(String(i.id))) continue;
    const price = Number(i.price);
    const qty = Number(i.qty ?? i.quantity ?? 1);
    if (Number.isFinite(price) && Number.isFinite(qty) && price >= 0 && qty > 0) total += price * qty;
  }
  return total;
}

function fail(message: string, status: number) {
  return NextResponse.json({ success: false, message }, { status });
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const {
      orderIds,
      status,
      paymentMethod,
      customerPhone,
      newTableNumber,
      discount,
      serviceCharge,
      splitCash,
      table,
      tableToken,
      reason,
    } = body;

    // 1. Validate order ids
    if (!orderIds || !Array.isArray(orderIds) || orderIds.length === 0) {
      return fail('Invalid or empty order IDs', 400);
    }
    if (orderIds.length > 100) return fail('Too many order IDs in single request', 400);

    const cleanOrderIds: number[] = Array.from(new Set(
      orderIds.map((id: any) => parseInt(String(id), 10)).filter((id: number) => !isNaN(id) && id > 0)
    ));
    if (cleanOrderIds.length === 0) return fail('No valid numeric order IDs provided', 400);

    // 2. Validate status
    if (status && !ALLOWED_STATUSES.includes(status)) return fail(`Invalid status: ${status}`, 400);

    // 3. Authorization. Everything requires staff EXCEPT a guest asking for their own table's bill.
    const isOwner = await isOwnerAuthorized(req);
    const isAuthorizedStaff = (await isStaffAuthorized(req)) || isOwner;
    const actor = isOwner ? 'owner' : isAuthorizedStaff ? 'staff' : 'guest';
    const cleanReason = typeof reason === 'string' ? reason.replace(/[<>]/g, '').trim().slice(0, 200) : '';
    const isCustomerBillRequest = status === 'billing' && !newTableNumber && !paymentMethod;
    if (!isAuthorizedStaff && !isCustomerBillRequest) {
      return fail('Unauthorized: Staff credentials required to perform this action.', 403);
    }

    const supabase = getSupabaseAdmin();

    // Load the orders being touched (needed for ownership checks and server-side totals)
    const { data: existing, error: loadError } = await withTimeout(
      () => supabase.from('orders').select('id, table_number, status, items, total_amount').in('id', cleanOrderIds),
      DB_TIMEOUT_MS
    );
    if (loadError) throw new Error(loadError.message);
    const dbOrders = (existing || []) as any[];
    if (dbOrders.length !== cleanOrderIds.length) return fail('One or more orders were not found.', 404);

    // Settled bills are final for staff: only the owner can void / move / re-tender them.
    if (isAuthorizedStaff && !isOwner && dbOrders.some((o: any) => o.status === 'completed') && !(status === 'completed' && !newTableNumber)) {
      return fail('This bill is already settled. Only the owner can change a settled bill.', 403);
    }

    // 3b. Guest bill request: signed table token + every order must belong to that table
    if (!isAuthorizedStaff) {
      const cleanTable = String(table || '').trim().slice(0, 30);
      if (!cleanTable) return fail('Table identifier required to request bill.', 400);
      if (!verifyTableToken(cleanTable, tableToken || null)) {
        return fail('Invalid or expired table session. Please scan table QR code.', 403);
      }
      for (const ord of dbOrders) {
        if (String(ord.table_number) !== cleanTable) {
          return fail('Security Alert: Cannot request bill for orders belonging to another table.', 403);
        }
        if (!['received', 'pending', 'preparing', 'ready', 'served', 'billing'].includes(ord.status)) {
          return fail('Cannot request bill for completed or archived orders.', 400);
        }
      }
    }

    // 4. Table shift / transfer (staff only)
    if (newTableNumber) {
      const cleanTargetTable = String(newTableNumber).trim().slice(0, 30);
      if (!cleanTargetTable) return fail('Invalid target table number', 400);
      const { error } = await withTimeout(
        () => supabase.from('orders').update({ table_number: cleanTargetTable }).in('id', cleanOrderIds),
        DB_TIMEOUT_MS
      );
      if (error) throw new Error(error.message);
      after(() => broadcastPing('orders', { tables: [...Array.from(new Set(dbOrders.map((o: any) => String(o.table_number)))), cleanTargetTable] }));
      after(() => audit(actor, 'TABLE_SHIFT', { orderIds: cleanOrderIds, from: Array.from(new Set(dbOrders.map((o: any) => String(o.table_number)))), to: cleanTargetTable }));
      return NextResponse.json({ success: true, message: `Table shifted to ${cleanTargetTable}` }, { status: 200 });
    }

    // 5. Settlement / payment (staff only: guests can only reach the plain status path above)
    const validMethods = ['UPI', 'CASH', 'SWIGGY', 'ZOMATO', 'SPLIT'];
    const cleanPaymentMethod = validMethods.includes(paymentMethod) ? paymentMethod : null;
    const cleanPhone = customerPhone ? String(customerPhone).replace(/\D/g, '').slice(-15) : null;
    const isCompleting = status === 'completed';

    if (cleanPaymentMethod || cleanPhone || isCompleting) {
      if ((cleanPaymentMethod || isCompleting) && !(await isCashierAuthorized(req))) {
        return fail('Only the cashier / POS counter can settle bills. Unlock this device with the Cashier PIN.', 403);
      }
      const toSettle = isCompleting ? dbOrders.filter(o => o.status !== 'completed') : dbOrders;
      if (isCompleting && toSettle.length === 0) {
        // Another terminal already settled these orders: succeed idempotently, never re-stamp.
        // But a customer phone typed AFTER settlement (WhatsApp invoice prompt) must still be saved for CRM.
        if (cleanPhone) {
          for (const ord of dbOrders) {
            const items = parseItems(ord.items).filter((i: any) => i && i.id !== 'CUSTOMER_INFO');
            items.push({ id: 'CUSTOMER_INFO', phone: cleanPhone });
            const { error } = await withTimeout(
              () => supabase.from('orders').update({ items: JSON.stringify(items) }).eq('id', ord.id), DB_TIMEOUT_MS);
            if (error) throw new Error(error.message);
          }
        }
        return NextResponse.json({ success: true, message: 'Orders were already settled' }, { status: 200 });
      }

      // Totals are recomputed on the server from the stored line items. Client-sent
      // totals are never trusted; only the discount / service-charge *choices* are used.
      const billable = dbOrders.filter(o => o.status !== 'rejected');
      const subtotal = Math.round(billable.reduce((sum, o) => sum + foodSubtotal(parseItems(o.items)), 0));
      const cleanDiscount = Math.min(subtotal, Math.max(0, Math.round(Number(discount) || 0)));
      if (!isOwner && subtotal > 0 && cleanDiscount * 100 > subtotal * STAFF_MAX_DISCOUNT_PCT) {
        return fail(`Discount above ${STAFF_MAX_DISCOUNT_PCT}% needs owner approval. Ask the owner to log in or apply it.`, 403);
      }
      const net = subtotal - cleanDiscount;
      const gst = Math.round(net * GST_RATE);
      const cleanServiceCharge = Number(serviceCharge) > 0 ? Math.round(net * SERVICE_CHARGE_RATE) : 0;
      const grandTotal = net + gst + cleanServiceCharge;

      let cleanSplitCash: number | undefined;
      let cleanSplitUpi: number | undefined;
      if (cleanPaymentMethod === 'SPLIT') {
        cleanSplitCash = Math.min(grandTotal, Math.max(0, Math.round(Number(splitCash) || 0)));
        cleanSplitUpi = grandTotal - cleanSplitCash;
      }

      const settledAt = new Date().toISOString();
      const billSessionId = `BILL-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
      let invoiceNo: string | undefined;
      if (isCompleting) {
        try { invoiceNo = await allocateInvoiceNo(cleanOrderIds); } catch (e) { console.warn('[invoice] allocation failed', (e as Error)?.message); }
      }
      const finalStatus = status || 'completed';

      for (const ord of toSettle) {
        const items = parseItems(ord.items).filter(
          (i: any) => i && i.id !== 'SETTLEMENT_INFO' && i.id !== 'PAYMENT_METHOD' && i.id !== 'CUSTOMER_INFO'
        );

        if (isCompleting || cleanPaymentMethod) {
          items.push({
            id: 'SETTLEMENT_INFO',
            settled_at: settledAt,
            bill_session_id: billSessionId,
            invoice_no: invoiceNo,
            payment_method: cleanPaymentMethod || 'CASH',
            subtotal,
            discount: cleanDiscount,
            gst,
            service_charge: cleanServiceCharge,
            grand_total: grandTotal,
            split_cash: cleanSplitCash,
            split_upi: cleanSplitUpi,
          });
        }
        if (cleanPaymentMethod) items.push({ id: 'PAYMENT_METHOD', method: cleanPaymentMethod });
        if (cleanPhone) items.push({ id: 'CUSTOMER_INFO', phone: cleanPhone });

        const { error } = await withTimeout(
          () => supabase.from('orders').update({ status: finalStatus, items: JSON.stringify(items) }).eq('id', ord.id),
          DB_TIMEOUT_MS
        );
        if (error) throw new Error(error.message);
      }

      after(() => broadcastPing('orders', { tables: Array.from(new Set(dbOrders.map((o: any) => String(o.table_number)))) }));
      after(() => audit(actor, 'SETTLE', { orderIds: cleanOrderIds, table: dbOrders[0]?.table_number, invoiceNo, method: cleanPaymentMethod, subtotal, discount: cleanDiscount, gst, serviceCharge: cleanServiceCharge, grandTotal, reason: cleanReason || undefined }));
      return NextResponse.json({ success: true, message: 'Orders updated securely', grandTotal, invoiceNo }, { status: 200 });
    }

    // 6. Plain status change (kitchen progress, guest bill request, reject/archive)
    if (!status) return fail('Nothing to update.', 400);
    if (status === 'rejected' && isAuthorizedStaff && cleanReason.length < 2) {
      return fail('A reason is required to reject / void an order.', 400);
    }
    // A bill request must never pull food that is still being cooked off the kitchen screen:
    // only orders that are ready / served move to 'billing'.
    let idsToUpdate = cleanOrderIds;
    if (status === 'billing') {
      idsToUpdate = dbOrders.filter((o: any) => ['ready', 'served', 'billing'].includes(o.status)).map((o: any) => o.id);
      if (idsToUpdate.length === 0) {
        return fail('Your food is still being prepared. The bill can be requested once it is served.', 409);
      }
    }
    const { error } = await withTimeout(
      () => supabase.from('orders').update({ status }).in('id', idsToUpdate),
      DB_TIMEOUT_MS
    );
    if (error) throw new Error(error.message);

    after(() => broadcastPing('orders', { tables: Array.from(new Set(dbOrders.map((o: any) => String(o.table_number)))) }));
    if (status === 'rejected' || status === 'archived') {
      after(() => audit(actor, status === 'rejected' ? 'VOID_ORDER' : 'ARCHIVE_ORDER', { orderIds: cleanOrderIds, table: dbOrders[0]?.table_number, reason: cleanReason || undefined }));
    }
    return NextResponse.json({ success: true, message: 'Orders updated securely' }, { status: 200 });
  } catch (error: any) {
    console.error('Orders update API error:', error);
    return fail('Could not save the change. Please try again.', 503);
  }
}
