import { DEMO_DATA } from '@/lib/dev';
import { publicErrorMessage } from '@/lib/server/errors';
import { isDatabaseConfigured, sql, withUser } from '@/lib/server/pg';
import { preferredOrgId } from '@/lib/server/org';
import { getVerifiedClaims } from '@/lib/supabase/server';
import { json } from '@/lib/workflows/http';
import { SMS_CONSENT_TEXT } from '@/lib/workflows/consent-text';

export const dynamic = 'force-dynamic';

/** The signed-in tenant's own contact preferences (RLS: tenant manages own row). */
export async function GET() {
  if (DEMO_DATA || !isDatabaseConfigured()) return json({ available: false });
  const claims = await getVerifiedClaims();
  if (!claims) return json({ error: 'Sign in first' }, 401);
  const row = await withUser(
    claims,
    () =>
      sql.one(
        `SELECT t.id AS tenant_id, c.sms_consent_at, c.sms_opt_out_at, c.email_opt_out_at, c.voice_consent_at
         FROM public.tenants t LEFT JOIN public.contact_consents c ON c.tenant_id = t.id
         WHERE t.id IN (SELECT private.my_tenant_ids()) ORDER BY t.id LIMIT 1`
      ),
    { orgId: await preferredOrgId() }
  );
  return json({ available: Boolean(row), consent_text: SMS_CONSENT_TEXT, ...(row ?? {}) });
}

/** { sms: boolean, voice: boolean, email_reminders: boolean } */
export async function POST(request) {
  if (DEMO_DATA || !isDatabaseConfigured()) return json({ error: 'Live accounts only' }, 503);
  const claims = await getVerifiedClaims();
  if (!claims) return json({ error: 'Sign in first' }, 401);
  const b = await request.json().catch(() => ({}));
  try {
    await withUser(
      claims,
      async () => {
        const tenant = await sql.one('SELECT id FROM public.tenants WHERE id IN (SELECT private.my_tenant_ids()) ORDER BY id LIMIT 1');
        if (!tenant) throw new Error('No tenant record is linked to this account');
        await sql.run(
          `INSERT INTO public.contact_consents (tenant_id, org_id, sms_consent_at, sms_consent_source, sms_opt_out_at, voice_consent_at, email_opt_out_at)
           VALUES (?, private.current_org_id(), CASE WHEN ? THEN now() END, CASE WHEN ? THEN ? END, CASE WHEN ? THEN NULL ELSE now() END,
                   CASE WHEN ? THEN now() END, CASE WHEN ? THEN NULL ELSE now() END)
           ON CONFLICT (tenant_id) DO UPDATE SET
             sms_consent_at = CASE WHEN ? THEN COALESCE(contact_consents.sms_consent_at, now()) END,
             sms_consent_source = CASE WHEN ? THEN COALESCE(contact_consents.sms_consent_source, excluded.sms_consent_source) END,
             sms_opt_out_at = CASE WHEN ? THEN NULL ELSE COALESCE(contact_consents.sms_opt_out_at, now()) END,
             voice_consent_at = CASE WHEN ? THEN COALESCE(contact_consents.voice_consent_at, now()) END,
             email_opt_out_at = CASE WHEN ? THEN NULL ELSE COALESCE(contact_consents.email_opt_out_at, now()) END`,
          [tenant.id, Boolean(b.sms), Boolean(b.sms), `web form: ${SMS_CONSENT_TEXT.slice(0, 150)}`, Boolean(b.sms), Boolean(b.voice), b.email_reminders !== false,
            Boolean(b.sms), Boolean(b.sms), Boolean(b.sms), Boolean(b.voice), b.email_reminders !== false]
        );
      },
      { orgId: await preferredOrgId() }
    );
    return json({ ok: true });
  } catch (error) {
    return json({ error: publicErrorMessage(error) }, 400);
  }
}
