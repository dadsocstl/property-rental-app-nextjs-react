// In-browser sample data and the dev sign-in bypass.
// Live demo sign-in (real Supabase users in the sample org) is NEXT_PUBLIC_DEMO_MODE — see lib/demo.js.
//
// DEMO_DATA seeds the browser database with sample listings, tenants, leases, payments, tickets and leads
// so every page has something to show. It is ON by default in `next dev` and OFF in production builds;
// set NEXT_PUBLIC_DEMO_DATA=true to force it on (e.g. a preview deployment) or =false to turn it off locally.
// Demo data is stored in a separate browser database from live data, so switching modes never mixes them.
//
// A deployment that has no database yet (DATABASE_URL missing at build time, e.g. a Vercel preview without
// env vars) also falls back to the sample data set instead of showing "The database is not connected yet"
// errors on every page. NEXT_PUBLIC_DATABASE_CONNECTED is derived from DATABASE_URL in next.config.mjs.
// NEXT_PUBLIC_DEMO_DATA=false turns the fallback off (pages then show a "database not connected" notice).
const DEMO_SETTING = process.env.NEXT_PUBLIC_DEMO_DATA;
// On the server DATABASE_URL itself also counts (it is not inlined into the browser bundle).
export const DATABASE_CONNECTED = process.env.NEXT_PUBLIC_DATABASE_CONNECTED === 'true' || Boolean(process.env.DATABASE_URL);
export const SAMPLE_FALLBACK =
  process.env.NODE_ENV !== 'development' && DEMO_SETTING !== 'true' && DEMO_SETTING !== 'false' && !DATABASE_CONNECTED;
export const DEMO_DATA =
  DEMO_SETTING === 'true' || (process.env.NODE_ENV === 'development' && DEMO_SETTING !== 'false') || SAMPLE_FALLBACK;

// Live Supabase demo personas. Canonical definition lives in lib/demo.js.
export { DEMO_LOGIN_ENABLED } from '@/lib/demo';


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

// Dev quick sign-in (local `next dev` with in-browser sample data only). The single public demo sign-in is
// the server-minted persona login in lib/demo.js (/api/demo/login).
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
  {
    username: 'Alex Contractor',
    email: 'alex@propertyrental.example',
    role: 'Contractor · general contractor on the sample escrow projects',
  },
  {
    username: 'Sample Sub (Arch Electric)',
    email: 'sample.sub@example.com',
    role: 'Subcontractor · sees only its own milestones',
  },
  {
    username: 'Sample Inspector',
    email: 'sample.inspector@example.com',
    role: 'Inspector · signs off milestones',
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
