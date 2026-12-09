// Durable key/value state in Supabase (table `app_state`), safe on serverless (Vercel):
// every instance reads/writes the same row, and writes use optimistic concurrency
// (compare-and-swap on `version`) so two simultaneous requests never overwrite each other.
import { getSupabaseAdmin } from '@/lib/serverSupabase';
import { withTimeout } from '@/lib/supabaseBreaker';

const DB_TIMEOUT_MS = 8000;
const MAX_ATTEMPTS = 14;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

// Writers to the same key inside one serverless instance are queued, so concurrent requests on a
// warm instance never fight each other; only writers on DIFFERENT instances can collide, and those
// are resolved by compare-and-swap plus randomised backoff below.
const chains = new Map<string, Promise<unknown>>();

export async function readState<T>(key: string): Promise<{ value: T; version: number } | null> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await withTimeout(
    () => supabase.from('app_state').select('value, version').eq('key', key).maybeSingle(),
    DB_TIMEOUT_MS
  );
  if (error) throw new Error(`app_state read failed (${key}): ${error.message}`);
  return data ? { value: data.value as T, version: Number(data.version) } : null;
}

/**
 * Atomically read-modify-write one state row.
 * `mutate` must be synchronous and side-effect free apart from changing the object it is given
 * (it is re-run on a fresh copy if another request wrote first).
 * Returns whatever `mutate` returns.
 */
export function updateState<T, R>(
  key: string,
  initial: () => T,
  mutate: (value: T) => R
): Promise<R> {
  const prev = chains.get(key) ?? Promise.resolve();
  const run = prev.catch(() => {}).then(() => doUpdate(key, initial, mutate));
  chains.set(key, run);
  const cleanup = () => { if (chains.get(key) === run) chains.delete(key); };
  run.then(cleanup, cleanup);
  return run;
}

async function doUpdate<T, R>(
  key: string,
  initial: () => T,
  mutate: (value: T) => R
): Promise<R> {
  const supabase = getSupabaseAdmin();

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const row = await readState<T>(key);
    const value = row ? row.value : initial();
    const before = JSON.stringify(value);
    const result = mutate(value);
    const after = JSON.stringify(value);

    if (row && before === after) return result; // nothing changed, no write

    if (!row) {
      const { error } = await withTimeout(
        () => supabase.from('app_state').insert({ key, value, version: 1 }),
        DB_TIMEOUT_MS
      );
      if (!error) return result;
      if (error.code !== '23505') throw new Error(`app_state insert failed (${key}): ${error.message}`);
      await sleep(10 + Math.random() * 40);
      continue; // someone created it first: retry against their row
    }

    const { data, error } = await withTimeout(
      () => supabase
        .from('app_state')
        .update({ value, version: row.version + 1, updated_at: new Date().toISOString() })
        .eq('key', key)
        .eq('version', row.version)
        .select('key'),
      DB_TIMEOUT_MS
    );
    if (error) throw new Error(`app_state update failed (${key}): ${error.message}`);
    if (data && data.length > 0) return result;
    // version moved underneath us (another instance wrote first): back off a little and retry
    await sleep(Math.random() * 25 * attempt);
  }
  throw new Error(`app_state ${key}: too much contention, please retry`);
}
