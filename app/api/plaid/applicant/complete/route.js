import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/payment-input';
import { getPlaid, plaidErrorCode, plaidErrorMessage } from '@/lib/plaid';
import { attachIdentity, attachIncome, ownDraft, validApplicationId } from '@/lib/server/application-verification';
import { keepOrRemoveItem, latestApplicantCheck, saveApplicantCheck } from '@/lib/server/plaid-items';
import { rateLimit, requireCaller } from '@/lib/server/route-guard';
import { livePlaidBlockedForDemo } from '@/lib/server/demo';
import { compareIdentity, summarizeBankIncome, summarizeIdv } from '@/lib/verification';

export const dynamic = 'force-dynamic';

const text = (value, max = 200) => String(value ?? '').trim().slice(0, max);
const PLAID_USER_ID = /^[A-Za-z0-9_-]{10,100}$/;

function applicantFrom(body) {
  return {
    firstName: text(body?.applicant?.firstName, 100),
    lastName: text(body?.applicant?.lastName, 100),
    email: text(body?.applicant?.email),
    phone: text(body?.applicant?.phone, 40),
  };
}

/** Reads the finished Identity Verification session for this applicant from Plaid, never from the browser. */
async function readIdv(plaid, applicantId, applicant) {
  const userId = `applicant-${text(applicantId, 64).replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const { data } = await plaid.identityVerificationList({
    template_id: process.env.PLAID_IDV_TEMPLATE_ID,
    client_user_id: userId,
  });
  // Only sessions for this applicant's own client_user_id and this template count.
  const latest = [...data.identity_verifications]
    .filter((idv) => idv.client_user_id === userId && (!idv.template?.id || idv.template.id === process.env.PLAID_IDV_TEMPLATE_ID))
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))[0];
  if (!latest) return { method: 'plaid_idv', status: 'pending' };
  return summarizeIdv(latest, applicant);
}

async function readBankIdentity(plaid, publicToken, institution, applicant, userId) {
  const exchange = await plaid.itemPublicTokenExchange({ public_token: publicToken });
  const accessToken = exchange.data.access_token;
  const itemId = exchange.data.item_id;
  try {
    const { data } = await plaid.identityGet({ access_token: accessToken });
    const owners = data.accounts.flatMap((account) => account.owners ?? []);
    const result = compareIdentity(applicant, owners);
    // Name must match for the applicant to count as verified; email and phone only add confidence.
    const status = result.status === 'mismatch' ? 'failed' : result.status === 'partial' ? 'review' : 'verified';
    return { ...result, method: 'plaid_identity', status, institution: institution ?? result.institution ?? null };
  } finally {
    // Kept encrypted on the server (private.plaid_items) when configured; otherwise removed from Plaid.
    await keepOrRemoveItem(plaid, { accessToken, itemId, userId, purpose: 'applicant_identity', products: ['identity'], institution }).catch(
      () => {}
    );
  }
}

export async function POST(request) {
  const plaid = getPlaid();
  if (!plaid) return jsonError('Applicant verification is not configured', 503);

  const { caller, response } = await requireCaller(request);
  if (response) return response;
  const blocked = livePlaidBlockedForDemo(caller);
  if (blocked) return blocked;
  const limited = await rateLimit(`plaid-complete:${caller.key}`, { max: 40, windowSeconds: 600 });
  if (limited) return limited;

  const body = await request.json().catch(() => null);
  const draft = await ownDraft(caller.userId, validApplicationId(body?.applicationId));
  // A saved draft is the source of truth for who is being verified.
  const applicant = draft
    ? { firstName: draft.first_name, lastName: draft.last_name, email: draft.email ?? '', phone: draft.phone ?? '' }
    : applicantFrom(body);
  const applicantId = caller.userId ?? body?.applicantId;

  try {
    if (body?.step === 'identity') {
      if (!applicant.firstName || !applicant.lastName) return jsonError('Enter your first and last name first');
      let result;
      if (body.method === 'plaid_idv') {
        if (!applicantId) return jsonError('Missing applicant');
        result = await readIdv(plaid, applicantId, applicant);
      } else {
        const publicToken = text(body.publicToken, 300);
        if (!publicToken) return jsonError('Missing bank connection');
        result = await readBankIdentity(plaid, publicToken, text(body.institution, 120), applicant, caller.userId);
      }
      if (result.status !== 'pending') {
        await saveApplicantCheck(caller.userId, 'identity', result);
        await attachIdentity(caller.userId, draft?.id, result);
      }
      return NextResponse.json(result);
    }

    if (body?.step === 'income') {
      // Live: the Plaid user id comes from what /link-token stored for this account, not from the browser.
      const stored = caller.userId ? await latestApplicantCheck(caller.userId, 'income') : null;
      const plaidUserId = caller.userId ? stored?.result?.plaidUserId : text(body.plaidUserId, 100);
      if (!PLAID_USER_ID.test(plaidUserId ?? '')) return jsonError('Missing income session');
      const result = summarizeBankIncome((await plaid.creditBankIncomeGet({ user_id: plaidUserId })).data);
      if (result.status !== 'pending') {
        await saveApplicantCheck(caller.userId, 'income', { ...result, plaidUserId });
        await attachIncome(caller.userId, draft?.id, result);
      }
      return NextResponse.json({ ...result, plaidUserId: undefined });
    }

    return jsonError('Unknown verification step');
  } catch (error) {
    // Income is generated asynchronously after Link closes; the form retries on this.
    if (['INCOME_VERIFICATION_NOT_FOUND', 'PRODUCT_NOT_READY'].includes(plaidErrorCode(error))) {
      return NextResponse.json({ status: 'pending' });
    }
    return jsonError(plaidErrorMessage(error), 502);
  }
}
