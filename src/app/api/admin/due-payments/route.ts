import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/serverSupabase';
import { isStaffAuthorized } from '@/lib/staffAuth';
import { isOwnerAuthorized } from '@/lib/ownerAuth';

type DueMeta = {
  id: 'DUE_PAYMENT';
  name: string;
  phone: string;
  amount: number;
  table: string;
  created_at: string;
};

function errorResponse(error: any, status = 500) {
  return NextResponse.json(
    {
      success: false,
      error: error?.message || 'Due payment request failed',
      details: error?.details ?? null,
      code: error?.code ?? null,
    },
    { status },
  );
}

function parseItems(raw: unknown): any[] {
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function dueMetaFrom(items: any[]): DueMeta | null {
  const meta = items.find(i => i?.id === 'DUE_PAYMENT');
  if (!meta) return null;
  const amount = Number(meta.amount);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  return {
    id: 'DUE_PAYMENT',
    name: String(meta.name || '').trim(),
    phone: String(meta.phone || '').trim(),
    amount,
    table: String(meta.table || '').trim(),
    created_at: String(meta.created_at || ''),
  };
}

export async function GET(req: Request) {
  try {
    if (!(await isOwnerAuthorized(req))) {
      return errorResponse(new Error('Owner authorization required'), 403);
    }

    const sb = getSupabaseAdmin();
    const { data, error } = await sb.from('orders')
      .select('id, table_number, items, total_amount, created_at')
      .eq('status', 'due')
      .order('created_at', { ascending: false });
    if (error) throw error;

    const grouped = new Map<string, any>();
    for (const row of data || []) {
      const items = parseItems(row.items);
      const meta = dueMetaFrom(items);
      const table = meta?.table || String(row.table_number || '');
      const key = table || `order-${row.id}`;
      const current = grouped.get(key);
      const ids = current?.order_ids || [];
      ids.push(row.id);

      if (!current) {
        grouped.set(key, {
          id: key,
          name: meta?.name || '',
          phone: meta?.phone || '',
          amount: meta?.amount || Number(row.total_amount || 0),
          table,
          created_at: meta?.created_at || row.created_at,
          order_ids: ids,
        });
      } else {
        current.order_ids = ids;
        if (!current.amount && meta?.amount) current.amount = meta.amount;
      }
    }

    return NextResponse.json({ success: true, dues: Array.from(grouped.values()) });
  } catch (error: any) {
    console.error('Due payments GET failed:', error);
    return errorResponse(error);
  }
}

export async function POST(req: Request) {
  try {
    const authorized = (await isStaffAuthorized(req)) || (await isOwnerAuthorized(req));
    if (!authorized) return errorResponse(new Error('Staff authorization required'), 403);

    const body = await req.json().catch(() => ({}));
    const action = String(body.action || 'create');
    const sb = getSupabaseAdmin();

    if (action === 'mark-paid') {
      if (!(await isOwnerAuthorized(req))) {
        return errorResponse(new Error('Owner authorization required'), 403);
      }
      const ids = Array.isArray(body.order_ids)
        ? body.order_ids.map((id: any) => Number(id)).filter((id: number) => Number.isFinite(id) && id > 0)
        : [];
      if (ids.length === 0) return errorResponse(new Error('Valid due order IDs required'), 400);
      const { error } = await sb.from('orders').update({ status: 'paid' }).in('id', ids);
      if (error) throw error;
      return NextResponse.json({ success: true });
    }

    const name = String(body.name || '').trim();
    const phone = String(body.phone || '').replace(/\D/g, '').slice(-10);
    const amount = Number(body.amount);
    const table = String(body.table || '').trim();
    const orderIds = Array.isArray(body.order_ids)
      ? body.order_ids.map((id: any) => Number(id)).filter((id: number) => Number.isFinite(id) && id > 0)
      : [];

    if (!name || phone.length !== 10 || !Number.isFinite(amount) || amount <= 0 || !table || orderIds.length === 0) {
      return errorResponse(new Error('Name, 10-digit phone, amount, table, and order IDs are required'), 400);
    }

    const { data: orders, error: loadError } = await sb.from('orders')
      .select('id, items')
      .in('id', orderIds);
    if (loadError) throw loadError;
    if (!orders || orders.length === 0) return errorResponse(new Error('No matching orders found'), 404);

    const dueMeta: DueMeta = {
      id: 'DUE_PAYMENT',
      name,
      phone,
      amount,
      table,
      created_at: new Date().toISOString(),
    };

    for (const row of orders) {
      const items = parseItems(row.items);
      if (row.id === orders[0].id) items.push(dueMeta);
      const { error } = await sb.from('orders')
        .update({ status: 'due', items: JSON.stringify(items) })
        .eq('id', row.id);
      if (error) throw error;
    }

    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error('Due payments POST failed:', error);
    return errorResponse(error);
  }
}
