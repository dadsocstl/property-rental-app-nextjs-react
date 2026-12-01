import 'server-only';
import { createHmac } from 'node:crypto';
import { sql } from '@/lib/server/pg';
import { inQuietHours, nextLocalTime } from '@/lib/workflows/time';

// Outbound messages for the workflows: in-app notification, email (Resend), SMS (Twilio), Microsoft Teams
// (incoming webhook) and, behind a flag and only with recorded consent, an ElevenLabs outbound voice call.
// Every attempt is logged in public.communications, including the ones held or blocked:
//   * SMS/voice need recorded consent (contact_consents.sms_consent_at / voice_consent_at) and no opt-out
//     (TCPA); email honours email opt-out for non-urgent purposes.
//   * Non-urgent SMS/voice inside the organization's quiet hours are held until the window ends.
//   * Missing provider keys -> status "not_configured" (nothing is sent, nothing fails).

export const DEFAULT_SETTINGS = {
  timezone: 'America/Chicago',
  formal_notice_auto_send: false,
  quiet_hours_start: '21:00',
  quiet_hours_end: '08:00',
  sms_enabled: true,
  email_enabled: true,
  voice_alerts_enabled: false,
  pm_alert_email: null,
  pm_alert_phone: null,
  teams_alerts: false,
  count_all_lawful_income: true,
  gas_utility_phone: null,
  reminder_days: [1, 3],
  formal_days: [5, 10],
};

export async function loadSettings(orgId) {
  const row = await sql.one('SELECT * FROM public.automation_settings WHERE org_id = ?', [orgId]);
  return { ...DEFAULT_SETTINGS, ...(row ?? {}) };
}

export function maskAddress(channel, to) {
  if (!to) return null;
  if (channel === 'email') {
    const [user, domain] = String(to).split('@');
    return `${user.slice(0, 1)}***@${domain ?? ''}`.slice(0, 80);
  }
  const digits = String(to).replace(/\D/g, '');
  return `***${digits.slice(-4)}`;
}

export function normalizePhone(phone) {
  const digits = String(phone ?? '').replace(/\D/g, '');
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith('1')) return `+${digits}`;
  if (String(phone ?? '').trim().startsWith('+') && digits.length >= 8 && digits.length <= 15) return `+${digits}`;
  return null;
}

export const channelsConfigured = () => ({
  email: Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM),
  sms: Boolean(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && (process.env.TWILIO_FROM_NUMBER || process.env.TWILIO_MESSAGING_SERVICE_SID)),
  teams: Boolean(process.env.TEAMS_WEBHOOK_URL),
  voice: process.env.ELEVENLABS_OUTBOUND_ENABLED === 'true' && Boolean(process.env.ELEVENLABS_API_KEY && process.env.ELEVENLABS_PHONE_NUMBER_ID && process.env.ELEVENLABS_ALERT_AGENT_ID),
});

/**
 * Decides whether a message may go out now. Pure (exported for tests).
 * consent: { sms_consent_at, sms_opt_out_at, email_opt_out_at, voice_consent_at } or null.
 */
export function deliveryDecision({ channel, purpose, urgent = false, recipientKind, consent, settings, now = new Date() }) {
  const s = { ...DEFAULT_SETTINGS, ...(settings ?? {}) };
  if (channel === 'in_app' || channel === 'teams') return { status: 'send' };
  if (channel === 'email') {
    if (!s.email_enabled) return { status: 'not_configured', reason: 'email disabled for this organization' };
    if (!urgent && recipientKind === 'tenant' && consent?.email_opt_out_at) return { status: 'blocked_opt_out' };
    return { status: 'send' };
  }
  if (channel === 'sms' || channel === 'voice') {
    if (channel === 'sms' && !s.sms_enabled) return { status: 'not_configured', reason: 'SMS disabled for this organization' };
    if (channel === 'voice' && !s.voice_alerts_enabled) return { status: 'not_configured', reason: 'voice alerts disabled' };
    // Staff alert numbers (set by an admin) and on-call contractors (who agreed to dispatch texts when added to
    // the on-call list) are business contacts; tenants, applicants and leads need recorded consent.
    if (recipientKind !== 'manager' && recipientKind !== 'contractor') {
      if (consent?.sms_opt_out_at && channel === 'sms') return { status: 'blocked_opt_out' };
      const consentAt = channel === 'sms' ? consent?.sms_consent_at : consent?.voice_consent_at;
      if (!consentAt) return { status: 'blocked_no_consent' };
    }
    if (!urgent && inQuietHours(now, s.timezone, s.quiet_hours_start, s.quiet_hours_end)) {
      return { status: 'held_quiet_hours', scheduledFor: nextLocalTime(now, s.timezone, s.quiet_hours_end) };
    }
    return { status: 'send' };
  }
  return { status: 'failed', reason: `unknown channel ${channel}` };
}

