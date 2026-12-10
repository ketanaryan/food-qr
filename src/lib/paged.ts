// PostgREST returns at most 1000 rows per request, silently. This reads every page.
import { withTimeout } from '@/lib/supabaseBreaker';

export async function fetchAllRows<T = any>(
  build: () => any, // returns a fresh query (with filters + a stable order) each call
  max = 200000
): Promise<T[]> {
  const PAGE = 1000;
  const out: T[] = [];
  for (let from = 0; from < max; from += PAGE) {
    const r: any = await withTimeout(() => build().range(from, from + PAGE - 1), 20000);
    if (r.error) throw new Error(r.error.message);
    const rows = (r.data || []) as T[];
    out.push(...rows);
    if (rows.length < PAGE) break;
  }
  return out;
}
