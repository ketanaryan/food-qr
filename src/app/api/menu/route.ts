import { NextResponse } from 'next/server';
import { DEFAULT_MENU_ITEMS } from '@/lib/defaultMenu';
import { mergeMenu } from '@/lib/menuSource';
import { runWithFastTimeout } from '@/lib/supabaseBreaker';
import { getSupabaseAdmin } from '@/lib/serverSupabase';


export async function GET() {
  const menu = await runWithFastTimeout(
    async () => {
      const { data, error } = await getSupabaseAdmin().from('menu').select('*');
      if (error) return DEFAULT_MENU_ITEMS;
      return mergeMenu(data).filter((i: any) => i.is_available !== false);
    },
    () => DEFAULT_MENU_ITEMS,
    600
  );

  return NextResponse.json(
    { success: true, count: menu.length, menu },
    {
      status: 200,
      headers: {
        'Cache-Control': 'public, max-age=15, s-maxage=30, stale-while-revalidate=60',
      },
    }
  );
}
