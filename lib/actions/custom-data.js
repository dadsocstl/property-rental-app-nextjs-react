'use server';

import * as core from '@/lib/core/data';
import { runAction } from '@/lib/server/action';
import { bootstrapMemberships } from '@/lib/server/org-bootstrap';
import { sql } from '@/lib/server/pg';

/**
 * The signed-in user's profile with their role in the current organization, or null. Links tenant records
 * and bootstraps ADMIN_EMAILS administrators (only for addresses Supabase Auth has confirmed).
 */
export async function getSessionUser() {
  return runAction(
    async (claims) => {
      if (!claims) return null;
      await bootstrapMemberships(claims);
      return core.getSessionUser();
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
