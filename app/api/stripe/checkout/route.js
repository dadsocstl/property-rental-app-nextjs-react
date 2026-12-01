import { NextResponse } from 'next/server';
import { DEMO_DATA } from '@/lib/dev';
import { handleRouteError, jsonError } from '@/lib/payment-input';
import { amountToCollect, payableCharge, recordAttempt } from '@/lib/server/rent-payments';
import { rateLimit, requireCaller } from '@/lib/server/route-guard';
import { isDemoClaims, simulateDemoRentPayment, stripeIsLive } from '@/lib/server/demo';
import { getStripe } from '@/lib/stripe';

export const dynamic = 'force-dynamic';

/**
 * Starts an embedded Stripe Checkout for one of the signed-in renter's rent charges. The amount comes from the
 * database (the charge's outstanding balance); the browser may only ask for a smaller partial payment. Payment
 * methods are the ones enabled in the Stripe Dashboard (cards, and US bank accounts / ACH when turned on).
 */
export async function POST(request) {
  if (DEMO_DATA) return jsonError('Online payments are turned off in demo mode', 503);
  const { caller, response } = await requireCaller(request);
  if (response) return response;
  const limited = await rateLimit(`stripe-checkout:${caller.key}`, { max: 10, windowSeconds: 600 });
  if (limited) return limited;

  try {
    const body = await request.json().catch(() => null);
    const chargeId = Number(body?.chargeId);
    if (!Number.isInteger(chargeId) || chargeId <= 0) return jsonError('Invalid rent charge');
    const charge = await payableCharge(caller.claims, chargeId);
    if (!charge) return jsonError('That rent charge is not on your account', 404);
    if (charge.balance_cents < 100) return jsonError('This charge has nothing left to pay');
    const amountCents = amountToCollect(charge, body?.amountCents);
    if (amountCents === null) return jsonError('Pay between $1.00 and the balance on this charge');

    const stripe = getStripe();
    if (isDemoClaims(caller.claims) && (!stripe || stripeIsLive())) {
      const simulated = await simulateDemoRentPayment({ claims: caller.claims, chargeId: charge.id, amountCents });
      return NextResponse.json(simulated);
    }
    if (!stripe) return jsonError('Online payments are not configured', 503);

    const metadata = { chargeId: String(charge.id), period: charge.period, profileId: caller.userId };
    const session = await stripe.checkout.sessions.create({
      ui_mode: 'embedded_page',
      redirect_on_completion: 'never',
      mode: 'payment',
      customer_email: caller.email || undefined,
      client_reference_id: caller.userId,
      metadata,
      payment_intent_data: { description: charge.description, metadata },
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: 'usd',
            unit_amount: amountCents,
            product_data: { name: 'Rent payment', description: charge.description },
          },
        },
      ],
    });

    await recordAttempt({ chargeId: charge.id, profileId: caller.userId, amountCents, sessionId: session.id });
    return NextResponse.json({ clientSecret: session.client_secret, sessionId: session.id, amountCents, description: charge.description });
  } catch (error) {
    console.error('Stripe checkout failed', error?.message);
    return handleRouteError(new Error('Could not start the payment. Please try again.'));
  }
}
