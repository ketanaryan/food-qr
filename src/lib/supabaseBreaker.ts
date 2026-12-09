// Timeout helpers for Supabase calls.
//
// withTimeout()        -> strict: rejects on timeout/failure. Use for anything that writes
//                         money/orders. Callers must surface the error (HTTP 503) so staff retry,
//                         instead of silently saving data somewhere the kitchen never sees it.
// runWithFastTimeout() -> lenient: returns fallback on timeout/failure. READ-ONLY data only
//                         (e.g. the public menu), never for orders.

export async function withTimeout<T>(operation: () => PromiseLike<T>, timeoutMs: number = 8000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      Promise.resolve(operation()),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Database request timed out after ${timeoutMs}ms`)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function runWithFastTimeout<T>(
  operation: () => PromiseLike<T>,
  fallback: () => T | Promise<T>,
  timeoutMs: number = 5000
): Promise<T> {
  try {
    return await withTimeout(operation, timeoutMs);
  } catch (err: any) {
    console.warn(`[supabase] read failed, using fallback: ${err?.message || err}`);
    return fallback();
  }
}
