import { NextResponse } from 'next/server';
import { readState } from '@/lib/appState';
import { isOwnerAuthorized } from '@/lib/ownerAuth';
import type { AuditEntry } from '@/lib/audit';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  if (!(await isOwnerAuthorized(req))) return NextResponse.json({ success: false, message: 'Owner only' }, { status: 403 });
  try {
    const row = await readState<{ list: AuditEntry[] }>('audit_log');
    const list = row && Array.isArray(row.value.list) ? row.value.list : [];
    return NextResponse.json({ success: true, entries: list.slice(-500).reverse() }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ success: false, message: 'Failed to load' }, { status: 503 });
  }
}
