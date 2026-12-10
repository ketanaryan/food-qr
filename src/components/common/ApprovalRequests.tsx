"use client";
// Staff panel for QR orders that are waiting for confirmation (first order of an empty table).
// Accept -> goes to the kitchen. Reject -> never reaches the kitchen (stops fake / remote orders).
import { useCallback, useEffect, useRef, useState } from "react";
import toast from "react-hot-toast";
import { useLive } from "@/lib/useLive";

type Req = { id: number; table_number: string; items: any; total_amount: number; created_at: string };

function beep() {
  try {
    const AC = (window as any).AudioContext || (window as any).webkitAudioContext;
    const ctx = new AC();
    [0, 0.22].forEach((t) => {
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.connect(g); g.connect(ctx.destination); o.frequency.value = 880; g.gain.value = 0.15;
      o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.15);
    });
    setTimeout(() => ctx.close?.(), 800);
    navigator.vibrate?.([200, 100, 200]);
  } catch {}
}

const parse = (raw: any): any[] => { try { const v = typeof raw === 'string' ? JSON.parse(raw) : raw; return Array.isArray(v) ? v : []; } catch { return []; } };

export default function ApprovalRequests() {
  const [reqs, setReqs] = useState<Req[]>([]);
  const [busy, setBusy] = useState<number | null>(null);
  const known = useRef<Set<number> | null>(null);

  const load = useCallback(async () => {
    try {
      const from = new Date(Date.now() - 2 * 3600 * 1000).toISOString();
      const r = await fetch(`/api/orders?status=awaiting_approval&limit=50&from=${encodeURIComponent(from)}`, { cache: 'no-store' });
      const j = await r.json();
      if (!j.success || !Array.isArray(j.orders)) return;
      const list: Req[] = j.orders;
      if (known.current && list.some(o => !known.current!.has(o.id))) beep();
      known.current = new Set(list.map(o => o.id));
      setReqs(list);
    } catch {}
  }, []);

  useLive(() => { load(); });
  useEffect(() => {
    const first = setTimeout(load, 0);
    const t = setInterval(() => { if (!document.hidden) load(); }, 10000);
    return () => { clearTimeout(first); clearInterval(t); };
  }, [load]);

  const act = async (o: Req, accept: boolean) => {
    let reason: string | undefined;
    if (!accept) {
      const r = window.prompt(`Reject the QR order for Table ${o.table_number}?\nReason (e.g. nobody at the table, fake order):`, 'Not confirmed at table');
      if (!r || r.trim().length < 2) return;
      reason = r.trim();
    }
    setBusy(o.id);
    setReqs(prev => prev.filter(x => x.id !== o.id)); // instant
    try {
      const res = await fetch('/api/orders/update', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderIds: [o.id], status: accept ? 'received' : 'rejected', reason }),
      });
      const j = await res.json();
      if (!j.success) { toast.error(j.message || 'Failed'); load(); }
      else toast.success(accept ? `Table ${o.table_number} order sent to kitchen` : 'Order rejected', { icon: accept ? '🔥' : '🚫' });
    } catch { toast.error('No connection'); load(); }
    finally { setBusy(null); }
  };

  if (reqs.length === 0) return null;
  return (
    <div className="fixed bottom-4 right-4 z-[9998] w-[min(92vw,340px)] space-y-2 max-h-[80vh] overflow-y-auto">
      {reqs.map(o => {
        const items = parse(o.items).filter(i => i && i.id !== 'NOTE' && i.name);
        return (
          <div key={o.id} className="rounded-2xl border-2 border-purple-400 bg-white p-3 shadow-2xl">
            <div className="flex items-center justify-between mb-1">
              <span className="text-xs font-black text-purple-800">📱 QR ORDER — Table {o.table_number}</span>
              <span className="text-[10px] font-mono text-gray-500">₹{o.total_amount}</span>
            </div>
            <div className="text-[11px] text-gray-700 mb-2 space-y-0.5 max-h-24 overflow-y-auto">
              {items.map((i, k) => <div key={k}>{i.qty}x {i.name}</div>)}
            </div>
            <div className="flex gap-2">
              <button disabled={busy === o.id} onClick={() => act(o, false)} className="w-1/3 rounded-xl bg-red-100 py-2 text-xs font-bold text-red-700 active:scale-95">Reject</button>
              <button disabled={busy === o.id} onClick={() => act(o, true)} className="w-2/3 rounded-xl bg-emerald-600 py-2 text-xs font-bold text-white active:scale-95">✓ Accept → Kitchen</button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
