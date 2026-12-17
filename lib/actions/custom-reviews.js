'use server';

import { elevated } from '@/lib/db';
import { isPlatformAdminEmail } from '@/lib/server/admin-emails';
import { runAction } from '@/lib/server/action';
import { sql } from '@/lib/server/pg';

/**
 * Review moderators: platform admins named in the server-only ADMIN_EMAILS with a confirmed email are added to
 * public.platform_moderators the first time they open the moderation queue. Returns whether the caller moderates.
 */
export async function ensureModerator() {
  return runAction(
    async (claims) => {
      if (!(await isPlatformAdminEmail(claims.email))) {
        const row = await sql.one('SELECT 1 AS ok FROM public.platform_moderators WHERE user_id = ?', [claims.sub]);
        return Boolean(row);
      }
      await elevated(async () => {
        const confirmed = await sql.one('SELECT private.email_confirmed(?, ?) AS ok', [claims.sub, claims.email]);
        if (confirmed?.ok) {
          await sql.run('INSERT INTO public.platform_moderators (user_id) VALUES (?) ON CONFLICT (user_id) DO NOTHING', [claims.sub]);
        }
      });
      const row = await sql.one('SELECT 1 AS ok FROM public.platform_moderators WHERE user_id = ?', [claims.sub]);
      return Boolean(row);
    },
    { name: 'reviews.ensureModerator' }
  );
}
