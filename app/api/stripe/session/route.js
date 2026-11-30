import { NextResponse } from 'next/server';
import { handleRouteError, jsonError } from '@/lib/payment-input';
import { applyCheckoutSession } from '@/lib/server/rent-payments';
import { rateLimit, requireCaller } from '@/lib/server/route-guard';
import { getStripe } from '@/lib/stripe';

export const dynamic = 'force-dynamic';

/**
 * The renter's browser asks here how its checkout went. The answer comes from Stripe, and the payment is
 * recorded from Stripe's data (the webhook records it too; both are idempotent). Only the renter who started
 * the session can read it.
 */
export async function GET(request) {
  const stripe = getStripe();
  if (!stripe) return jsonError('Online payments are not configured', 503);
  const { caller, response } = await requireCaller(request);
  if (response) return response;
  if (caller.demo) return jsonError('Online payments are turned off in demo mode', 503);
  const limited = await rateLimit(`stripe-session:${caller.key}`, { max: 30, windowSeconds: 600 });
  if (limited) return limited;

  const id = new URL(request.url).searchParams.get('id') ?? '';
  if (!/^cs_(test|live)_[A-Za-z0-9]+$/.test(id)) return jsonError('Invalid checkout session');

  try {
    const session = await stripe.checkout.sessions.retrieve(id, { expand: ['payment_intent.payment_method'] });
    if (session.metadata?.profileId !== caller.userId) return jsonError('Checkout session not found', 404);
    const applied = session.status === 'complete' ? await applyCheckoutSession(session) : { status: 'pending' };
    return NextResponse.json({
      status: session.status,
      paymentStatus: session.payment_status,
      recordedStatus: applied.status,
      amountCents: session.amount_total,
      chargeId: Number(session.metadata?.chargeId) || null,
      reference: typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id ?? null,
      method: session.payment_intent?.payment_method?.type ?? null,
    });
  } catch (error) {
    console.error('Stripe session lookup failed', error?.message);
    return handleRouteError(new Error('Could not check the payment status'));
  }
}
