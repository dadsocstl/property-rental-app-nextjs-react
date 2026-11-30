'use server';

import * as core from '@/lib/core/data';
import { elevated } from '@/lib/db';
import { runAction } from '@/lib/server/action';
import { isServerAdminEmail } from '@/lib/server/admin-emails';
import { sql } from '@/lib/server/pg';

/**
 * The signed-in user's profile, or null. Accounts listed in ADMIN_EMAILS are promoted to admin here, but
 * only once Supabase Auth has confirmed they own that address.
 */
export async function getSessionUser() {
  return runAction(
    async (claims) => {
      if (!claims) return null;
      let user = await core.getSessionUser();
      if (user && user.role !== 'admin' && isServerAdminEmail(user.email)) {
        const promoted = await elevated(() =>
          sql.run(
            `UPDATE public.profiles p SET role = 'admin'
             FROM auth.users u
             WHERE p.id = ? AND u.id = p.id AND u.email_confirmed_at IS NOT NULL AND lower(u.email) = lower(p.email)`,
            [claims.sub]
          )
        );
        if (promoted) user = await core.getSessionUser();
      }
      return user;
    },
    { access: 'public' }
  );
}

/** Live accounts change their display name here; email changes go through Supabase Auth (confirmation mail). */
export async function updateProfile(_userId, { name } = {}) {
  return runAction(async () => {
    const nextName = String(name ?? '').trim().slice(0, 20);
    if (!nextName) throw new Error('Name is required');
    await sql.run('UPDATE public.profiles SET username = ? WHERE id = auth.uid()', [nextName]);
    return core.getSessionUser();
  });
}
