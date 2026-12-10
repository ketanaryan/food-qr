'use client';
import { useEffect, useState } from 'react';
import { BillingSettings, DEFAULT_BILLING, normalizeBilling } from '@/lib/billing';

let cache: BillingSettings | null = null;

export function useBilling(): BillingSettings {
  const [s, setS] = useState<BillingSettings>(cache || DEFAULT_BILLING);
  useEffect(() => {
    let live = true;
    fetch('/api/billing-settings', { cache: 'no-store' }).then(r => r.json())
      .then(j => { cache = normalizeBilling(j?.settings); if (live) setS(cache); }).catch(() => {});
    return () => { live = false; };
  }, []);
  return s;
}
