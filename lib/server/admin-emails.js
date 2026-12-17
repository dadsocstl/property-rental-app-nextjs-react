import 'server-only';
import { queryPlatformAdmin } from '@/lib/server/pg';

/**
 * Legacy env-based admin list (server-only ADMIN_EMAILS). Prefer managing admins in public.platform_admins
 * so no email addresses are ever hardcoded in source code.
 */
export function serverAdminEmails() {
  return (process.env.ADMIN_EMAILS ?? process.env.NEXT_PUBLIC_ADMIN_EMAILS ?? '')
    .split(',')
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
}

export const isServerAdminEmail = (email) => serverAdminEmails().includes(String(email ?? '').trim().toLowerCase());

/**
 * Checks whether `email` is a platform administrator via either the DB-backed `public.platform_admins` table
 * (`private.is_platform_admin`) or the `ADMIN_EMAILS` env var.
 */
export async function isPlatformAdminEmail(email) {
  const normalized = String(email ?? '').trim().toLowerCase();
  if (!normalized) return false;
  if (isServerAdminEmail(normalized)) return true;
  try {
    return await queryPlatformAdmin(normalized);
  } catch {
    return false;
  }
}
