import { CountryCode, Products } from 'plaid/legacy';
import { NextResponse } from 'next/server';
import { publicBankSummary, summarizeAuth } from '@/lib/bank-verification';
import { jsonError } from '@/lib/payment-input';
import { getPlaid, linkCustomization, plaidErrorMessage } from '@/lib/plaid';
import { ownDraft, recordBankAccount, validApplicationId } from '@/lib/server/application-verification';
import { keepOrRemoveItem } from '@/lib/server/plaid-items';
import { isDatabaseConfigured, sql, withService } from '@/lib/server/pg';
import { rateLimit, requireCaller } from '@/lib/server/route-guard';
import { open } from '@/lib/server/secret-box';
import { compareIdentity } from '@/lib/verification';

export const dynamic = 'force-dynamic';

// Bank account verification for rental applications with Plaid Auth (Link products: ['auth'], plus 'identity'
// for a name match when PLAID_AUTH_IDENTITY_MATCH=true). The public token is exchanged here, /auth/get is read
// here, and only institution, account type, last digits and verification status leave this file. The access
// token is sealed and kept in Vault (lib/server/plaid-items.js) or removed from Plaid when it cannot be kept.

const text = (value, max = 200) => String(value ?? '').trim().slice(0, max);
const withIdentity = () => process.env.PLAID_AUTH_IDENTITY_MATCH === 'true';

async function linkToken(plaid, userId) {
  const { data } = await plaid.linkTokenCreate({
    client_name: 'Timeless Carat Properties',
    country_codes: [CountryCode.Us],
    language: 'en',
    ...linkCustomization(),
    user: { client_user_id: `renter-${String(userId).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)}` },
    products: withIdentity() ? [Products.Auth, Products.Identity] : [Products.Auth],
    account_filters: { depository: { account_subtypes: ['checking', 'savings'] } },
  });
  return data.link_token;
}

async function nameMatchFromIdentity(plaid, accessToken, accountId, applicant) {
  if (!withIdentity() || !applicant) return null;
  try {
    const { data } = await plaid.identityGet({ access_token: accessToken, options: { account_ids: [accountId] } });
    const owners = data.accounts.flatMap((a) => a.owners ?? []);
    const result = compareIdentity(applicant, owners);
    return result.status === 'mismatch' ? 'mismatch' : result.status === 'partial' ? 'partial' : 'match';
  } catch {
    return null;
  }
}

async function exchange(plaid, caller, body) {
  const publicToken = text(body.publicToken, 300);
  if (!publicToken) return jsonError('Missing bank connection');
  const applicationId = validApplicationId(body.applicationId);
  const draft = await ownDraft(caller.userId, applicationId);
  if (applicationId && caller.userId && isDatabaseConfigured() && !draft) return jsonError('Application not found or already submitted', 404);
  const institution = text(body.institution, 120) || null;

  const { data: tokens } = await plaid.itemPublicTokenExchange({ public_token: publicToken });
  const accessToken = tokens.access_token;
  let summary;
  try {
    const { data } = await plaid.authGet({ access_token: accessToken });
    summary = summarizeAuth(data, text(body.accountId, 100) || null);
    if (summary.accountId) {
      const applicant = draft ? { firstName: draft.first_name, lastName: draft.last_name, email: draft.email, phone: draft.phone } : null;
      summary.nameMatch = (await nameMatchFromIdentity(plaid, accessToken, summary.accountId, applicant)) ?? summary.nameMatch;
    }
  } finally {
    // Keep the Item (sealed, in Vault) so micro-deposit verifications can be re-checked; otherwise remove it.
    await keepOrRemoveItem(plaid, {
      accessToken,
      itemId: tokens.item_id,
      userId: caller.userId,
      purpose: 'bank_link',
      products: withIdentity() ? ['auth', 'identity'] : ['auth'],
      institution,
      applicationId: draft?.id ?? null,
    }).catch((error) => console.error('Could not store the Plaid Item', error?.message));
  }
  const safe = publicBankSummary(summary, institution);
  if (safe.status !== 'failed') {
    await recordBankAccount(caller.userId, draft?.id ?? null, safe, { plaidAccountId: summary.accountId, itemId: tokens.item_id });
  }
  return NextResponse.json(safe);
}

