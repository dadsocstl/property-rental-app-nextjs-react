'use client';

import { useSession } from '@/context/SessionContext';
import { isDemoAccount } from '@/lib/demo';
import { DEMO_DATA, SAMPLE_FALLBACK } from '@/lib/dev';

/** Persistent notice so sample records and demo accounts are never mistaken for the real operation. */
export default function DemoBanner() {
  const session = useSession();
  const liveDemo = isDemoAccount(session?.session?.user ?? session?.user ?? null);
  // SessionProvider wraps this component; signed-out visitors only see the in-browser sample banner.
  if (liveDemo) {
    return (
      <div role='note' className='bg-primary px-4 py-1.5 text-center text-xs font-semibold text-primary-foreground'>
        Demo account, sample data. Changes are reset nightly. Payments are simulated or use Stripe test mode — no real
        money moves, and the demo never sends email or SMS.
      </div>
    );
  }
  if (!DEMO_DATA) return null;
  return (
    <div role='note' className='bg-primary px-4 py-1.5 text-center text-xs font-semibold text-primary-foreground'>
      {SAMPLE_FALLBACK
        ? 'Sample data: this deployment is not connected to its database yet (DATABASE_URL is not set), so every page shows sample records stored in your browser. Nothing here is real.'
        : 'Demo mode: listings, tenants, payments and messages on this site are sample data stored in your browser.'}
    </div>
  );
}
