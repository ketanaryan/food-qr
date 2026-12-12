import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/serverSupabase';
import { isOwnerAuthorized } from '@/lib/ownerAuth';

const CONFIRMATION = 'RESET_MOCK_DATA';
const KEYS = ['attendo', 'inventory_store'] as const;

function errorResponse(error: any, status = 500) {
  return NextResponse.json(
    {
      success: false,
      error: error?.message || 'Mock data reset failed',
      details: error?.details ?? null,
      code: error?.code ?? null,
    },
    { status },
  );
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
    const { error } = await sb.from('app_state').delete().in('key', KEYS);
    if (error && error.code !== 'PGRST205' && !/public\.app_state/i.test(String(error.message || ''))) {
      throw error;
    }

    return NextResponse.json({
      success: true,
      cleared: [...KEYS],
      app_state_table_missing: error?.code === 'PGRST205',
      preserved: ['menu', 'hotel_settings', 'inventory_items', 'inventory_recipes', 'inventory_vendors', 'printing_setup'],
    });
  } catch (error: any) {
    console.error('Mock data reset failed:', error);
    return errorResponse(error);
  }
}
