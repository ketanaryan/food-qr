// Instant "something changed" pings to every open screen using Supabase Realtime BROADCAST.
// The ping carries NO data (just a hint to refetch), so a public channel leaks nothing and
// anyone spamming it can at most cause an extra, authenticated refetch.
// Server -> Supabase REST broadcast (works from serverless; no websocket needed).
import { requireEnv } from '@/lib/env';

export const LIVE_CHANNEL = 'wb-live';

export async function broadcastPing(kind: 'orders' | 'alerts', extra?: Record<string, unknown>): Promise<void> {
  try {
    const url = requireEnv('NEXT_PUBLIC_SUPABASE_URL');
    const key = requireEnv('SUPABASE_SERVICE_ROLE_KEY');
    await fetch(`${url}/realtime/v1/api/broadcast`, {
      method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ topic: LIVE_CHANNEL, event: 'ping', payload: { kind, ...extra }, private: false }] }),
      signal: AbortSignal.timeout(3000),
    });
  } catch (err) {
    // Non-critical: screens also poll as a safety net.
    console.warn('[live] broadcast failed:', (err as Error)?.message);
  }
}
