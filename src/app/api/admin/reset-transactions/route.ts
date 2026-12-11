import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/serverSupabase';
import { isOwnerAuthorized } from '@/lib/ownerAuth';

const CONFIRMATION = 'RESET_TRANSACTIONAL_DATA';
const APP_STATE_KEYS = [
  'audit_log',
  'day_close_reports',
  'invoice_counter',
  'kitchen_alerts',
  'waiter_calls',
] as const;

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

async function countRows(sb: any, table: string, keys?: readonly string[]) {
  let query = sb.from(table).select('*', { count: 'exact', head: true });
  if (keys) query = query.in('key', keys);
  const { count, error } = await query;
  if (error) throw error;
  return count || 0;
}

function isMissingTable(error: any) {
  return error?.code === 'PGRST205'
    || /public\.app_state/i.test(String(error?.message || ''));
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
    const ordersBefore = await countRows(sb, 'orders');
    let appStateBefore = 0;
    let appStateMissing = false;
    try {
      appStateBefore = await countRows(sb, 'app_state', APP_STATE_KEYS);
    } catch (error: any) {
      if (!isMissingTable(error)) throw error;
      appStateMissing = true;
    }

    const storedBillsBefore = await removeStoredBills(sb);

    const { error: ordersError } = await sb.from('orders').delete().not('id', 'is', null);
    if (ordersError) throw ordersError;

    if (!appStateMissing) {
      const { error: appStateError } = await sb.from('app_state').delete().in('key', APP_STATE_KEYS);
      if (appStateError) throw appStateError;
    }

    return NextResponse.json({
      success: true,
      cleared: {
        orders: ordersBefore,
        app_state_keys: appStateBefore,
        stored_bills: storedBillsBefore,
      },
      app_state_table_missing: appStateMissing,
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
