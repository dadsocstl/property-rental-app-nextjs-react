import { NextResponse } from 'next/server';
import { DEMO_DATA } from '@/lib/dev';
import { isDemoClaims, stripeIsLive } from '@/lib/server/demo';
import { getVerifiedClaims } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

/** Tells the pay dialog whether online payment is available. Cards and ACH both go through Stripe Checkout. */
export async function GET() {
  const stripe = Boolean(process.env.STRIPE_SECRET_KEY && process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY);
  const claims = await getVerifiedClaims().catch(() => null);
  const demoUser = isDemoClaims(claims);

  if (DEMO_DATA) {
    return NextResponse.json({
      demo: true,
      simulated: true,
      testMode: false,
      online: false,
      card: false,
      bank: false,
      label: 'Demo payment (no money moved)',
    });
  }

  if (demoUser) {
    const testMode = stripe && !stripeIsLive();
    return NextResponse.json({
      demo: false,
      simulated: !testMode,
      testMode,
      online: testMode,
      card: testMode,
      bank: testMode,
      label: testMode
        ? 'Stripe test mode — no real money moves'
        : 'Simulated (demo) — no real money moves',
    });
  }

  return NextResponse.json({
    demo: false,
    simulated: false,
    testMode: stripe && !stripeIsLive(),
    online: stripe && Boolean(process.env.DATABASE_URL),
    card: stripe,
    bank: stripe,
    label: null,
  });
}
