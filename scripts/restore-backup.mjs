// Restore a backup JSON into Supabase (run on your laptop, NOT on Vercel):
//   NEXT_PUBLIC_SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/restore-backup.mjs white-bliss-backup-2026-12-10.json [--yes]
// It UPSERTS by primary key (never deletes). Without --yes it only prints what it would do.
import fs from 'node:fs';
import zlib from 'node:zlib';
import { createClient } from '@supabase/supabase-js';

const file = process.argv[2];
if (!file) { console.error('Usage: node scripts/restore-backup.mjs <backup.json|backup.json.gz> [--yes]'); process.exit(1); }
const raw = fs.readFileSync(file);
const b = JSON.parse((file.endsWith('.gz') ? zlib.gunzipSync(raw) : raw).toString('utf8'));
console.log('Backup from', b.meta?.created_at, 'counts:', b.meta?.counts);
if (!process.argv.includes('--yes')) { console.log('Dry run. Add --yes to write to the database.'); process.exit(0); }

const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
async function up(table, rows, onConflict) {
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await sb.from(table).upsert(rows.slice(i, i + 500), { onConflict });
    if (error) { console.error(table, 'failed:', error.message); process.exit(1); }
  }
  console.log(`restored ${rows.length} rows -> ${table}`);
}
await up('menu', b.menu || [], 'id');
await up('orders', b.orders || [], 'id');
await up('app_state', b.app_state || [], 'key');
console.log('Done. (hotel_settings holds credentials and is intentionally not restored.)');