async function storedAccount(userId, bankAccountId) {
  return withService(() =>
    sql.one(
      `SELECT b.id, b.plaid_account_id, b.institution_name, i.access_token_secret_id, i.item_id
       FROM public.bank_accounts b LEFT JOIN private.plaid_items i ON i.id = b.plaid_item_ref
       WHERE b.id = ? AND b.profile_id = ? AND b.removed_at IS NULL`,
      [bankAccountId, userId]
    )
  );
}

async function accessTokenFor(account) {
  if (!account?.access_token_secret_id) return null;
  const row = await withService(() => sql.one('SELECT private.read_plaid_token(?) AS sealed', [account.access_token_secret_id]));
  return row?.sealed ? open(row.sealed) : null;
}

/** Re-reads /auth/get for an account still waiting on micro-deposits. */
async function refresh(plaid, caller, body) {
  const account = await storedAccount(caller.userId, Number(body.bankAccountId));
  const accessToken = await accessTokenFor(account);
  if (!accessToken) return jsonError('This account cannot be re-checked. Link it again.', 409);
  const { data } = await plaid.authGet({ access_token: accessToken, options: { account_ids: [account.plaid_account_id] } });
  const safe = publicBankSummary(summarizeAuth(data, account.plaid_account_id), account.institution_name);
  await withService(() =>
    sql.run(
      `UPDATE public.bank_accounts SET verification_status = ?, verified_at = CASE WHEN ? = 'verified' THEN now() ELSE verified_at END
       WHERE id = ? AND profile_id = ?`,
      [safe.status, safe.status, account.id, caller.userId]
    )
  );
  return NextResponse.json(safe);
}

/** Unlinks: removes the Item at Plaid, deletes the sealed token and marks the account removed. */
async function remove(plaid, caller, body) {
  const account = await storedAccount(caller.userId, Number(body.bankAccountId));
  if (!account) return jsonError('Bank account not found', 404);
  const accessToken = await accessTokenFor(account).catch(() => null);
  if (accessToken) await plaid.itemRemove({ access_token: accessToken }).catch(() => {});
  await withService(async () => {
    await sql.run('UPDATE public.bank_accounts SET removed_at = now() WHERE id = ? AND profile_id = ?', [account.id, caller.userId]);
    if (account.item_id) {
      await sql.run('UPDATE private.plaid_items SET removed_at = now() WHERE item_id = ?', [account.item_id]);
      if (account.access_token_secret_id) await sql.one('SELECT private.forget_plaid_token(?)', [account.access_token_secret_id]);
    }
  });
  return NextResponse.json({ ok: true, message: 'Bank account removed' });
}

export async function POST(request) {
  const plaid = getPlaid();
  if (!plaid) return jsonError('Bank verification is not configured', 503);
  const { caller, response } = await requireCaller(request);
  if (response) return response;
  const limited = await rateLimit(`plaid-bank:${caller.key}`, { max: 20, windowSeconds: 600 });
  if (limited) return limited;
  const body = (await request.json().catch(() => null)) ?? {};

  try {
    if (body.step === 'link') {
      if (!caller.userId && !caller.demo) return jsonError('Sign in first', 401);
      return NextResponse.json({ method: 'plaid_auth', linkToken: await linkToken(plaid, caller.userId ?? caller.key) });
    }
    if (body.step === 'exchange') return await exchange(plaid, caller, body);
    if (!caller.userId || !isDatabaseConfigured()) return jsonError('Not available in demo mode', 400);
    if (body.step === 'refresh') return await refresh(plaid, caller, body);
    if (body.step === 'remove') return await remove(plaid, caller, body);
    return jsonError('Unknown step');
  } catch (error) {
    // Plaid error messages carry no account data; never log request or response bodies here.
    return jsonError(plaidErrorMessage(error), 502);
  }
}
