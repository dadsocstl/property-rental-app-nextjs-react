import 'server-only';
import { DEMO_DATA } from '@/lib/dev';
import { jsonError } from '@/lib/payment-input';
import { isDatabaseConfigured, sql, withService, withUser } from '@/lib/server/pg';
import { getVerifiedClaims } from '@/lib/supabase/server';

// Shared checks for the payment, Plaid and voice API routes: who is calling, are they allowed, and are they
// calling too often.

const memoryHits = new Map();

function memoryLimit(key, max, windowSeconds) {
  const windowStart = Math.floor(Date.now() / 1000 / windowSeconds);
  const bucket = `${key}:${windowStart}`;
  const hits = (memoryHits.get(bucket) ?? 0) + 1;
  memoryHits.set(bucket, hits);
  if (memoryHits.size > 5000) memoryHits.clear();
  return hits <= max;
}

export function clientIp(request) {
  return (request.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || request.headers.get('x-real-ip') || 'unknown';
}

/**
 * Fixed-window rate limit. Uses the database (shared by every serverless instance) when it is connected,
 * otherwise a per-instance counter. Returns a 429 response when the caller is over the limit, else null.
 */
export async function rateLimit(key, { max, windowSeconds }) {
  let allowed = true;
  try {
    allowed = isDatabaseConfigured()
      ? (await withService(() => sql.one('SELECT private.rate_limit_hit(?, ?, ?) AS ok', [key, max, windowSeconds]))).ok
      : memoryLimit(key, max, windowSeconds);
  } catch (error) {
    console.error('Rate limit check failed', error);
    allowed = memoryLimit(key, max, windowSeconds);
  }
  return allowed ? null : jsonError('Too many requests. Wait a minute and try again.', 429);
}

/**
 * Resolves the caller. Live mode: a verified Supabase session is required (401 otherwise), and with
 * `admin: true` the profile must be an administrator (403). Demo mode has no server accounts, so callers are
 * anonymous and identified by IP for rate limiting only.
 */
export async function requireCaller(request, { admin = false } = {}) {
  if (DEMO_DATA) return { caller: { demo: true, key: `ip:${clientIp(request)}` } };
  const claims = await getVerifiedClaims();
  if (!claims) return { response: jsonError('Sign in first', 401) };
  if (admin) {
    const profile = await withUser(claims, () => sql.one('SELECT role FROM public.profiles WHERE id = auth.uid()'));
    if (profile?.role !== 'admin') return { response: jsonError('Only administrators can do that', 403) };
  }
  return { caller: { claims, userId: claims.sub, email: claims.email, key: `user:${claims.sub}` } };
}
