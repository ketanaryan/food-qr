import crypto from 'crypto';
import { getTableSecret } from '@/lib/env';

export function generateTableToken(table: string): string {
  return crypto
    .createHmac('sha256', getTableSecret())
    .update(String(table || '').trim())
    .digest('hex')
    .substring(0, 10);
}

export function verifyTableToken(table: string, token: string | null): boolean {
  if (!token || typeof token !== 'string') return false;
  const cleanTable = String(table || '').trim();
  if (!cleanTable) return false;

  let expectedToken: string;
  try {
    expectedToken = generateTableToken(cleanTable);
  } catch {
    return false; // secret not configured => fail closed
  }

  if (token.length !== expectedToken.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(token, 'utf8'), Buffer.from(expectedToken, 'utf8'));
  } catch {
    return false;
  }
}
