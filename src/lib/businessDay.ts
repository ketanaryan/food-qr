// A restaurant "day" that closes at 3-4 AM must not roll over at midnight.
// The business day runs from `startHour` IST to the same hour the next day.
const IST_MS = 5.5 * 3600 * 1000;
const DAY_MS = 24 * 3600 * 1000;

/** The business date (YYYY-MM-DD) that the instant `d` belongs to. */
export function businessDate(d: Date, startHour: number): string {
  const ist = new Date(d.getTime() + IST_MS - startHour * 3600 * 1000);
  return `${ist.getUTCFullYear()}-${String(ist.getUTCMonth() + 1).padStart(2, '0')}-${String(ist.getUTCDate()).padStart(2, '0')}`;
}

/** Start/end instants of a business date. */
export function businessDayRange(dateStr: string, startHour: number): { start: Date; end: Date } {
  const [y, m, d] = dateStr.split('-').map(Number);
  const start = new Date(Date.UTC(y, m - 1, d) - IST_MS + startHour * 3600 * 1000);
  return { start, end: new Date(start.getTime() + DAY_MS - 1) };
}

/** Start instant of the business day we are in right now. */
export function currentBusinessDayStart(startHour: number, now = new Date()): Date {
  return businessDayRange(businessDate(now, startHour), startHour).start;
}
