import { timingSafeEqual } from 'node:crypto';
import { isDatabaseConfigured, withEngine } from '@/lib/server/pg';
import { json, verifyHexHmac } from '@/lib/workflows/http';
import { drain, releaseHeldMessages, scheduleDailyRent } from '@/lib/workflows/index';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// Scheduler tick. Two callers:
//   * pg_cron every 5 minutes (private.automation_tick): POST, body signed like the database webhooks
//     (X-Webhook-Signature, SUPABASE_WEBHOOK_SECRET), sent_at within 5 minutes.
//   * Vercel Cron (vercel.json, daily 15:00 UTC = 9:00 AM CST / 10:00 AM CDT): GET with
//     "Authorization: Bearer <CRON_SECRET>". A backup for when pg_cron or the Vault secrets are not set up.
// Each tick: releases messages held for quiet hours, starts the daily rent run for organizations whose local
// time is past 9:00 (once per local day), and drains queued/retrying workflow runs.

async function tick() {
  if (!isDatabaseConfigured()) return json({ ok: true, skipped: 'no database' });
  const rent = await scheduleDailyRent(withEngine);
  const held = await releaseHeldMessages(withEngine);
  const runs = await drain({ limit: 25, budgetMs: 40000 });
  return json({ ok: true, rent_started: rent.length, held, runs });
}

export async function GET(request) {
  const secret = process.env.CRON_SECRET;
  const given = Buffer.from(request.headers.get('authorization') ?? '');
  const expected = Buffer.from(`Bearer ${secret ?? ''}`);
  if (!secret || secret.length < 16 || given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return json({ error: 'Unauthorized' }, 401);
  }
  return tick();
}

export async function POST(request) {
  const raw = await request.text();
  if (!verifyHexHmac(process.env.SUPABASE_WEBHOOK_SECRET, raw, request.headers.get('x-webhook-signature'))) {
    return json({ error: 'Invalid signature' }, 401);
  }
  let event;
  try {
    event = JSON.parse(raw);
  } catch {
    return json({ error: 'Invalid JSON' }, 400);
  }
  if (event?.type !== 'TICK' || Math.abs(Date.now() / 1000 - Number(event.sent_at)) > 300) return json({ error: 'Stale or malformed tick' }, 400);
  try {
    return await tick();
  } catch (error) {
    console.error('automation tick failed', error);
    return json({ error: 'Tick failed' }, 500);
  }
}
