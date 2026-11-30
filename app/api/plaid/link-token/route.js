import { CountryCode, Products } from 'plaid/legacy';
import { NextResponse } from 'next/server';
import { handleRouteError, jsonError } from '@/lib/payment-input';
import { getPlaid, linkCustomization, plaidErrorMessage } from '@/lib/plaid';
import { rateLimit, requireCaller } from '@/lib/server/route-guard';
import { livePlaidBlockedForDemo } from '@/lib/server/demo';

export const dynamic = 'force-dynamic';

/** Link token for staff verifying a CRM lead's identity against their bank (Plaid Identity). Admins only. */
export async function POST(request) {
  const plaid = getPlaid();
  if (!plaid) return jsonError('Identity verification is not configured', 503);
  const { caller, response } = await requireCaller(request, { admin: true });
  if (response) return response;
  const blocked = livePlaidBlockedForDemo(caller);
  if (blocked) return blocked;
  const limited = await rateLimit(`plaid-link:${caller.key}`, { max: 20, windowSeconds: 600 });
  if (limited) return limited;

  try {
    const { data } = await plaid.linkTokenCreate({
      user: { client_user_id: caller.userId ? `staff-${caller.userId}` : `demo-${caller.key}`.slice(0, 100) },
      client_name: 'Timeless Carat Properties',
      products: [Products.Identity],
      country_codes: [CountryCode.Us],
      language: 'en',
      account_filters: { depository: { account_subtypes: ['checking', 'savings'] } },
      ...linkCustomization(),
    });
    return NextResponse.json({ linkToken: data.link_token });
  } catch (error) {
    return handleRouteError(new Error(plaidErrorMessage(error)));
  }
}
