import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/payment-input';
import { resetDemoData } from '@/lib/server/demo';

export const dynamic = 'force-dynamic';

function authorized(request) {
  const secret = (process.env.CRON_SECRET ?? '').trim();
  if (secret.length < 16) return false;
  const header = request.headers.get('authorization') ?? '';
  return header === `Bearer ${secret}`;
}

/** Nightly Vercel cron (09:00 UTC / 3:00 AM America/Chicago): restore the sample organization. */
export async function GET(request) {
  if (!authorized(request)) return jsonError('Unauthorized', 401);
  try {
    const row = await resetDemoData();
    return NextResponse.json({ ok: true, result: row?.result ?? row, resetAt: new Date().toISOString() });
  } catch (error) {
    console.error('Nightly demo reset failed', error?.message);
    return jsonError('Demo reset failed', 500);
  }
}

export const POST = GET;
