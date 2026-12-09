// Central, fail-closed access to security-critical environment variables.
// Edge-runtime safe (no node:* imports). There are intentionally NO fallback defaults:
// a missing secret must stop the feature, never silently fall back to a known value.

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value || !value.trim()) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value.trim();
}

export function getTableSecret(): string {
  const secret = requireEnv('TABLE_SECRET_KEY');
  if (secret.length < 16) {
    throw new Error('TABLE_SECRET_KEY must be at least 16 characters long');
  }
  return secret;
}

/** Best-effort client IP behind a reverse proxy (nginx/Caddy set x-forwarded-for). */
export function getClientIp(req: Request): string {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim();
  return req.headers.get('x-real-ip')?.trim() || '127.0.0.1';
}
