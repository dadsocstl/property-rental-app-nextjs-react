// Demo mode and the dev sign-in bypass.
//
// DEMO_DATA seeds the browser database with sample listings, tenants, leases, payments, tickets and leads
// so every page has something to show. It is ON by default in `next dev` and OFF in production builds;
// set NEXT_PUBLIC_DEMO_DATA=true to force it on (e.g. a preview deployment) or =false to turn it off locally.
// Demo data is stored in a separate browser database from live data, so switching modes never mixes them.
export const DEMO_DATA =
  process.env.NEXT_PUBLIC_DEMO_DATA === 'true' ||
  (process.env.NODE_ENV === 'development' && process.env.NEXT_PUBLIC_DEMO_DATA !== 'false');

// In `next dev` with demo data the app signs in as a seeded account so every page is reachable without
// the login flow. Production builds never take this path. Set NEXT_PUBLIC_DISABLE_DEV_BYPASS=true to test
// the real sign-in flow locally.
export const DEV_BYPASS =
  process.env.NODE_ENV === 'development' && DEMO_DATA && process.env.NEXT_PUBLIC_DISABLE_DEV_BYPASS !== 'true';

/**
 * Accounts whose email is listed in NEXT_PUBLIC_ADMIN_EMAILS (comma separated) get the admin role when they
 * sign in. This is how the first administrator is created on a live (non-demo) deployment.
 */
export const ADMIN_EMAILS = (process.env.NEXT_PUBLIC_ADMIN_EMAILS ?? '')
  .split(',')
  .map((email) => email.trim().toLowerCase())
  .filter(Boolean);

export const isAdminEmail = (email) => ADMIN_EMAILS.includes(String(email ?? '').trim().toLowerCase());

export const DEV_ACCOUNTS = [
  {
    username: 'Host 1',
    email: 'host1@propertyrental.example',
    role: 'Admin · manages tenants & landlords',
  },
  {
    username: 'Host 2',
    email: 'host2@propertyrental.example',
    role: 'Host · owns listings',
  },
  {
    username: 'Riley Renter',
    email: 'riley@propertyrental.example',
    role: 'Renter · no listings',
  },
];

export const DEFAULT_DEV_ACCOUNT = DEV_ACCOUNTS[0];

const SIGNED_OUT_KEY = 'property-rental.dev-signed-out';

export function devSignedOut() {
  try {
    return sessionStorage.getItem(SIGNED_OUT_KEY) === '1';
  } catch {
    return false;
  }
}

export function setDevSignedOut(value) {
  try {
    if (value) sessionStorage.setItem(SIGNED_OUT_KEY, '1');
    else sessionStorage.removeItem(SIGNED_OUT_KEY);
  } catch {}
}
