"use client";
// Red notices on the kitchen screen when staff cancel / reduce an item or cancel an order that the kitchen already has.
import { useCallback, useEffect, useRef, useState } from "react";
import { useLive } from "@/lib/useLive";

type A = { id: string; at: string; table: string; text: string };
const KEY = 'wb_kitchen_alerts_seen';

function siren() {
  try {
    const AC = (window as any).AudioContext || (window as any).webkitAudioContext;
    const ctx = new AC();
    [0, 0.25, 0.5].forEach((t, i) => {
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.type = 'square'; o.connect(g); g.connect(ctx.destination); o.frequency.value = i % 2 ? 520 : 760; g.gain.value = 0.12;
      o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.2);
    });
    setTimeout(() => ctx.close?.(), 1200);
    navigator.vibrate?.([300, 120, 300]);
  } catch {}
}
const loadSeen = (): Set<string> => { try { return new Set(JSON.parse(localStorage.getItem(KEY) || '[]')); } catch { return new Set(); } };

export default function KitchenAlerts() {
  const [alerts, setAlerts] = useState<A[]>([]);
  const first = useRef(true);
  const shown = useRef<Set<string>>(new Set());

  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/admin/kitchen-alerts', { cache: 'no-store' });
      const j = await r.json();
      if (!j.success) return;
      const seen = loadSeen();
      const fresh: A[] = (j.alerts as A[]).filter(a => !seen.has(a.id));
      if (!first.current && fresh.some(a => !shown.current.has(a.id))) siren();
      fresh.forEach(a => shown.current.add(a.id));
      first.current = false;
      setAlerts(fresh);
    } catch {}
  }, []);

  useLive(() => { load(); });
  useEffect(() => {
    const t0 = setTimeout(load, 0);
    const t = setInterval(() => { if (!document.hidden) load(); }, 8000);
    return () => { clearTimeout(t0); clearInterval(t); };
  }, [load]);

  const dismiss = (id: string) => {
    const seen = loadSeen(); seen.add(id);
    try { localStorage.setItem(KEY, JSON.stringify(Array.from(seen).slice(-200))); } catch {}
    setAlerts(prev => prev.filter(a => a.id !== id));
  };

  if (alerts.length === 0) return null;
  return (
    <div className="mb-4 space-y-2">
      {alerts.map(a => (
        <div key={a.id} className="flex items-center justify-between gap-3 rounded-2xl border-2 border-red-500 bg-red-600 px-4 py-3 text-white shadow-lg animate-pulse">
          <div className="text-sm sm:text-base font-black">⚠ TABLE {a.table}: {a.text}</div>
          <button onClick={() => dismiss(a.id)} className="shrink-0 rounded-xl bg-white px-3 py-1.5 text-xs font-black text-red-700 active:scale-95">Got it</button>
        </div>
      ))}
    </div>
  );
}
