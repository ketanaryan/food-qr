// Append-only audit trail (who did what, with amounts and reasons) for voids, discounts,
// settlements and table moves. Stored in app_state; capped so the row stays small.
import { updateState } from '@/lib/appState';

const KEY = 'audit_log';
const MAX = 2000;
export type AuditEntry = { at: string; actor: string; action: string; details: Record<string, unknown> };

export async function audit(actor: string, action: string, details: Record<string, unknown>): Promise<void> {
  try {
    await updateState<{ list: AuditEntry[] }, void>(KEY, () => ({ list: [] }), (st) => {
      if (!Array.isArray(st.list)) st.list = [];
      st.list.push({ at: new Date().toISOString(), actor, action, details });
      if (st.list.length > MAX) st.list.splice(0, st.list.length - MAX);
    });
  } catch (e) {
    console.warn('[audit] write failed:', (e as Error)?.message);
  }
}