async function sendEmail(to, subject, body) {
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: process.env.EMAIL_FROM, to: [to], subject, text: body, reply_to: process.env.EMAIL_REPLY_TO || undefined }),
    signal: AbortSignal.timeout(10000),
  });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`Resend ${response.status}: ${json?.message ?? ''}`.slice(0, 300));
  return { provider: 'resend', id: json.id ?? null };
}

async function sendSms(to, body) {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const form = new URLSearchParams({ To: to, Body: body.slice(0, 1500) });
  if (process.env.TWILIO_MESSAGING_SERVICE_SID) form.set('MessagingServiceSid', process.env.TWILIO_MESSAGING_SERVICE_SID);
  else form.set('From', process.env.TWILIO_FROM_NUMBER);
  const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${sid}:${process.env.TWILIO_AUTH_TOKEN}`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: form,
    signal: AbortSignal.timeout(10000),
  });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`Twilio ${response.status}: ${json?.message ?? ''}`.slice(0, 300));
  return { provider: 'twilio', id: json.sid ?? null };
}

async function sendTeams(subject, body) {
  const response = await fetch(process.env.TEAMS_WEBHOOK_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      type: 'message',
      attachments: [{
        contentType: 'application/vnd.microsoft.card.adaptive',
        content: {
          $schema: 'http://adaptivecards.io/schemas/adaptive-card.json', type: 'AdaptiveCard', version: '1.4',
          body: [{ type: 'TextBlock', text: subject, weight: 'Bolder', wrap: true }, { type: 'TextBlock', text: body, wrap: true }],
        },
      }],
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error(`Teams webhook ${response.status}`);
  return { provider: 'teams', id: null };
}

// ElevenLabs outbound call (Twilio-connected number in ElevenLabs). The alert agent reads `alert_message`.
async function sendVoice(to, body) {
  const response = await fetch('https://api.elevenlabs.io/v1/convai/twilio/outbound-call', {
    method: 'POST',
    headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      agent_id: process.env.ELEVENLABS_ALERT_AGENT_ID,
      agent_phone_number_id: process.env.ELEVENLABS_PHONE_NUMBER_ID,
      to_number: to,
      conversation_initiation_client_data: { dynamic_variables: { alert_message: body.slice(0, 800) } },
    }),
    signal: AbortSignal.timeout(15000),
  });
  const json = await response.json().catch(() => ({}));
  if (!response.ok || json.success === false) throw new Error(`ElevenLabs outbound ${response.status}: ${json?.message ?? ''}`.slice(0, 300));
  return { provider: 'elevenlabs', id: json.conversation_id ?? json.callSid ?? null };
}

async function transmit(channel, to, subject, body) {
  if (channel === 'email') return sendEmail(to, subject || 'Timeless Carat Properties', body);
  if (channel === 'sms') return sendSms(to, body);
  if (channel === 'teams') return sendTeams(subject || 'Timeless Carat Properties', body);
  if (channel === 'voice') return sendVoice(to, body);
  throw new Error(`unknown channel ${channel}`);
}

/**
 * Sends (or holds / blocks) one message and logs it. `db` is ctx.db (engine transactions).
 * For in_app, `userId` receives a public.notifications row. Returns the communications row status.
 */
export async function sendMessage(db, msg) {
  const {
    orgId, propertyId = null, tenantId = null, leadId = null, recipientKind, channel, to = null, userId = null,
    subject = null, body, purpose, urgent = false, runId = null, reviewId = null, link = null, dedupeKey = null,
  } = msg;
  const configured = channelsConfigured();
  const prepared = await db(async () => {
    const settings = await loadSettings(orgId);
    const consent = tenantId ? await sql.one('SELECT * FROM public.contact_consents WHERE tenant_id = ?', [tenantId]) : null;
    let decision = deliveryDecision({ channel, purpose, urgent, recipientKind, consent, settings });
    if (decision.status === 'send' && channel !== 'in_app' && !configured[channel]) decision = { status: 'not_configured' };
    if (decision.status === 'send' && channel !== 'in_app' && channel !== 'teams' && !to) decision = { status: 'failed', reason: 'no address on file' };
    if (channel === 'in_app' && decision.status === 'send') {
      if (!userId) decision = { status: 'failed', reason: 'recipient has no app account' };
      else {
        await sql.run(
          `INSERT INTO public.notifications (org_id, user_id, kind, title, body, link, dedupe_key)
           VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (dedupe_key) DO NOTHING`,
          [orgId, userId, purpose.slice(0, 40), (subject || 'Update').slice(0, 200), body.slice(0, 2000), link, dedupeKey]
        );
        decision = { status: 'delivered' };
      }
    }
    const row = await sql.one(
      `INSERT INTO public.communications (org_id, property_id, tenant_id, lead_id, recipient_kind, to_masked, channel, purpose,
         subject, body, status, error, review_id, run_id, scheduled_for, sent_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CASE WHEN ? = 'delivered' THEN now() END) RETURNING id`,
      [orgId, propertyId, tenantId, leadId, recipientKind, maskAddress(channel, to), channel, purpose.slice(0, 60),
        subject?.slice(0, 200) ?? null, body.slice(0, 5000), decision.status === 'send' ? 'queued' : decision.status,
        decision.reason ?? null, reviewId, runId, decision.scheduledFor ?? null, decision.status]
    );
    return { id: row.id, decision };
  });
  if (prepared.decision.status !== 'send') return { id: prepared.id, status: prepared.decision.status };
  return deliverQueued(db, prepared.id, { channel, to, subject, body });
}

async function deliverQueued(db, id, { channel, to, subject, body }) {
  try {
    const result = await transmit(channel, to, subject, body);
    await db(() =>
      sql.run("UPDATE public.communications SET status = 'sent', provider = ?, provider_message_id = ?, sent_at = now() WHERE id = ?", [
        result.provider, result.id, id,
      ])
    );
    return { id, status: 'sent' };
  } catch (error) {
    await db(() => sql.run("UPDATE public.communications SET status = 'failed', error = ? WHERE id = ?", [String(error.message).slice(0, 900), id]));
    return { id, status: 'failed', error: error.message };
  }
}

/**
 * Sends messages held for quiet hours whose time has come. Addresses are not stored (only masked), so they
 * are looked up again from the tenant record, and consent is re-checked at send time.
 */
export async function releaseHeldMessages(db, { limit = 50 } = {}) {
  const due = await db(() =>
    sql.query(
      `UPDATE public.communications c SET status = 'queued', scheduled_for = NULL
       WHERE c.id IN (SELECT id FROM public.communications WHERE status = 'held_quiet_hours' AND scheduled_for <= now()
                      ORDER BY scheduled_for LIMIT ? FOR UPDATE SKIP LOCKED)
       RETURNING c.id, c.org_id, c.tenant_id, c.channel, c.subject, c.body, c.recipient_kind, c.purpose`,
      [limit]
    )
  );
  let sent = 0;
  for (const row of due) {
    const target = await db(async () => {
      if (row.recipient_kind === 'manager') {
        const s = await loadSettings(row.org_id);
        return { to: row.channel === 'email' ? s.pm_alert_email : s.pm_alert_phone, consent: null, settings: s };
      }
      const tenant = row.tenant_id ? await sql.one('SELECT email, phone FROM public.tenants WHERE id = ?', [row.tenant_id]) : null;
      const consent = row.tenant_id ? await sql.one('SELECT * FROM public.contact_consents WHERE tenant_id = ?', [row.tenant_id]) : null;
      return { to: row.channel === 'email' ? tenant?.email : normalizePhone(tenant?.phone), consent, settings: await loadSettings(row.org_id) };
    });
    const decision = deliveryDecision({ channel: row.channel, purpose: row.purpose, recipientKind: row.recipient_kind, consent: target.consent, settings: target.settings });
    if (decision.status !== 'send' || !target.to) {
      await db(() => sql.run('UPDATE public.communications SET status = ?, scheduled_for = ? WHERE id = ?', [
        target.to ? decision.status : 'failed', decision.scheduledFor ?? null, row.id,
      ]));
      continue;
    }
    const result = await deliverQueued(db, row.id, { channel: row.channel, to: target.to, subject: row.subject, body: row.body });
    if (result.status === 'sent') sent += 1;
  }
  return { released: due.length, sent };
}

/** Twilio request signature (X-Twilio-Signature): base64 HMAC-SHA1 of URL + sorted POST params. */
export function twilioSignature(authToken, url, params) {
  const data = Object.keys(params).sort().reduce((acc, key) => acc + key + params[key], url);
  return createHmac('sha1', authToken).update(Buffer.from(data, 'utf-8')).digest('base64');
}
