"use client";
// Subscribes a screen to instant server pings (see lib/live.ts). `onPing` should refetch data.
import { useEffect, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import { LIVE_CHANNEL } from '@/lib/live';

export function useLive(onPing: (kind: string, payload?: any) => void) {
  const ref = useRef(onPing);
  useEffect(() => { ref.current = onPing; });

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let pending: any;
    const channel = supabase
      .channel(LIVE_CHANNEL)
      .on('broadcast', { event: 'ping' }, (msg) => {
        // Coalesce bursts (e.g. 5 orders in one second) into a single refetch
        const kind = String(msg.payload?.kind || 'orders');
        pending = msg.payload;
        if (timer) return;
        timer = setTimeout(() => { timer = null; ref.current(kind, pending); }, 120);
      })
      .subscribe();
    return () => { if (timer) clearTimeout(timer); supabase.removeChannel(channel); };
  }, []);
}
