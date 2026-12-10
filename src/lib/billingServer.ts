import { readState } from '@/lib/appState';
import { BillingSettings, DEFAULT_BILLING, normalizeBilling } from '@/lib/billing';

export async function loadBilling(): Promise<BillingSettings> {
  try {
    const row = await readState<BillingSettings>('billing_settings');
    if (row) return normalizeBilling(row.value);
  } catch { /* defaults */ }
  return DEFAULT_BILLING;
}
