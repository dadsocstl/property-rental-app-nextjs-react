import 'server-only';
import { DEMO_LOGIN_ENABLED, DEMO_PERSONAS, demoPersona, isDemoEmail } from '@/lib/demo';
import { jsonError } from '@/lib/payment-input';
import { isDatabaseConfigured, sql, withService } from '@/lib/server/pg';

export { DEMO_LOGIN_ENABLED, DEMO_PERSONAS, demoPersona, isDemoEmail };

export function isDemoModeEnabled() {
  return DEMO_LOGIN_ENABLED;
}

/** JWT app_metadata.demo is set at provision time and is not user-editable. */
export function isDemoClaims(claims) {
  if (!claims) return false;
  const flag = claims.app_metadata?.demo ?? claims.app_metadata?.is_demo;
  if (flag === true || flag === 'true') return true;
  return isDemoEmail(claims.email);
}

export function stripeIsLive() {
  const key = process.env.STRIPE_SECRET_KEY ?? '';
  return key.startsWith('sk_live_') || key.startsWith('rk_live_') || /_(live)_/.test(key);
}

export function plaidIsLive() {
  return String(process.env.PLAID_ENV ?? 'sandbox').toLowerCase() === 'production';
}

export function livePlaidBlockedForDemo(caller) {
  if (caller?.claims && isDemoClaims(caller.claims) && plaidIsLive()) {
    return jsonError('Demo accounts can only use the Plaid sandbox. Production Plaid is turned off for the demo.', 403);
  }
  return null;
}

/** Vault-held shared password, optionally overridden by DEMO_LOGIN_PASSWORD or DEMO_USER_PASSWORD. Never returned to the client. */
export async function readDemoPassword() {
  const fromEnv = (process.env.DEMO_LOGIN_PASSWORD ?? process.env.DEMO_USER_PASSWORD ?? '').trim();
  if (fromEnv) return fromEnv;
  if (!isDatabaseConfigured()) return null;
  try {
    const row = await withService(() => sql.one('SELECT private.demo_user_password() AS password'));
    return row?.password || null;
  } catch (error) {
    console.error('Could not read the demo password from the database', error?.message);
    return null;
  }
}

export async function ensureDemoData() {
  if (!isDatabaseConfigured()) throw new Error('The database is not connected yet');
  const ready = await withService(() =>
    sql.one(
      `SELECT EXISTS (
         SELECT 1 FROM public.organizations o
         JOIN public.properties p ON p.org_id = o.id
         WHERE o.is_sample
       ) AS ok`
    )
  );
  if (ready?.ok) return { skipped: true };
  return resetDemoData();
}

export async function resetDemoData() {
  if (!isDatabaseConfigured()) throw new Error('The database is not connected yet');
  return withService(async () => {
    const row = await sql.one('SELECT public.reset_demo_data() AS result');
    const orgId = row?.result?.org_id;
    if (orgId) {
      try {
        await sql.one('SELECT private.mark_sample_org_demo_flag(?) AS ok', [orgId]);
      } catch {
        // is_demo exists only after the property-data schema.
      }
    }
    return row;
  });
}

export async function demoOrgId() {
  if (!isDatabaseConfigured()) return null;
  const row = await withService(() =>
    sql.one('SELECT id FROM public.organizations WHERE is_sample ORDER BY created_at LIMIT 1')
  );
  return row?.id ?? null;
}

/**
 * Records a clearly labeled sample payment for a demo renter. No Stripe call is made.
 */
export async function simulateDemoRentPayment({ claims, chargeId, amountCents }) {
  if (!claims?.sub) throw new Error('Sign in first');
  const reference = `Demo (simulated) ${new Date().toISOString().slice(0, 19)}`;
  const sessionId = `cs_demo_${chargeId}_${Date.now()}`;
  const payment = await withService(async () => {
    await sql.run(
      `INSERT INTO public.payment_attempts (
         org_id, charge_id, profile_id, amount_cents, status, stripe_checkout_session_id, payment_method_type
       )
       SELECT c.org_id, c.id, ?, ?, 'succeeded', ?, 'simulated'
         FROM public.rent_charges c WHERE c.id = ?`,
      [claims.sub, amountCents, sessionId, chargeId]
    );
    return sql.one(
      `INSERT INTO public.payments (org_id, charge_id, paid_on, amount_cents, method, reference)
       SELECT c.org_id, c.id, CURRENT_DATE, ?, 'other', ?
         FROM public.rent_charges c WHERE c.id = ?
       RETURNING id, amount_cents, reference`,
      [amountCents, reference, chargeId]
    );
  });
  if (!payment) throw new Error('That rent charge is not on this demo account');
  return {
    simulated: true,
    label: 'Demo (simulated — no live charge)',
    paymentId: payment.id,
    amountCents: payment.amount_cents,
    reference: payment.reference,
    sessionId,
  };
}
