import 'server-only';
import { publicErrorMessage } from '@/lib/server/errors';
import { isDatabaseConfigured, withUser } from '@/lib/server/pg';
import { getVerifiedClaims } from '@/lib/supabase/server';

/**
 * Runs a lib/core function for a Server Action: verifies the Supabase session, opens a transaction as that
 * user (RLS enforced) and returns `{ data }` or `{ error }`. Errors are returned rather than thrown because
 * Next.js hides thrown Server Action messages in production; lib/remote.js turns `{ error }` back into one.
 *
 * `access: 'public'` lets signed-out visitors through (as the anon role, which can read published listings
 * only); everything else needs a session.
 */
export async function runAction(work, { access = 'user' } = {}) {
  try {
    if (!isDatabaseConfigured()) return { error: 'The database is not connected yet.' };
    const claims = await getVerifiedClaims();
    if (access !== 'public' && !claims) return { error: 'You must be signed in to do that' };
    const data = await withUser(claims, () => work(claims));
    return { data };
  } catch (error) {
    return { error: publicErrorMessage(error) };
  }
}
