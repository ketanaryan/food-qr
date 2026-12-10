// Staff Authentication Utilities (Edge Runtime Native - Web Crypto API, Zero Node:crypto dependencies)
// No hardcoded credentials or PINs: everything comes from environment variables and fails closed.
import { isOwnerAuthorized, computeHmacSha256, timingSafeEqualStr } from '@/lib/ownerAuth';
import { getTableSecret } from '@/lib/env';

export function getExpectedCredentials() {
  const user = (process.env.ADMIN_USERNAME || '').trim();
  const pwd = (process.env.ADMIN_PASSWORD || '').trim();
  return { user, pwd };
}

/** Optional short staff PIN (set STAFF_PIN in env). Never has a default. */
export function getStaffPin(): string {
  return (process.env.STAFF_PIN || '').trim();
}

export const STAFF_SESSION_SECONDS = 30 * 24 * 60 * 60; // 30 days, renewed on every station visit

// Staff session token: wbs4.<expiryEpochSeconds>.<hmac(user, password, expiry)>.
// Expires by itself and stops working if ADMIN_PASSWORD / the signing secret changes.
export async function getStaffSessionToken(ttlSeconds: number = STAFF_SESSION_SECONDS): Promise<string> {
  const { user, pwd } = getExpectedCredentials();
  if (!user || !pwd) throw new Error('ADMIN_USERNAME / ADMIN_PASSWORD are not configured');
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const sig = await computeHmacSha256(`wb_staff_v4:${user}:${pwd}:${exp}`, getTableSecret());
  return `wbs4.${exp}.${sig}`;
}

async function verifyStaffToken(token: string): Promise<boolean> {
  const parts = String(token || '').split('.');
  if (parts.length !== 3 || parts[0] !== 'wbs4') return false;
  const exp = parseInt(parts[1], 10);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return false;
  const { user, pwd } = getExpectedCredentials();
  if (!user || !pwd) return false;
  const expected = await computeHmacSha256(`wb_staff_v4:${user}:${pwd}:${exp}`, getTableSecret());
  return timingSafeEqualStr(parts[2], expected);
}

/** Validates a staff passcode typed on the login screen (constant-time). */
export function isValidStaffPasscode(input: string, extraAllowed: string[] = []): boolean {
  const candidate = String(input || '').trim();
  if (!candidate) return false;
  const { pwd } = getExpectedCredentials();
  const allowed = [pwd, getStaffPin(), ...extraAllowed].filter(Boolean);
  let ok = false;
  for (const a of allowed) {
    if (timingSafeEqualStr(candidate, a)) ok = true;
  }
  return ok;
}

// ---- Cashier role -------------------------------------------------------------------------
// Only the cashier / POS counter may SETTLE bills. Set CASHIER_PIN (4 digits) in the environment; the
// cashier unlocks with it and gets a second cookie. Captains / kitchen (STAFF_PIN) cannot settle.
// If CASHIER_PIN is not configured, settlement stays open to all staff (backwards compatible).
export function getCashierPin(): string {
  return (process.env.CASHIER_PIN || '').trim();
}

export async function getCashierSessionToken(ttlSeconds: number = STAFF_SESSION_SECONDS): Promise<string> {
  const { pwd } = getExpectedCredentials();
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const sig = await computeHmacSha256(`wb_cashier_v1:${pwd}:${getCashierPin()}:${exp}`, getTableSecret());
  return `wbc1.${exp}.${sig}`;
}

export async function verifyCashierToken(token: string): Promise<boolean> {
  const parts = String(token || '').split('.');
  if (parts.length !== 3 || parts[0] !== 'wbc1') return false;
  const exp = parseInt(parts[1], 10);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return false;
  const expected = await computeHmacSha256(`wb_cashier_v1:${getExpectedCredentials().pwd}:${getCashierPin()}:${exp}`, getTableSecret());
  return timingSafeEqualStr(parts[2], expected);
}

