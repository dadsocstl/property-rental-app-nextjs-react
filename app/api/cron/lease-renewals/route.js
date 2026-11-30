import { NextResponse } from 'next/server';
import { isDatabaseConfigured, withService } from '@/lib/server/pg';
import { run } from '@/lib/workflows/lease-renewal.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function authorized(request) {
  const secret = (process.env.CRON_SECRET ?? '').trim();
  if (!secret) return false;
  const auth = request.headers.get('authorization') || '';
  const header = request.headers.get('x-cron-secret') || '';
  return auth === `Bearer ${secret}` || header === secret;
}

export async function GET(request) {
  if (!authorized(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ error: 'Database is not configured' }, { status: 503 });
  }
  try {
    const result = await withService(() => run());
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    console.error('[cron/lease-renewals]', error);
    return NextResponse.json({ error: 'Lease renewal scan failed' }, { status: 500 });
  }
}

export const POST = GET;
