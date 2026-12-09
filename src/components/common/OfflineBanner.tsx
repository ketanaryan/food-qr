"use client";
import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { flushQueue, onQueueChange, pendingCount } from "@/lib/offlineQueue";

// Shows connection state + queued (not yet delivered) orders, and flushes the queue automatically.
export default function OfflineBanner() {
  const [online, setOnline] = useState(true);
  const [pending, setPending] = useState(0);

  useEffect(() => {
    const refresh = () => setPending(pendingCount());
    const tryFlush = async () => {
      if (pendingCount() === 0) return;
      const n = await flushQueue();
      if (n > 0) toast.success(`${n} saved order${n > 1 ? 's' : ''} sent to the kitchen`, { icon: '✅' });
    };
    const goOnline = () => { setOnline(true); tryFlush(); };
    const goOffline = () => setOnline(false);
    const init = setTimeout(() => { setOnline(navigator.onLine); refresh(); tryFlush(); }, 0);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    const off = onQueueChange(refresh);
    const t = setInterval(tryFlush, 10000);
    return () => { clearTimeout(init); window.removeEventListener('online', goOnline); window.removeEventListener('offline', goOffline); off(); clearInterval(t); };
  }, []);

  if (online && pending === 0) return null;
  return (
    <div className="fixed bottom-3 left-1/2 -translate-x-1/2 z-[9999] rounded-full px-4 py-2 text-xs font-bold shadow-lg text-white bg-amber-600">
      {!online ? '⚠ Offline — ' : '⏳ '}
      {pending > 0 ? `${pending} order${pending > 1 ? 's' : ''} saved, will send automatically` : 'orders will sync when back online'}
    </div>
  );
}
