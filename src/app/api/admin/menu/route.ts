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
    image_url: i.imageUrl || '/menu/placeholder.jpg',
    is_veg: i.isVeg,
    is_available: i.is_available !== false,
  }));
  return NextResponse.json({ success: true, items }, { headers: { 'Cache-Control': 'no-store' } });
}



// Writes tolerate older table layouts: unknown columns are dropped and retried, and a
// missing id default falls back to max(id)+1. Throws only when it truly cannot save.
async function resilientWrite(sb: any, mode: 'insert' | 'update', payload: any, rowId?: any): Promise<void> {
  let body: any = { ...payload };
  for (let attempt = 0; attempt < 12; attempt++) {
    const q = mode === 'insert' ? sb.from('menu').insert([body]) : sb.from('menu').update(body).eq('id', rowId);
    const { error } = await q;
    if (!error) return;
    const msg = String(error.message || '');
    const col = msg.match(/'([a-z_]+)' column/i)?.[1] || msg.match(/column "?([a-z_]+)"? of relation/i)?.[1]
      || msg.match(/column menu\.([a-z_]+) does not exist/i)?.[1];
    if (col && col in body && col !== 'name' && col !== 'price') { delete body[col]; continue; }
    if (mode === 'insert' && /null value in column "id"/i.test(msg)) {
      const { data } = await sb.from('menu').select('id').order('id', { ascending: false }).limit(1);
      const last = Number(data?.[0]?.id);
      body.id = Number.isFinite(last) ? last + 1 : 1;
      continue;
    }
    throw error;
  }
  throw new Error('Could not save menu item');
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
      const validFields = [
        'name', 'price', 'base_price', 'category', 'section', 'description', 'image', 'image_url',
        'original_price', 'is_veg', 'is_available', 'prep_time', 'short_code', 'short_code_2',
        'choice', 'dine_in', 'pickup', 'delivery', 'ac_price', 'garden_price', 'rooftop_price',
        'terrace_price', 'home_delivery_price', 'ac_enabled', 'garden_enabled',
        'rooftop_enabled', 'terrace_enabled', 'home_delivery_enabled', 'hsn_code',
        'ignore_tax', 'ignore_discount',
      ];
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
      await resilientWrite(getSupabaseAdmin(), 'insert', sanitized);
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
        await resilientWrite(sb, 'update', sanitized, row.id);
      } else {
        // Default-menu item with no DB row yet: create an overlay row
        const def: any = DEFAULT_MENU_ITEMS.find((d: any) => String(d.id) === cleanId);
        if (!def) return NextResponse.json({ success: false, message: 'Item not found' }, { status: 404 });
        const overlay = {
          name: def.name, price: def.price, category: def.category, section: def.category,
          is_veg: def.isVeg, image_url: def.imageUrl, is_available: true,
          ...sanitized,
        };
        await resilientWrite(sb, 'insert', overlay);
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
        await resilientWrite(sb, 'insert', {
          name: def.name, price: def.price, category: def.category, section: def.category,
          is_veg: def.isVeg, image_url: def.imageUrl, is_available: false,
        });
      }
    }

    return NextResponse.json({ success: true });
  } catch (err: any) {
    return NextResponse.json({ success: false, message: err.message }, { status: 500 });
  }
}
