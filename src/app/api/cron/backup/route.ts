import { NextResponse } from 'next/server';
import { gzipSync } from 'node:zlib';
import { getSupabaseAdmin } from '@/lib/serverSupabase';
import { buildBackup } from '@/lib/backup';
import { timingSafeEqualStr } from '@/lib/ownerAuth';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const BUCKET = 'backups';
const KEEP_DAYS = 30;

// Called every night by Vercel Cron (vercel.json). Vercel sends "Authorization: Bearer $CRON_SECRET".
// Stores a gzipped copy in a PRIVATE Supabase Storage bucket and prunes copies older than 30 days.
export async function GET(req: Request) {
  const secret = (process.env.CRON_SECRET || '').trim();
  const sent = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!secret || secret.length < 16 || !timingSafeEqualStr(sent, secret)) {
    return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  }
  try {
    const supabase = getSupabaseAdmin();
    const backup = await buildBackup();
    const gz = gzipSync(Buffer.from(JSON.stringify(backup)));

    const { data: buckets } = await supabase.storage.listBuckets();
    if (!buckets?.some((b: any) => b.name === BUCKET)) {
      const { error } = await supabase.storage.createBucket(BUCKET, { public: false });
      if (error && !/already exists/i.test(error.message)) throw new Error(error.message);
    }
    const day = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
    const { error: upErr } = await supabase.storage.from(BUCKET).upload(`backup-${day}.json.gz`, gz, { contentType: 'application/gzip', upsert: true });
    if (upErr) throw new Error(upErr.message);

    // prune
    const { data: files } = await supabase.storage.from(BUCKET).list('', { limit: 200 });
    const cutoff = Date.now() - KEEP_DAYS * 24 * 3600 * 1000;
    const old = (files || []).filter((f: any) => /^backup-\d{4}-\d{2}-\d{2}\.json\.gz$/.test(f.name) && Date.parse(f.name.slice(7, 17)) < cutoff).map((f: any) => f.name);
    if (old.length) await supabase.storage.from(BUCKET).remove(old);

    return NextResponse.json({ success: true, file: `backup-${day}.json.gz`, bytes: gz.length, counts: backup.meta.counts, pruned: old.length });
  } catch (e) {
    console.error('cron backup failed', e);
    return NextResponse.json({ success: false, message: 'Backup failed' }, { status: 500 });
  }
}
