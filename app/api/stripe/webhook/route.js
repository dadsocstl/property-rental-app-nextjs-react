import { NextResponse } from 'next/server';
import { applyCheckoutSession } from '@/lib/server/rent-payments';
import { applyEscrowEvent, ESCROW_EVENTS } from '@/lib/server/escrow-stripe';
import { isDatabaseConfigured, sql, withService } from '@/lib/server/pg';
import { getStripe } from '@/lib/stripe';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const HANDLED = {
  'checkout.session.completed': {},
  'checkout.session.async_payment_succeeded': {},
  'checkout.session.async_payment_failed': { failed: true },
  'checkout.session.expired': { expired: true },
};

/**
 * Stripe → app. Verifies the signature with STRIPE_WEBHOOK_SECRET on the raw body, then records the
 * payment. Card payments arrive paid on `completed`; ACH settles days later on `async_payment_succeeded`.
 * Register this URL in the Stripe Dashboard (Developers → Webhooks) for the four events above, plus the
 * escrow events in lib/server/escrow-stripe.js (ESCROW_EVENTS; account.updated on a Connect endpoint).
 */
export async function POST(request) {
  const stripe = getStripe();
  // The platform endpoint and (optionally) a separate Connect endpoint for connected-account events
  // (account.updated) point here; each has its own signing secret.
  const secrets = [process.env.STRIPE_WEBHOOK_SECRET, process.env.STRIPE_CONNECT_WEBHOOK_SECRET].filter(Boolean);
  if (!stripe || !secrets.length || !isDatabaseConfigured()) {
    return NextResponse.json({ error: 'Webhook not configured' }, { status: 503 });
  }

  const signature = request.headers.get('stripe-signature');
  const payload = await request.text();
  let event = null;
  for (const secret of secrets) {
    try {
      event = stripe.webhooks.constructEvent(payload, signature, secret);
      break;
    } catch {}
  }
  if (!event) return NextResponse.json({ error: 'Invalid signature' }, { status: 400 });

  const options = HANDLED[event.type];
  const escrow = ESCROW_EVENTS.includes(event.type);
  if (!options && !escrow) return NextResponse.json({ received: true, ignored: true });

  try {
    const fresh = await withService(() =>
      sql.run('INSERT INTO private.stripe_events (id, type) VALUES (?, ?) ON CONFLICT (id) DO NOTHING', [event.id, event.type])
    );
    if (!fresh) return NextResponse.json({ received: true, duplicate: true });

    if (escrow) {
      // Milestone payments (separate charges and transfers); rent payments use Checkout events only.
      await applyEscrowEvent(event);
      return NextResponse.json({ received: true });
    }
    // Escrow funding also arrives as a Checkout Session; the payment_intent.* events record it.
    if (event.data.object.metadata?.kind === 'escrow_funding') return NextResponse.json({ received: true, ignored: true });
    // Re-read the session so the payment method type is known (and the data is current).
    const session = await stripe.checkout.sessions.retrieve(event.data.object.id, { expand: ['payment_intent.payment_method'] });
    await applyCheckoutSession(session, options);
    return NextResponse.json({ received: true });
  } catch (error) {
    console.error('Stripe webhook failed', event.type, error?.message);
    // Let Stripe retry: forget the event id so the retry is processed.
    await withService(() => sql.run('DELETE FROM private.stripe_events WHERE id = ?', [event.id])).catch(() => {});
    return NextResponse.json({ error: 'Processing failed' }, { status: 500 });
  }
}