function readCookie(req: any, name: string): string {
  if (typeof req.cookies?.get === 'function') return req.cookies.get(name)?.value || '';
  const h = typeof req.headers?.get === 'function' ? req.headers.get('cookie') || '' : String(req.headers?.cookie || '');
  const m = h.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return m ? m[1] : '';
}

export async function hasCashierSession(req: Request | any): Promise<boolean> {
  const c = readCookie(req, 'cashier_session');
  return !!c && getCashierPin() !== '' && (await verifyCashierToken(c));
}

/** Owner, or a device unlocked with the cashier PIN (or anyone, if CASHIER_PIN is not configured). */
export async function isCashierAuthorized(req: Request | any): Promise<boolean> {
  if (await isOwnerAuthorized(req)) return true;
  if (!(await isStaffAuthorized(req))) return false;
  if (!getCashierPin()) return true;
  return hasCashierSession(req);
}

export async function isStaffAuthorized(req: Request | any): Promise<boolean> {
  try {
    // 0. Super-admin: Owner authorization automatically confers staff authorization
    if (await isOwnerAuthorized(req)) {
      return true;
    }

    const { user: expectedUser, pwd: expectedPwd } = getExpectedCredentials();
    if (!expectedUser || !expectedPwd) return false; // not configured => nobody is staff

    // 1. Check Authorization Header (Basic Auth: "Basic <base64>")
    let authHeader = '';
    if (typeof req.headers?.get === 'function') {
      authHeader = req.headers.get('authorization') || '';
    } else if (req.headers?.authorization) {
      authHeader = req.headers.authorization;
    }

    if (authHeader && authHeader.startsWith('Basic ')) {
      const b64 = authHeader.split(' ')[1];
      if (b64) {
        const decoded = typeof atob === 'function' ? atob(b64) : Buffer.from(b64, 'base64').toString('utf8');
        const idx = decoded.indexOf(':');
        const u = idx >= 0 ? decoded.slice(0, idx) : decoded;
        const p = idx >= 0 ? decoded.slice(idx + 1) : '';
        if (timingSafeEqualStr(u, expectedUser) && timingSafeEqualStr(p, expectedPwd)) {
          return true;
        }
      }
    }

    // 1.1 Optional staff PIN header (only if STAFF_PIN is configured)
    const staffPin = getStaffPin();
    if (staffPin) {
      let pinHeader = '';
      if (typeof req.headers?.get === 'function') {
        pinHeader = req.headers.get('x-staff-pin') || '';
      } else if (req.headers?.['x-staff-pin']) {
        pinHeader = req.headers['x-staff-pin'];
      }
      if (pinHeader && timingSafeEqualStr(pinHeader, staffPin)) {
        return true;
      }
    }

    // 2. Check Custom Staff Token Header
    let customToken = '';
    if (typeof req.headers?.get === 'function') {
      customToken = req.headers.get('x-staff-token') || '';
    } else if (req.headers?.['x-staff-token']) {
      customToken = req.headers['x-staff-token'];
    }

    if (customToken && (await verifyStaffToken(customToken))) {
      return true;
    }

    // 3. Check HttpOnly Cookie (staff_session)
    let cookieVal = '';
    if (typeof req.cookies?.get === 'function') {
      cookieVal = req.cookies.get('staff_session')?.value || '';
    } else {
      let cookieHeader = '';
      if (typeof req.headers?.get === 'function') {
        cookieHeader = req.headers.get('cookie') || '';
      } else if (req.headers?.cookie) {
        cookieHeader = String(req.headers.cookie);
      }

      if (cookieHeader) {
        const match = cookieHeader.match(/staff_session=([^;]+)/);
        if (match) cookieVal = match[1];
      }
    }

    if (cookieVal && (await verifyStaffToken(cookieVal))) {
      return true;
    }

    return false;
  } catch {
    return false;
  }
}
