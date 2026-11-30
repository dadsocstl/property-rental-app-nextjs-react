import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';
import { isDatabaseConfigured, sql, withService } from '@/lib/server/pg';
import { clientIp, rateLimit } from '@/lib/server/route-guard';

export const dynamic = 'force-dynamic';

/**
 * Records an unsuccessful sign-in reported by the browser (Supabase Auth does not write failures to its
 * audit table). Only a SHA-256 of the email, a short reason code and the IP are kept. Browser-reported, so
 * it supplements (does not replace) the Supabase Auth logs; rate limited per IP.
 */
export async function POST(request) {
  const ip = clientIp(request);
  const limited = await rateLimit(`auth-failure:${ip}`, { max: 20, windowSeconds: 600 });
  if (limited) return limited;
  const body = await request.json().catch(() => ({}));
  const email = String(body?.email ?? '').trim().toLowerCase().slice(0, 320);
  const reason = String(body?.reason ?? 'unknown').replace(/[^a-z0-9_ -]/gi, '').slice(0, 80);
  if (isDatabaseConfigured() && email) {
    const hash = createHash('sha256').update(email).digest('hex');
    await withService(() => sql.one('SELECT private.log_auth_failure(?, ?, ?)', [hash, reason, ip])).catch((error) =>
      console.error('Could not record failed sign-in', error)
    );
  }
  return new NextResponse(null, { status: 204 });
}
