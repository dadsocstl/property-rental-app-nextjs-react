// Plaid Auth (https://plaid.com/docs/api/products/auth/) reduced to what the app may keep and show:
// institution, account type, the last 2-4 digits and whether the account is verified. Account and routing
// numbers from /auth/get are only checked for presence here; they are never returned, stored or logged.

const VERIFIED = new Set(['automatically_verified', 'manually_verified', 'database_matched', 'database_insights_pass']);
const PENDING = new Set(['pending_automatic_verification', 'pending_manual_verification', 'unsent', 'database_insights_pass_with_caution']);
const EXPIRED = new Set(['verification_expired']);

/** Maps Plaid's accounts[].verification_status (null for Instant Auth) to verified | pending | expired | failed. */
export function bankStatus(verificationStatus, hasNumbers) {
  if (!verificationStatus) return hasNumbers ? 'verified' : 'failed';
  if (VERIFIED.has(verificationStatus)) return 'verified';
  if (PENDING.has(verificationStatus)) return 'pending';
  if (EXPIRED.has(verificationStatus)) return 'expired';
  return 'failed';
}

export function nameMatchFromScore(score) {
  if (score === null || score === undefined) return 'unknown';
  if (score >= 70) return 'match';
  if (score >= 50) return 'partial';
  return 'mismatch';
}

const maskOf = (value) => {
  const text = String(value ?? '').replace(/[^0-9A-Za-z]/g, '');
  return text ? text.slice(-4) : null;
};

/**
 * Summarizes an /auth/get response for one account. The result has no account or routing numbers; `accountId`
 * (Plaid's opaque id) is for server-side storage only and must be stripped before answering the browser.
 */
export function summarizeAuth(data, preferredAccountId = null) {
  const accounts = (data?.accounts ?? []).filter((a) => a.type === 'depository');
  const account = accounts.find((a) => a.account_id === preferredAccountId) ?? accounts.find((a) => a.subtype === 'checking') ?? accounts[0];
  if (!account) return { status: 'failed', reason: 'no_depository_account' };
  const hasNumbers = (data?.numbers?.ach ?? []).some((n) => n.account_id === account.account_id && n.account && n.routing);
  return {
    status: bankStatus(account.verification_status ?? null, hasNumbers),
    method: account.verification_status ? String(account.verification_status) : 'instant_auth',
    accountId: account.account_id,
    accountName: account.official_name ?? account.name ?? null,
    subtype: account.subtype ?? null,
    mask: maskOf(account.mask),
    nameMatch: nameMatchFromScore(account.verification_insights?.name_match_score ?? null),
  };
}

/** What the browser and the database may see. */
export function publicBankSummary(summary, institution) {
  return {
    status: summary.status,
    method: summary.method ?? null,
    institution: institution ?? null,
    accountName: summary.accountName ?? null,
    subtype: summary.subtype ?? null,
    mask: summary.mask ?? null,
    nameMatch: summary.nameMatch ?? 'unknown',
  };
}
