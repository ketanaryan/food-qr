# Deploying on Vercel + Supabase (one restaurant)

Everything runs on Vercel (app) and Supabase (database). No other server is needed and nothing is
stored on disk: orders, inventory, captains, table layout, Z-reports, login lockouts and waiter calls
all live in Supabase.

## 1. Supabase (once)
1. SQL editor -> run `secure_database_and_owner_rls.sql` (locks tables to the server, creates `app_state`,
   adds duplicate-order protection, deletes any default owner row).
2. Realtime -> Settings: keep Realtime enabled and "Allow public access" ON (used only for tiny "refresh now" pings).
3. Storage -> `menu-images`: public read only, no anonymous write policy.
4. Note your project's **region** (Project Settings -> General).

## 2. Vercel
1. Project Settings -> Environment Variables (Production): every key in `.env.example`
   (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `TABLE_SECRET_KEY`, 4-digit `STAFF_PIN`,
   `OWNER_EMAIL`, `OWNER_PASSWORD`, `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `CASHIER_PIN` = 4-digit PIN of the cashier/POS counter; only devices unlocked with it can settle bills). Use NEW values.
   Skip `DATA_DIR` (not used on Vercel).
2. Settings -> Functions -> **Function Region**: pick the region closest to your Supabase project
   (this is the single biggest speed factor: it keeps app<->database round trips to a few ms).
3. Use a **Pro** plan for a live restaurant (Hobby is non-commercial and has tight function limits).
4. Deploy. Then re-print table QR codes (the signing key changed).

## 3. Smoke test before service
- Owner login, staff login on a tablet, place a guest order from a table QR, see it appear on the kitchen screen
  instantly, move it through preparing -> ready -> served, request the bill, settle on POS, close the day.

## Backups
- Nightly (2:00 AM IST) Vercel Cron calls `/api/cron/backup`, which saves a gzipped full backup to the private Supabase Storage bucket `backups` (last 30 days kept).
  Required: add env var `CRON_SECRET` (random string, 16+ chars) in Vercel, then redeploy. Vercel sends it automatically to the cron route.
- Owner can download a backup anytime: Admin → Data Backup.
- Restore (on your laptop): `NEXT_PUBLIC_SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/restore-backup.mjs <file.json|file.json.gz> --yes`
- Also enable Supabase Pro daily backups / PITR for database-level recovery.
