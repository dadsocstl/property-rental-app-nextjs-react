import { NextResponse } from 'next/server';
import { DEMO_DATA } from '@/lib/dev';

export const dynamic = 'force-dynamic';

/** Tells the pay dialog whether online payment is available. Cards and ACH both go through Stripe Checkout. */
export function GET() {
  const stripe = Boolean(process.env.STRIPE_SECRET_KEY && process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY);
  return NextResponse.json({
    demo: DEMO_DATA,
    online: !DEMO_DATA && stripe && Boolean(process.env.DATABASE_URL),
    card: !DEMO_DATA && stripe,
    bank: !DEMO_DATA && stripe,
  });
}
