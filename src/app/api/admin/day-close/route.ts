import { fetchAllRows } from '@/lib/paged';
import { NextResponse } from 'next/server';
import { readState, updateState } from '@/lib/appState';
import { getSupabaseAdmin } from '@/lib/serverSupabase';
import { isStaffAuthorized } from '@/lib/staffAuth';
import { isOwnerAuthorized } from '@/lib/ownerAuth';
import { loadBilling } from '@/lib/billingServer';
import { businessDate, businessDayRange } from '@/lib/businessDay';
import { consolidateOrders, ConsolidatedBill } from '@/lib/orderConsolidation';


const REPORTS_KEY = 'day_close_reports';

async function loadReports(): Promise<DayCloseReport[]> {
  const row = await readState<{ list: DayCloseReport[] }>(REPORTS_KEY);
  return row && Array.isArray(row.value.list) ? row.value.list : [];
}

export interface DayCloseReport {
  id: string;
  date: string; // YYYY-MM-DD
  shift_start: string;
  closed_at: string;
  closed_by: string;
  opening_float: number;
  system_cash: number;
  system_upi: number;
  system_other: number;
  gross_sales: number;
  net_sales: number;
  total_tax: number;
  service_charge: number;
  total_bills: number;
  cash_drops: number;
  expected_cash: number;
  physical_cash: number;
  variance: number;
  status: 'BALANCED' | 'OVERAGE' | 'SHORTAGE';
  denominations: {
    '500': number;
    '200': number;
    '100': number;
    '50': number;
    '20': number;
    '10': number;
    'coins': number;
  };
  notes?: string;
}

