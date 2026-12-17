import 'server-only';
import { elevated } from '@/lib/db';
import { isPlatformAdminEmail } from '@/lib/server/admin-emails';
import { isDemoClaims } from '@/lib/server/demo';
import { refreshOrg, sql } from '@/lib/server/pg';

// Organization bootstrap for the signed-in user. Everything here runs inside the user's request transaction;
// the writes that a user cannot make for themselves (creating an organization, the first admin membership,
// linking tenant records) are done with server privileges and only for the verified caller.

export const PRIMARY_ORG_NAME = process.env.PRIMARY_ORG_NAME || 'Timeless Carat Properties';
export const PRIMARY_ORG_SLUG = process.env.PRIMARY_ORG_SLUG || 'timeless-carat-properties';

const slugify = (text) =>
  String(text ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'org';

/**
 * At sign-in: links tenant records that match the confirmed email (tenant memberships), and makes
 * ADMIN_EMAILS accounts administrators of the primary organization once their email is confirmed.
 */
export async function bootstrapMemberships(claims) {
  if (!claims?.sub) return;
  await elevated(async () => {
    await sql.one('SELECT private.link_tenant_accounts(?) AS linked', [claims.sub]);
    await sql.one('SELECT private.link_contractor_accounts(?) AS linked', [claims.sub]);
    // Demo personas stay in the sample organization and are never promoted into the primary org.
    if (isDemoClaims(claims)) return;
    if (!(await isPlatformAdminEmail(claims.email))) return;
    const confirmed = await sql.one('SELECT private.email_confirmed(?, ?) AS ok', [claims.sub, claims.email]);
    if (!confirmed?.ok) return;
    const org = await sql.one(
      `INSERT INTO public.organizations (name, slug) VALUES (?, ?)
       ON CONFLICT (slug) DO UPDATE SET slug = excluded.slug RETURNING id`,
      [PRIMARY_ORG_NAME, PRIMARY_ORG_SLUG]
    );
    await sql.run(
      `INSERT INTO public.memberships (org_id, user_id, role) VALUES (?, ?, 'admin')
       ON CONFLICT (org_id, user_id) DO UPDATE SET role = 'admin'`,
      [org.id, claims.sub]
    );
  });
  await refreshOrg();
}

/**
 * Before a listing is created: if the caller does not manage any organization, they get their own (they are
 * its administrator), so every property has an owner organization and other organizations never see it.
 */
export async function ensureManagedOrganization(claims, username) {
  if (isDemoClaims(claims)) return;
  const current = await sql.one('SELECT private.org_role() AS role');
  if (current?.role === 'admin' || current?.role === 'landlord') return;
  const managed = await sql.one(
    "SELECT org_id FROM public.memberships WHERE user_id = auth.uid() AND role IN ('admin', 'landlord') ORDER BY created_at LIMIT 1"
  );
  if (managed) {
    await refreshOrg(managed.org_id);
    return;
  }
  const name = `${String(username || 'My').slice(0, 60)} Properties`;
  const slug = `${slugify(username)}-${claims.sub.slice(0, 8)}`;
  const org = await elevated(async () => {
    const created = await sql.one(
      `INSERT INTO public.organizations (name, slug) VALUES (?, ?)
       ON CONFLICT (slug) DO UPDATE SET slug = excluded.slug RETURNING id`,
      [name, slug]
    );
    await sql.run(
      `INSERT INTO public.memberships (org_id, user_id, role) VALUES (?, ?, 'admin') ON CONFLICT (org_id, user_id) DO NOTHING`,
      [created.id, claims.sub]
    );
    return created;
  });
  await refreshOrg(org.id);
}
