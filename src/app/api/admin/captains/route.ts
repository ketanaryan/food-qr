import { NextResponse } from 'next/server';
import { readState, updateState } from '@/lib/appState';
import { isStaffAuthorized } from '@/lib/staffAuth';
import { isOwnerAuthorized } from '@/lib/ownerAuth';

const DEFAULT_CAPTAINS = [
  "Rahul (Lead Captain)",
  "Manoj (Captain)",
  "Vikram (Captain)",
  "Suresh (Captain)"
];

const KEY = 'captains';

export async function GET() {
  try {
    const row = await readState<{ list: string[] }>(KEY);
    const list = row && Array.isArray(row.value.list) && row.value.list.length > 0 ? row.value.list : DEFAULT_CAPTAINS;
    return NextResponse.json({ success: true, captains: list });
  } catch {
    return NextResponse.json({ success: true, captains: DEFAULT_CAPTAINS });
  }
}

export async function POST(req: Request) {
  try {
    if (!(await isStaffAuthorized(req)) && !(await isOwnerAuthorized(req))) {
      return NextResponse.json({ success: false, message: 'Unauthorized staff access' }, { status: 401 });
    }

    const body = await req.json();
    const { captains } = body;
    if (!Array.isArray(captains) || captains.length === 0) {
      return NextResponse.json({ success: false, message: 'Invalid captains list' }, { status: 400 });
    }

    const cleanCaptains = captains
      .map(c => String(c).trim())
      .filter(c => c.length > 0 && c.length < 100);

    if (cleanCaptains.length === 0) {
      return NextResponse.json({ success: false, message: 'At least 1 valid captain required' }, { status: 400 });
    }

    await updateState<{ list: string[] }, void>(KEY, () => ({ list: [] }), (v) => { v.list = cleanCaptains; });
    return NextResponse.json({ success: true, captains: cleanCaptains });
  } catch (e: any) {
    return NextResponse.json({ success: false, message: e.message }, { status: 500 });
  }
}
