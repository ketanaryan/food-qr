import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/serverSupabase';
import { isStaffAuthorized } from '@/lib/staffAuth';
import { isOwnerAuthorized } from '@/lib/ownerAuth';
import { mergeMenu } from '@/lib/menuSource';
import { DEFAULT_MENU_ITEMS } from '@/lib/defaultMenu';

export async function GET(req: Request) {
  const authorized = (await isStaffAuthorized(req)) || (await isOwnerAuthorized(req));
  if (!authorized) return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  const { data, error } = await getSupabaseAdmin().from('menu').select('*');
  if (error) return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  const items = mergeMenu(data).map((i: any) => ({
    ...i,
    section: i.category,
    image_url: i.imageUrl || '/menu/default-food.jpg',
    is_veg: i.isVeg,
    is_available: i.is_available !== false,
  }));
  return NextResponse.json({ success: true, items }, { headers: { 'Cache-Control': 'no-store' } });
}


async function findRow(sb: any, cleanId: string): Promise<any | null> {
  if (/^\d+$/.test(cleanId)) {
    const { data } = await sb.from('menu').select('*').eq('id', cleanId).limit(1);
    if (data && data[0]) return data[0];
  }
  const def: any = DEFAULT_MENU_ITEMS.find((d: any) => String(d.id) === cleanId);
  if (def) {
    const { data } = await sb.from('menu').select('*').eq('name', def.name).limit(1);
    if (data && data[0]) return data[0];
  }
  return null;
}

export async function POST(req: Request) {
  try {
    // Defense-in-depth authorization check
    const authorized = (await isStaffAuthorized(req)) || (await isOwnerAuthorized(req));
    if (!authorized) {
      return NextResponse.json({ success: false, message: 'Unauthorized staff access' }, { status: 401 });
    }

    const body = await req.json();
    const { action, id, data } = body;

    const sanitizeMenuData = (input: any) => {
      if (!input || typeof input !== 'object') return {};
      const allowed: Record<string, any> = {};
      const validFields = ['name', 'price', 'category', 'section', 'description', 'image', 'image_url', 'original_price', 'is_veg', 'is_available', 'prep_time'];
      for (const field of validFields) {
        if (input[field] !== undefined) {
          allowed[field] = input[field];
        }
      }
      if (allowed.section && !allowed.category) allowed.category = allowed.section;
      if (allowed.category && !allowed.section) allowed.section = allowed.category;
      return allowed;
    };

    if (!action || !['insert', 'update', 'delete'].includes(action)) {
      return NextResponse.json({ success: false, message: 'Invalid or missing action. Must be insert, update, or delete.' }, { status: 400 });
    }

    if (action === 'insert') {
      const sanitized = sanitizeMenuData(data);
      if (Object.keys(sanitized).length === 0 || !sanitized.name || typeof sanitized.price !== 'number') {
        return NextResponse.json({ success: false, message: 'Valid name and numeric price are required for menu item.' }, { status: 400 });
      }
      const { error } = await getSupabaseAdmin().from('menu').insert([sanitized]);
      if (error) throw error;
    } else if (action === 'update') {
      const cleanId = String(id || '').trim();
      if (!cleanId) {
        return NextResponse.json({ success: false, message: 'Invalid menu item ID' }, { status: 400 });
      }
      const sanitized = sanitizeMenuData(data);
      if (Object.keys(sanitized).length === 0) {
        return NextResponse.json({ success: false, message: 'No valid menu fields provided to update.' }, { status: 400 });
      }
      const sb = getSupabaseAdmin();
      const row = await findRow(sb, cleanId);
      if (row) {
        const { error } = await sb.from('menu').update(sanitized).eq('id', row.id);
        if (error) throw error;
      } else {
        // Default-menu item with no DB row yet: create an overlay row
        const def: any = DEFAULT_MENU_ITEMS.find((d: any) => String(d.id) === cleanId);
        if (!def) return NextResponse.json({ success: false, message: 'Item not found' }, { status: 404 });
        const overlay = {
          name: def.name, price: def.price, category: def.category, section: def.category,
          is_veg: def.isVeg, image_url: def.imageUrl, is_available: true,
          ...sanitized,
        };
        const { error } = await sb.from('menu').insert([overlay]);
        if (error) throw error;
      }
    } else if (action === 'delete') {
      const cleanId = String(id || '').trim();
      if (!cleanId) {
        return NextResponse.json({ success: false, message: 'Invalid menu item ID' }, { status: 400 });
      }
      const sb = getSupabaseAdmin();
      const row = await findRow(sb, cleanId);
      const def: any = DEFAULT_MENU_ITEMS.find((d: any) =>
        String(d.id) === cleanId || (row && String(d.name).toLowerCase().trim() === String(row.name || '').toLowerCase().trim()));
      if (row) {
        const { error } = await sb.from('menu').delete().eq('id', row.id);
        if (error) throw error;
      }
      if (def) {
        // Built-in item: keep a hidden overlay so it stays removed from the guest menu
        const { error } = await sb.from('menu').insert([{
          name: def.name, price: def.price, category: def.category, section: def.category,
          is_veg: def.isVeg, image_url: def.imageUrl, is_available: false,
        }]);
        if (error) throw error;
      }
    }

    return NextResponse.json({ success: true });
  } catch (err: any) {
    return NextResponse.json({ success: false, message: err.message }, { status: 500 });
  }
}
