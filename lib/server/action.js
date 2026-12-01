import 'server-only';
import { publicErrorMessage } from '@/lib/server/errors';
import { DATABASE_NOT_CONNECTED } from '@/lib/remote';
import { isDatabaseConfigured, isDeniedError, logDenied, withUser } from '@/lib/server/pg';
import { getVerifiedClaims } from '@/lib/supabase/server';
import { preferredOrgId } from '@/lib/server/org';

/**
 * Runs a lib/core function for a Server Action: verifies the Supabase session, opens a transaction as that
 * user (RLS enforced) and returns `{ data }` or `{ error }`. Errors are returned rather than thrown because
 * Next.js hides thrown Server Action messages in production; lib/remote.js turns `{ error }` back into one.
 *
 * `access: 'public'` lets signed-out visitors through (as the anon role, which can read published listings
 * only); everything else needs a session.
 */
export async function runAction(work, { access = 'user', name = 'server-action' } = {}) {
  let claims = null;
  try {
    if (!isDatabaseConfigured()) return { error: DATABASE_NOT_CONNECTED };
    claims = await getVerifiedClaims();
    if (access !== 'public' && !claims) return { error: 'You must be signed in to do that' };
    const data = await withUser(claims, () => work(claims), { orgId: await preferredOrgId() });
    return { data };
  } catch (error) {
    if (isDeniedError(error)) await logDenied(claims, `action:${name}`, error);
    return { error: publicErrorMessage(error) };
  }
}
