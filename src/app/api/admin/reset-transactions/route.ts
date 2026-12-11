import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/serverSupabase';
import { isOwnerAuthorized } from '@/lib/ownerAuth';

const CONFIRMATION = 'RESET_TRANSACTIONAL_DATA';

function errorResponse(error: any, status = 500) {
  return NextResponse.json(
    {
      success: false,
      error: error?.message || 'Transactional reset failed',
      details: error?.details ?? null,
      code: error?.code ?? null,
    },
    { status },
  );
}

async function countOrders(sb: any) {
  const { count, error } = await sb.from('orders').select('*', { count: 'exact', head: true });
  if (error) throw error;
  return count || 0;
}

async function removeStoredBills(sb: any) {
  const bucket = sb.storage.from('menu-images');
  let removed = 0;

  while (true) {
    const { data, error } = await bucket.list('bills', {
      limit: 1000,
      sortBy: { column: 'name', order: 'asc' },
    });
    if (error) throw error;
    if (!data || data.length === 0) break;

    const paths = data.map((file: any) => `bills/${file.name}`);
    const { error: removeError } = await bucket.remove(paths);
    if (removeError) throw removeError;

    removed += paths.length;
    if (data.length < 1000) break;
  }

  return removed;
}

export async function POST(req: Request) {
  try {
    if (!(await isOwnerAuthorized(req))) {
      return errorResponse(new Error('Owner authorization required'), 403);
    }

    const body = await req.json().catch(() => ({}));
    if (body.confirm !== CONFIRMATION) {
      return errorResponse(new Error(`Confirmation must be "${CONFIRMATION}"`), 400);
    }

    const sb = getSupabaseAdmin();
    const ordersBefore = await countOrders(sb);

    const storedBillsBefore = await removeStoredBills(sb);

    const { error: ordersError } = await sb.from('orders').delete().not('id', 'is', null);
    if (ordersError) throw ordersError;

    return NextResponse.json({
      success: true,
      cleared: {
        orders: ordersBefore,
        app_state_keys: 0,
        stored_bills: storedBillsBefore,
      },
      app_state_table_missing: true,
      preserved: [
        'menu',
        'hotel_settings',
        'inventory_items',
        'inventory_recipes',
        'inventory_vendors',
        'printing_setup',
      ],
    });
  } catch (error: any) {
    console.error('Transactional reset failed:', error);
    return errorResponse(error);
  }
}
