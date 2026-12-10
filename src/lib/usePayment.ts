'use client';
import { useEffect, useState } from 'react';
import { DEFAULT_PAYMENT, PaymentSettings, normalizePayment } from '@/lib/payment';

let cache: PaymentSettings | null = null;
let inflight: Promise<PaymentSettings> | null = null;

function load(force = false): Promise<PaymentSettings> {
  if (cache && !force) return Promise.resolve(cache);
  if (!inflight || force) {
    inflight = fetch('/api/payment-settings', { cache: 'no-store' })
      .then(r => r.json())
      .then(j => (cache = normalizePayment(j?.settings)))
      .catch(() => cache || DEFAULT_PAYMENT)
      .finally(() => { inflight = null; });
  }
  return inflight;
}

export function usePayment(): PaymentSettings {
  const [s, setS] = useState<PaymentSettings>(cache || DEFAULT_PAYMENT);
  useEffect(() => {
    let live = true;
    load(true).then(v => { if (live) setS(v); });
    return () => { live = false; };
  }, []);
  return s;
}
