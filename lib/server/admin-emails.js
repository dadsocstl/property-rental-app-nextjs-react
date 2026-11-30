import 'server-only';

/**
 * Emails that become administrators the first time they sign in with a confirmed address. Prefer the
 * server-only ADMIN_EMAILS; NEXT_PUBLIC_ADMIN_EMAILS is still read so older deployments keep working.
 */
export function serverAdminEmails() {
  return (process.env.ADMIN_EMAILS ?? process.env.NEXT_PUBLIC_ADMIN_EMAILS ?? '')
    .split(',')
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
}

export const isServerAdminEmail = (email) => serverAdminEmails().includes(String(email ?? '').trim().toLowerCase());
