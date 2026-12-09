"use client";
// Subscribes a screen to instant server pings (see lib/live.ts). `onPing` should refetch data.
import { useEffect, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import { LIVE_CHANNEL } from '@/lib/live';

export function useLive(onPing: (kind: string) => void) {
  const ref = useRef(onPing);
  useEffect(() => { ref.current = onPing; });

  useEffect(() => {
    const channel = supabase
      .channel(LIVE_CHANNEL)
      .on('broadcast', { event: 'ping' }, (msg) => ref.current(String(msg.payload?.kind || 'orders')))
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, []);
}
