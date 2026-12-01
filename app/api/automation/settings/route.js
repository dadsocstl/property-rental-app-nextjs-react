import { publicErrorMessage } from '@/lib/server/errors';
import { sql, withUser } from '@/lib/server/pg';
import { json, requireRole } from '@/lib/workflows/http';

export const dynamic = 'force-dynamic';

const TIME = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
const days = (v, fallback) => {
  const list = (Array.isArray(v) ? v : String(v ?? '').split(',')).map((x) => Number(String(x).trim())).filter((n) => Number.isInteger(n) && n > 0 && n <= 60);
  return list.length ? [...new Set(list)].sort((a, b) => a - b).slice(0, 10) : fallback;
};

/** Admins update their organization's automation settings (RLS: admins only). */
export async function POST(request) {
  const { caller, response } = await requireRole('admin');
  if (response) return response;
  const b = await request.json().catch(() => ({}));
  const tz = String(b.timezone ?? 'America/Chicago');
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
  } catch {
    return json({ error: 'Unknown time zone' }, 400);
  }
  if (!TIME.test(b.quiet_hours_start ?? '21:00') || !TIME.test(b.quiet_hours_end ?? '08:00')) return json({ error: 'Quiet hours must be HH:MM' }, 400);
  const phone = b.pm_alert_phone ? String(b.pm_alert_phone).replace(/[^\d+]/g, '') : null;
  if (phone && !/^\+[1-9][0-9]{6,14}$/.test(phone)) return json({ error: 'Alert phone must be in +15555550123 format' }, 400);
  try {
    await withUser(
      caller.claims,
      () =>
        sql.run(
          `INSERT INTO public.automation_settings (org_id, timezone, formal_notice_auto_send, quiet_hours_start, quiet_hours_end, sms_enabled,
             email_enabled, voice_alerts_enabled, pm_alert_email, pm_alert_phone, teams_alerts, count_all_lawful_income, gas_utility_phone,
             reminder_days, formal_days)
           VALUES (private.current_org_id(), ?, ?, ?::time, ?::time, ?, ?, ?, ?, ?, ?, ?, ?, ?::int[], ?::int[])
           ON CONFLICT (org_id) DO UPDATE SET timezone = excluded.timezone, formal_notice_auto_send = excluded.formal_notice_auto_send,
             quiet_hours_start = excluded.quiet_hours_start, quiet_hours_end = excluded.quiet_hours_end, sms_enabled = excluded.sms_enabled,
             email_enabled = excluded.email_enabled, voice_alerts_enabled = excluded.voice_alerts_enabled, pm_alert_email = excluded.pm_alert_email,
             pm_alert_phone = excluded.pm_alert_phone, teams_alerts = excluded.teams_alerts, count_all_lawful_income = excluded.count_all_lawful_income,
             gas_utility_phone = excluded.gas_utility_phone, reminder_days = excluded.reminder_days, formal_days = excluded.formal_days`,
          [tz, Boolean(b.formal_notice_auto_send), b.quiet_hours_start ?? '21:00', b.quiet_hours_end ?? '08:00', b.sms_enabled !== false,
            b.email_enabled !== false, Boolean(b.voice_alerts_enabled), b.pm_alert_email ? String(b.pm_alert_email).trim().slice(0, 320) : null, phone,
            Boolean(b.teams_alerts), b.count_all_lawful_income !== false, b.gas_utility_phone ? String(b.gas_utility_phone).slice(0, 40) : null,
            `{${days(b.reminder_days, [1, 3]).join(',')}}`, `{${days(b.formal_days, [5, 10]).join(',')}}`]
        ),
      { orgId: caller.orgId }
    );
    return json({ ok: true });
  } catch (error) {
    return json({ error: publicErrorMessage(error) }, 400);
  }
}
