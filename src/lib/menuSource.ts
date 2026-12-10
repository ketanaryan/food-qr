import { DEFAULT_MENU_ITEMS } from '@/lib/defaultMenu';

/**
 * Single source of truth for the menu. DEFAULT_MENU_ITEMS is the base; rows in the
 * Supabase `menu` table are an OVERLAY (override by id or name, is_available=false
 * hides, new rows are added). Legacy sample rows without an `is_available` column
 * value are ignored so they can never replace or misprice the real menu.
 */
import { inferIsVeg } from '@/lib/inferVeg';
export { inferIsVeg };

export function mergeMenu(dbRows: any[] | null | undefined): any[] {
  const base: any[] = DEFAULT_MENU_ITEMS.map((i: any) => ({ ...i }));
  if (!Array.isArray(dbRows) || dbRows.length === 0) return base;

  const byId = new Map<string, number>();
  const byName = new Map<string, number>();
  base.forEach((it, idx) => {
    byId.set(String(it.id), idx);
    byName.set(String(it.name).toLowerCase().trim(), idx);
  });

  for (const row of dbRows) {
    if (!row || typeof row.is_available !== 'boolean') continue; // legacy/sample row
    const name = String(row.name || '').trim();
    const price = Number(row.price);
    if (!name || !Number.isFinite(price) || price < 0) continue;
    const norm = {
      id: String(row.id),
      name,
      category: row.category || row.section || 'General',
      price,
      isVeg: typeof (row.is_veg ?? row.isVeg) === 'boolean' ? (row.is_veg ?? row.isVeg) : undefined,
      imageUrl: row.image_url || row.image || undefined,
      is_available: row.is_available,
    };
    // Safety net: a mistakenly 'veg' row whose name is plainly non-veg is treated as non-veg
    if (norm.isVeg === true && !inferIsVeg(name, '') && !/\bveg\b/i.test(name.replace(/non[\s-]?veg/i, ''))) norm.isVeg = false;
    const idx = byId.get(norm.id) ?? byName.get(name.toLowerCase());
    if (idx !== undefined) {
      const cur = base[idx];
      base[idx] = {
        ...cur,
        ...norm,
        isVeg: norm.isVeg ?? cur.isVeg,
        imageUrl: norm.imageUrl ?? cur.imageUrl,
        id: cur.id,
      };
    } else {
      if (norm.isVeg === undefined) norm.isVeg = inferIsVeg(name, String(norm.category));
      base.push(norm);
    }
  }
  return base;
}
