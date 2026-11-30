import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { isDatabaseConfigured, withEngine, withService } from '@/lib/server/pg';
import { run as scanLeaseRenewals } from '@/lib/workflows/lease-renewal.js';
import { drain, releaseHeldMessages, scheduleDailyRent } from '@/lib/workflows/index';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// The single daily Vercel Cron job (vercel.json, 15:00 UTC = 9:00 AM CST). It runs the lease-renewal scan
// (property-data) and the automation tick (ai-workflows) so the project needs only one daily cron, plus the
// separate 09:00 UTC demo reset. Both jobs keep their own routes (/api/cron/lease-renewals, /api/automation/cron)
// for manual runs and pg_cron. Authorized with "Authorization: Bearer <CRON_SECRET>".
function authorized(request) {
  const secret = (process.env.CRON_SECRET ?? '').trim();
  if (secret.length < 16) return false;
  const given = Buffer.from(request.headers.get('authorization') ?? '');
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export async function GET(request) {
  if (!authorized(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!isDatabaseConfigured()) return NextResponse.json({ ok: true, skipped: 'no database' });
  const result = {};
  try {
    result.renewals = await withService(() => scanLeaseRenewals());
  } catch (error) {
    console.error('[cron/daily] lease renewals', error);
    result.renewals = { error: 'Lease renewal scan failed' };
  }
  try {
    const rent = await scheduleDailyRent(withEngine);
    const held = await releaseHeldMessages(withEngine);
    const runs = await drain({ limit: 25, budgetMs: 40000 });
    result.automation = { rent_started: rent.length, held, runs };
  } catch (error) {
    console.error('[cron/daily] automation tick', error);
    result.automation = { error: 'Automation tick failed' };
  }
  const failed = Boolean(result.renewals?.error || result.automation?.error);
  return NextResponse.json({ ok: !failed, ...result }, { status: failed ? 500 : 200 });
}
