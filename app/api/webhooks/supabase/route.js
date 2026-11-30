import { createHmac, timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { isDatabaseConfigured, sql, withService } from '@/lib/server/pg';

export const dynamic = 'force-dynamic';

// Receives the database webhooks installed by supabase/migrations/*_database_webhooks.sql (pg_net). Each
// request is signed: X-Webhook-Signature = hex HMAC-SHA256 of the raw body with SUPABASE_WEBHOOK_SECRET.
// Payloads hold ids and statuses only; this handler looks up who to tell and writes in-app notifications
// (idempotent on the event id). It never trusts names or amounts it was not able to read itself.

const MAX_AGE_SECONDS = 300;

function verified(raw, signature) {
  const secret = process.env.SUPABASE_WEBHOOK_SECRET;
  if (!secret || !signature) return false;
  const expected = createHmac('sha256', secret).update(raw).digest();
  const given = Buffer.from(signature, 'hex');
  return given.length === expected.length && timingSafeEqual(given, expected);
}

async function notify(eventId, suffix, { userId, orgId, kind, title, body, link }) {
  if (!userId) return;
  await sql.run(
    `INSERT INTO public.notifications (org_id, user_id, kind, title, body, link, dedupe_key)
     VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (dedupe_key) DO NOTHING`,
    [orgId ?? null, userId, kind, title.slice(0, 200), body?.slice(0, 2000) ?? null, link ?? null, `${eventId}:${suffix}`]
  );
}

const tenantUser = (tenantId) =>
  tenantId ? sql.one('SELECT user_id FROM public.tenants WHERE id = ?', [tenantId]).then((r) => r?.user_id ?? null) : null;

async function handle(event) {
  const { id: eventId, table, type, record = {}, old_status: oldStatus } = event;
  const orgId = record.org_id;
  switch (table) {
    case 'payments': {
      const row = await sql.one(
        `SELECT t.user_id FROM public.rent_charges c JOIN public.leases l ON l.id = c.lease_id
         JOIN public.tenants t ON t.id = l.tenant_id WHERE c.id = ?`,
        [record.charge_id]
      );
      await notify(eventId, 'tenant', {
        userId: row?.user_id, orgId, kind: 'payment', title: 'Payment received',
        body: `We recorded a payment of $${(Number(record.amount_cents ?? 0) / 100).toFixed(2)}.`, link: '/renter',
      });
      return;
    }
    case 'payment_attempts': {
      if (record.status !== 'failed') return;
      await notify(eventId, 'payer', {
        userId: record.profile_id, orgId, kind: 'payment', title: 'Payment did not go through',
        body: 'Your bank or card declined the payment. Please try again from the Renter page.', link: '/renter',
      });
      return;
    }
    case 'work_orders': {
      const userId = await tenantUser(record.tenant_id);
      if (type === 'INSERT') return;
      await notify(eventId, 'tenant', {
        userId, orgId, kind: 'maintenance', title: `Maintenance request ${String(record.status).replace('_', ' ')}`,
        body: `"${String(record.title ?? 'Your request').slice(0, 120)}" moved from ${oldStatus ?? 'new'} to ${record.status}.`, link: '/renter',
      });
      return;
    }
    case 'applications': {
      if (type === 'INSERT' || !['approved', 'declined'].includes(record.status)) return;
      await notify(eventId, 'applicant', {
        userId: record.submitted_by, orgId, kind: 'application', title: `Application ${record.status}`,
        body: 'There is an update on your rental application.', link: '/apply',
      });
      return;
    }
    case 'leases': {
      const userId = await tenantUser(record.tenant_id);
      await notify(eventId, 'tenant', {
        userId, orgId, kind: 'lease', title: type === 'INSERT' ? 'Your lease is ready' : `Lease ${record.status}`,
        body: `Lease ${record.start_date ?? ''} to ${record.end_date ?? ''}.`.trim(), link: '/renter',
      });
      return;
    }
    default:
  }
}

export async function POST(request) {
  const raw = await request.text();
  if (!verified(raw, request.headers.get('x-webhook-signature'))) {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });
  }
  let event;
  try {
    event = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }
  if (!event?.id || Math.abs(Date.now() / 1000 - Number(event.sent_at)) > MAX_AGE_SECONDS) {
    return NextResponse.json({ error: 'Stale or malformed event' }, { status: 400 });
  }
  if (!isDatabaseConfigured()) return NextResponse.json({ ok: true, skipped: 'no database' });
  try {
    await withService(() => handle(event));
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Supabase webhook failed', error);
    return NextResponse.json({ error: 'Handler failed' }, { status: 500 });
  }
}