// Business day = India Standard Time (Vercel servers run in UTC, so never use server-local dates)
const IST_MS = 5.5 * 3600 * 1000;
function toLocalDateString(d: Date): string {
  const ist = new Date(d.getTime() + IST_MS);
  const year = ist.getUTCFullYear();
  const month = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const day = String(ist.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export async function GET(req: Request) {
  try {
    const authorized = (await isStaffAuthorized(req)) || (await isOwnerAuthorized(req));
    if (!authorized) {
      return NextResponse.json({ success: false, message: 'Unauthorized access' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const dayStartHour = (await loadBilling()).dayStartHour;
    const dateParam = searchParams.get('date') || businessDate(new Date(), dayStartHour);

    const { start: startObj, end: endObj } = businessDayRange(dateParam, dayStartHour);

    // Fetch window with buffer for orders placed right before midnight
    const fetchStart = new Date(startObj.getTime() - 24 * 60 * 60 * 1000);

    let rawOrders: any[] = [];
    let ordersError: any = null;
    try {
      rawOrders = await fetchAllRows(() => getSupabaseAdmin()
        .from('orders')
        .select('*')
        .in('status', ['completed'])
        .gte('created_at', fetchStart.toISOString())
        .lte('created_at', endObj.toISOString())
        .order('created_at', { ascending: false })
        .order('id', { ascending: false }));
    } catch (e) { ordersError = e; }

    // Anything still open (unpaid tables, forgotten tickets) is NOT in these sales: warn so money isn't missed
    let openOrders = 0;
    try {
      const { count } = await getSupabaseAdmin().from('orders').select('id', { count: 'exact', head: true })
        .in('status', ['received', 'pending', 'preparing', 'ready', 'served', 'billing']);
      openOrders = count || 0;
    } catch {}

    if (ordersError) {
      // Never produce a Z-report from incomplete data
      console.error('day-close orders fetch failed:', ordersError);
      return NextResponse.json({ success: false, message: 'Could not load orders from the database. Try again.' }, { status: 503 });
    }
    const combinedRawOrders = [...(rawOrders || [])];

    const consolidatedBills = consolidateOrders(combinedRawOrders);

    // Filter bills belonging to this specific local day (by settled_at or created_at)
    const dayBills = consolidatedBills.filter(b => {
      const time = new Date(b.settled_at || b.created_at);
      return time >= startObj && time <= endObj;
    });

    let grossSales = 0;
    let netSales = 0;
    let totalTax = 0;
    let serviceCharge = 0;
    let systemCash = 0;
    let systemUpi = 0;
    let systemOther = 0;

    dayBills.forEach(b => {
      grossSales += b.grand_total;
      netSales += Math.max(0, b.subtotal - (b.discount || 0));
      totalTax += b.gst;
      serviceCharge += (b.service_charge || 0);

      if (b.payment_method === 'CASH') {
        systemCash += b.grand_total;
      } else if (b.payment_method === 'UPI') {
        systemUpi += b.grand_total;
      } else if (b.payment_method === 'SPLIT') {
        const cashPart = typeof b.split_cash === 'number' ? b.split_cash : Math.round(b.grand_total / 2);
        const upiPart = typeof b.split_upi === 'number' ? b.split_upi : (b.grand_total - cashPart);
        systemCash += cashPart;
        systemUpi += upiPart;
      } else {
        systemOther += b.grand_total;
      }
    });

    // Check existing stored reports
    const allReports = await loadReports();

    const closedReport = allReports.find(r => r.date === dateParam) || null;

    return NextResponse.json({
      success: true,
      date: dateParam,
      openOrders,
      liveStats: {
        totalBills: dayBills.length,
        grossSales,
        netSales,
        totalTax,
        serviceCharge,
        systemCash,
        systemUpi,
        systemOther,
        defaultFloat: 2000
      },
      closedReport,
      allReports
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, message: err.message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const authorized = (await isStaffAuthorized(req)) || (await isOwnerAuthorized(req));
    if (!authorized) {
      return NextResponse.json({ success: false, message: 'Unauthorized staff access' }, { status: 401 });
    }

    const body = await req.json();
    const {
      date,
      shift_start,
      closed_by = 'Cashier Desk',
      opening_float = 2000,
      system_cash = 0,
      system_upi = 0,
      system_other = 0,
      gross_sales = 0,
      net_sales = 0,
      total_tax = 0,
      service_charge = 0,
      total_bills = 0,
      cash_drops = 0,
      physical_cash = 0,
      denominations = {
        '500': 0,
        '200': 0,
        '100': 0,
        '50': 0,
        '20': 0,
        '10': 0,
        'coins': 0
      },
      notes = ''
    } = body;

    const reportDate = date || businessDate(new Date(), (await loadBilling()).dayStartHour);
    const expected_cash = Number(opening_float) + Number(system_cash) - Number(cash_drops);
    const variance = Number(physical_cash) - expected_cash;

    let status: 'BALANCED' | 'OVERAGE' | 'SHORTAGE' = 'BALANCED';
    if (variance > 0) status = 'OVERAGE';
    else if (variance < 0) status = 'SHORTAGE';

    const newReport: DayCloseReport = {
      id: `Z-${reportDate.replace(/-/g, '')}-${Math.floor(1000 + Math.random() * 9000)}`,
      date: reportDate,
      shift_start: shift_start || new Date().toISOString(),
      closed_at: new Date().toISOString(),
      closed_by,
      opening_float: Number(opening_float),
      system_cash: Number(system_cash),
      system_upi: Number(system_upi),
      system_other: Number(system_other),
      gross_sales: Number(gross_sales),
      net_sales: Number(net_sales),
      total_tax: Number(total_tax),
      service_charge: Number(service_charge),
      total_bills: Number(total_bills),
      cash_drops: Number(cash_drops),
      expected_cash,
      physical_cash: Number(physical_cash),
      variance,
      status,
      denominations,
      notes: String(notes || '').trim()
    };

    // Persist atomically (compare-and-swap). A Z-report is a financial record: if this fails we say so.
    await updateState<{ list: DayCloseReport[] }, void>(REPORTS_KEY, () => ({ list: [] }), (v) => {
      if (!Array.isArray(v.list)) v.list = [];
      const existingIndex = v.list.findIndex(r => r.date === reportDate);
      if (existingIndex >= 0) v.list[existingIndex] = newReport;
      else v.list.unshift(newReport);
    });

    return NextResponse.json({
      success: true,
      message: 'End-of-Day Z-Report saved successfully',
      report: newReport
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, message: err.message }, { status: 500 });
  }
}
