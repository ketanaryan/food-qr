import { NextResponse } from 'next/server';
import { isOwnerAuthorized } from '@/lib/ownerAuth';
import { buildBackup } from '@/lib/backup';
import { audit } from '@/lib/audit';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// Owner-only: download a complete JSON backup right now.
export async function GET(req: Request) {
  if (!(await isOwnerAuthorized(req))) return NextResponse.json({ success: false, message: 'Owner only' }, { status: 403 });
  try {
    const backup = await buildBackup();
    await audit('owner', 'BACKUP_DOWNLOAD', backup.meta.counts);
    const day = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
    return new NextResponse(JSON.stringify(backup), {
      headers: {
        'Content-Type': 'application/json',
        'Content-Disposition': `attachment; filename="white-bliss-backup-${day}.json"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (e) {
    console.error('backup failed', e);
    return NextResponse.json({ success: false, message: 'Backup failed. Try again.' }, { status: 503 });
  }
}
