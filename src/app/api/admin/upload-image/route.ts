import { NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { isStaffAuthorized } from '@/lib/staffAuth';
import { isOwnerAuthorized } from '@/lib/ownerAuth';
import { getSupabaseAdmin } from '@/lib/serverSupabase';
import { withTimeout } from '@/lib/supabaseBreaker';

const ALLOWED: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export async function POST(req: Request) {
  try {
    if (!(await isStaffAuthorized(req)) && !(await isOwnerAuthorized(req))) {
      return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
    }
    const form = await req.formData();
    const file = form.get('file') as File | null;
    if (!file) return NextResponse.json({ success: false, message: 'Missing file' }, { status: 400 });

    const ext = ALLOWED[file.type];
    if (!ext) return NextResponse.json({ success: false, message: 'Only JPG, PNG or WebP images are allowed' }, { status: 400 });
    if (file.size > 5 * 1024 * 1024) {
      return NextResponse.json({ success: false, message: 'Image must be under 5MB' }, { status: 400 });
    }

    const supabase = getSupabaseAdmin();
    const name = `${randomUUID()}.${ext}`;
    const buffer = new Uint8Array(await file.arrayBuffer());
    const { error } = await withTimeout(
      () => supabase.storage.from('menu-images').upload(name, buffer, { contentType: file.type, upsert: false }),
      20000
    );
    if (error) throw new Error(error.message);

    const { data: { publicUrl } } = supabase.storage.from('menu-images').getPublicUrl(name);
    return NextResponse.json({ success: true, publicUrl });
  } catch (err) {
    console.error('upload-image error:', err);
    return NextResponse.json({ success: false, message: 'Upload failed' }, { status: 500 });
  }
}
