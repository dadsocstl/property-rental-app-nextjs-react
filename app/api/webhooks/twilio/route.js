import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { sql, withEngine, isDatabaseConfigured } from '@/lib/server/pg';
import { maskAddress, twilioSignature } from '@/lib/workflows/notify';
import { enqueue, runNow } from '@/lib/workflows/index';

export const dynamic = 'force-dynamic';

// Twilio inbound SMS. Verified with X-Twilio-Signature (HMAC-SHA1 with TWILIO_AUTH_TOKEN over the public URL
// TWILIO_WEBHOOK_URL + sorted form fields). STOP/START keywords update contact_consents (Twilio also
// enforces STOP itself); any other text from a tenant's number becomes a maintenance ticket that goes
// through triage. Unknown numbers get no reply.

const STOP = /^\s*(stop|stopall|unsubscribe|cancel|end|quit|revoke|opt ?out)\s*$/i;
const START = /^\s*(start|unstop|yes|opt ?in)\s*$/i;
const HELP = /^\s*(help|info)\s*$/i;
const twiml = (message) =>
  new NextResponse(`<?xml version="1.0" encoding="UTF-8"?><Response>${message ? `<Message>${message.replace(/[<&>]/g, '')}</Message>` : ''}</Response>`, {
    headers: { 'Content-Type': 'text/xml' },
  });

export async function POST(request) {
  const token = process.env.TWILIO_AUTH_TOKEN;
  const url = process.env.TWILIO_WEBHOOK_URL;
  const form = Object.fromEntries((await request.formData()).entries());
  const expected = token && url ? Buffer.from(twilioSignature(token, url, form)) : null;
  const given = Buffer.from(request.headers.get('x-twilio-signature') ?? '');
  if (!expected || expected.length !== given.length || !timingSafeEqual(expected, given)) return new NextResponse('Forbidden', { status: 403 });
  if (!isDatabaseConfigured()) return twiml();

  const digits = String(form.From ?? '').replace(/\D/g, '').slice(-10);
  const body = String(form.Body ?? '').trim().slice(0, 1600);
  if (digits.length !== 10 || !body) return twiml();
  // Tenants whose phone number ends with these 10 digits (parameterized; phone numbers are stored free-form).
  const tenants = await withEngine(() =>
    sql.query(
      `SELECT t.id, t.org_id FROM public.tenants t
       WHERE right(regexp_replace(coalesce(t.phone, ''), '\\D', '', 'g'), 10) = ?
         AND EXISTS (SELECT 1 FROM public.leases l WHERE l.tenant_id = t.id AND l.status = 'active')`,
      [digits]
    )
  );
  if (!tenants.length) return twiml();

  if (STOP.test(body) || START.test(body)) {
    const optOut = STOP.test(body);
    await withEngine(async () => {
      for (const t of tenants) {
        await sql.run(
          `INSERT INTO public.contact_consents (tenant_id, org_id, sms_opt_out_at) VALUES (?, ?, CASE WHEN ? THEN now() END)
           ON CONFLICT (tenant_id) DO UPDATE SET sms_opt_out_at = CASE WHEN ? THEN now() ELSE NULL END`,
          [t.id, t.org_id, optOut, optOut]
        );
      }
    });
    return twiml();
  }
  if (HELP.test(body)) return twiml('Text a description of a maintenance problem to open a ticket. For emergencies call 911. Reply STOP to opt out.');

  const t = tenants[0];
  const q = await enqueue({
    workflow: 'sms_inbound', orgId: t.org_id, trigger: 'sms', key: `sms:${String(form.MessageSid ?? '').slice(0, 64) || Date.now()}`,
    input: { tenant_id: t.id, body, message_sid: String(form.MessageSid ?? '').slice(0, 64), from_masked: maskAddress('sms', digits) },
  });
  if (q.created) await runNow(q.id).catch((error) => console.error('sms_inbound failed', error));
  return twiml('Thanks - we received your message and opened a maintenance ticket. If anyone is in danger, call 911.');
}
