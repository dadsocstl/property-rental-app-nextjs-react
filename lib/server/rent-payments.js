import 'server-only';
import { CHARGE_SELECT, todayIso, withChargeStatus } from '@/lib/core/admin';
import { sql, withService, withUser } from '@/lib/server/pg';

export const MIN_PAYMENT_CENTS = 100;

const monthName = (period) => {
  const [y, m] = period.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
};

/**
 * The charge as the signed-in renter is allowed to see it (RLS limits tenants to their own leases), with its
 * outstanding balance computed from recorded payments. Amounts are always taken from here, never the browser.
 */
export async function payableCharge(claims, chargeId) {
  const row = await withUser(claims, () =>
    sql.one(`${CHARGE_SELECT} WHERE c.id = ? AND l.tenant_id IN (SELECT private.my_tenant_ids())`, [chargeId])
  );
  if (!row) return null;
  const charge = withChargeStatus(row, todayIso());
  return {
    ...charge,
    description: `Rent for ${monthName(charge.period)} — ${charge.unit_name}, ${charge.property_name}`,
  };
}

/**
 * The amount to collect: the full balance by default, or a smaller partial payment the renter asked for, as
 * long as it is between $1 and the balance. Returns null when the requested amount is not allowed.
 */
export function amountToCollect(charge, requestedCents) {
  if (requestedCents === undefined || requestedCents === null || requestedCents === '') return charge.balance_cents;
  const cents = Number(requestedCents);
  if (!Number.isInteger(cents) || cents < MIN_PAYMENT_CENTS || cents > charge.balance_cents) return null;
  return cents;
}

export async function recordAttempt({ chargeId, profileId, amountCents, sessionId }) {
  await withService(() =>
    sql.run(
      `INSERT INTO public.payment_attempts (charge_id, profile_id, amount_cents, stripe_checkout_session_id)
       VALUES (?, ?, ?, ?) ON CONFLICT (stripe_checkout_session_id) DO NOTHING`,
      [chargeId, profileId, amountCents, sessionId]
    )
  );
}

const methodFor = (type) => (type === 'us_bank_account' ? 'ach' : type === 'card' ? 'card' : 'other');

/**
 * Applies what Stripe reports about a Checkout Session. Idempotent: the webhook, its retries and the
 * browser's return trip can all call it; a payment is inserted at most once per PaymentIntent.
 * `session` must come from Stripe (webhook event or API retrieve), never from the browser.
 */
export async function applyCheckoutSession(session, { failed = false, expired = false } = {}) {
  const chargeId = Number(session.metadata?.chargeId);
  if (!Number.isInteger(chargeId) || chargeId <= 0) return { ignored: true };
  const intent = typeof session.payment_intent === 'string' ? { id: session.payment_intent } : session.payment_intent;
  const methodType = intent?.payment_method?.type ?? intent?.payment_method_types?.[0] ?? null;
  const paid = session.payment_status === 'paid' && !failed;
  const status = paid ? 'succeeded' : failed ? 'failed' : expired ? 'expired' : session.status === 'complete' ? 'processing' : 'pending';

  return withService(async () => {
    await sql.run(
      `INSERT INTO public.payment_attempts (charge_id, profile_id, amount_cents, status, stripe_checkout_session_id,
         stripe_payment_intent_id, payment_method_type, failure_message)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (stripe_checkout_session_id) DO UPDATE SET
         status = CASE WHEN payment_attempts.status = 'succeeded' THEN 'succeeded' ELSE excluded.status END,
         stripe_payment_intent_id = COALESCE(excluded.stripe_payment_intent_id, payment_attempts.stripe_payment_intent_id),
         payment_method_type = COALESCE(excluded.payment_method_type, payment_attempts.payment_method_type),
         failure_message = excluded.failure_message`,
      [
        chargeId,
        session.metadata?.profileId || null,
        session.amount_total,
        status,
        session.id,
        intent?.id ?? null,
        methodType,
        failed ? 'The bank payment failed' : null,
      ]
    );
    if (!paid || !intent?.id) return { status };
    const inserted = await sql.run(
      `INSERT INTO public.payments (charge_id, paid_on, amount_cents, method, reference, stripe_payment_intent_id, stripe_checkout_session_id)
       VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
      [chargeId, todayIso(), session.amount_total, methodFor(methodType), intent.id, intent.id, session.id]
    );
    return { status, recorded: inserted > 0 };
  });
}
