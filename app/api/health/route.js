import { NextResponse } from 'next/server';
import { getOidcConfig } from '@/lib/server/oidc';
import { isDatabaseConfigured, pingDatabase } from '@/lib/server/pg';
import { isSupabaseConfigured } from '@/lib/supabase/config';

export const dynamic = 'force-dynamic';

/**
 * Production health & readiness probe. Reports live connectivity without exposing secrets or stack traces.
 */
export async function GET() {
  const startedAt = Date.now();
  const hasDatabaseUrl = isDatabaseConfigured();
  let dbStatus = hasDatabaseUrl ? 'error' : 'unconfigured';

  if (hasDatabaseUrl) {
    try {
      await pingDatabase();
      dbStatus = 'connected';
    } catch {
      dbStatus = 'error';
    }
  }

  const oidc = getOidcConfig();
  const healthy = !hasDatabaseUrl || dbStatus === 'connected';

  return NextResponse.json(
    {
      status: healthy ? 'ok' : 'degraded',
      timestamp: new Date().toISOString(),
      latencyMs: Date.now() - startedAt,
      checks: {
        database: dbStatus,
        supabase: isSupabaseConfigured() ? 'configured' : 'unconfigured',
        oidc: oidc.enabled ? 'configured' : 'unconfigured',
        cron: Boolean(process.env.CRON_SECRET && process.env.CRON_SECRET.length >= 32) ? 'configured' : 'unconfigured',
      },
    },
    {
      status: healthy ? 200 : 503,
      headers: { 'Cache-Control': 'no-store, max-age=0' },
    }
  );
}
