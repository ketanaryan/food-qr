const CLEANUP_MARKER = 'hwb_mock_data_cleanup_v1';
const ATTENDO_KEYS = [
  'hwb_attendo_staff',
  'hwb_attendo_attendance',
  'hwb_attendo_monthly_attendance_v3',
  'hwb_attendo_advances',
  'hwb_attendo_leaves',
  'hwb_attendo_logs',
  'hwb_attendo_locked',
] as const;
const INVENTORY_KEYS = [
  'hwb_inventory_items',
  'hwb_inventory_purchases',
  'hwb_inventory_vendors',
  'hwb_inventory_reconciliations',
  'hwb_inventory_logs',
  'hwb_inventory_purchase_orders',
  'hwb_inventory_sub_recipes',
  'hwb_inventory_multistage_recipes',
  'hwb_inventory_internal_transfers',
] as const;

export async function clearMockDataOnce(): Promise<void> {
  if (localStorage.getItem(CLEANUP_MARKER) === 'true') return;

  for (const key of [...ATTENDO_KEYS, ...INVENTORY_KEYS]) {
    localStorage.removeItem(key);
  }

  try {
    const res = await fetch('/api/admin/reset-mock-data', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirm: 'RESET_MOCK_DATA' }),
    });
    if (!res.ok) return;
    localStorage.setItem(CLEANUP_MARKER, 'true');
  } catch {
    // Retry the one-time cleanup on the next page visit.
  }
}
