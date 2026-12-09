// Sequential GST invoice numbers (HWB-<FY>-<00001>), one running series per Indian financial year.
// Allocation is idempotent per bill: the same set of order ids always gets the same number,
// so printing a receipt twice (or printing then settling) never burns a new number.
import { updateState } from '@/lib/appState';

const KEY = 'invoice_counter';
type State = { fy: string; seq: number; map: Record<string, string> };

function fyLabel(d = new Date()): string {
  // Indian FY runs Apr-Mar; use IST so the rollover happens at local midnight
  const ist = new Date(d.getTime() + 5.5 * 3600 * 1000);
  const y = ist.getUTCFullYear();
  const start = ist.getUTCMonth() >= 3 ? y : y - 1;
  return `${String(start).slice(-2)}${String(start + 1).slice(-2)}`;
}

export async function allocateInvoiceNo(orderIds: number[]): Promise<string> {
  const ids = Array.from(new Set(orderIds)).sort((a, b) => a - b);
  const key = ids.join(',');
  const fy = fyLabel();
  return updateState<State, string>(KEY, () => ({ fy, seq: 0, map: {} }), (st) => {
    if (st.fy !== fy) { st.fy = fy; st.seq = 0; st.map = {}; }
    if (st.map[key]) return st.map[key];
    st.seq += 1;
    const no = `HWB-${fy}-${String(st.seq).padStart(5, '0')}`;
    st.map[key] = no;
    const keys = Object.keys(st.map);
    if (keys.length > 800) for (const k of keys.slice(0, keys.length - 800)) delete st.map[k];
    return no;
  });
}
