// Short-lived notices for the kitchen ("Table 4: cancel 1x Paneer Tikka") so the cook is told even if the KOT was already printed.
import { updateState } from '@/lib/appState';

const KEY = 'kitchen_alerts';
export type KitchenAlert = { id: string; at: string; table: string; text: string };

export async function pushKitchenAlert(table: string, text: string): Promise<void> {
  try {
    await updateState<{ list: KitchenAlert[] }, void>(KEY, () => ({ list: [] }), (st) => {
      if (!Array.isArray(st.list)) st.list = [];
      st.list.push({ id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, at: new Date().toISOString(), table, text });
      const cutoff = Date.now() - 6 * 3600 * 1000;
      st.list = st.list.filter(a => Date.parse(a.at) > cutoff).slice(-40);
    });
  } catch (e) {
    console.warn('[kitchen-alerts] write failed:', (e as Error)?.message);
  }
}
