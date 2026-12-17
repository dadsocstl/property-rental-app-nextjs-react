import { NextResponse } from 'next/server';
import { getPlaid } from '@/lib/plaid';
import { isDatabaseConfigured } from '@/lib/server/pg';
import { getOidcConfig } from '@/lib/server/oidc';
import { stripeIsLive } from '@/lib/server/demo';
import { isSupabaseConfigured } from '@/lib/supabase/config';

export const dynamic = 'force-dynamic';

/**
 * Non-secret connection status for Plaid, Stripe, Contractor Escrow, and AletheLabs OIDC.
 * Used by the /escrow hub and /admin dashboard so operators can see what is wired and what remains.
 */
export async function GET() {
  const plaidConfigured = Boolean(getPlaid());
  const stripeConfigured = Boolean(process.env.STRIPE_SECRET_KEY && process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY);
  const stripeLive = stripeConfigured && stripeIsLive();
  const oidc = getOidcConfig();

  return NextResponse.json(
    {
      plaid: {
        configured: plaidConfigured,
        env: process.env.PLAID_ENV || (plaidConfigured ? 'sandbox' : 'unconfigured'),
        bank: plaidConfigured,
        identity: plaidConfigured,
        income: plaidConfigured,
        idvTemplate: plaidConfigured && Boolean(process.env.PLAID_IDV_TEMPLATE_ID),
        tokenEncryption: Boolean(process.env.PLAID_TOKEN_ENCRYPTION_KEY),
      },
      stripe: {
        configured: stripeConfigured,
        mode: !stripeConfigured ? 'unconfigured' : stripeLive ? 'live' : 'test',
        webhookConfigured: Boolean(process.env.STRIPE_WEBHOOK_SECRET),
        escrowConnectEnabled: process.env.ESCROW_STRIPE_ENABLED === 'true',
      },
      escrow: {
        enabled: true,
        mode: process.env.ESCROW_STRIPE_ENABLED === 'true' ? 'stripe-connect' : 'ledger-only',
        routes: {
          hub: '/escrow',
          admin: '/admin/escrow',
          contractors: '/admin/escrow/contractors',
          portal: '/contractor',
        },
      },
      oidc: {
        enabled: oidc.enabled,
        issuer: oidc.issuer,
        verifiedEmailRequired: true,
        domainsNote: 'All verified git.alethelabs.dev accounts and @dadsoc.com',
      },
      platform: {
        databaseConnected: isDatabaseConfigured(),
        supabaseConfigured: isSupabaseConfigured(),
        dbBackedAdmins: true,
      },
    },
    { headers: { 'Cache-Control': 'no-store, max-age=0' } }
  );
}
