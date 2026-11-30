import 'server-only';
import { DEMO_DATA } from '@/lib/dev';
import { isDatabaseConfigured, sql, withService } from '@/lib/server/pg';

// Server-side writes of verification results onto the applicant's own draft application. The browser never
// writes these columns (the database refuses it); the API routes call this after reading the result from Plaid.

const live = () => !DEMO_DATA && isDatabaseConfigured();
const APP_ID = /^\d{1,12}$/;

export const validApplicationId = (value) => (APP_ID.test(String(value ?? '')) ? Number(value) : null);

/** The caller's draft (name/email for Plaid user fields), or null. */
export async function ownDraft(userId, applicationId) {
  if (!live() || !userId || !applicationId) return null;
  return withService(() =>
    sql.one(
      "SELECT id, first_name, last_name, email, phone FROM public.applications WHERE id = ? AND submitted_by = ? AND status = 'draft'",
      [applicationId, userId]
    )
  );
}

export async function attachIdentity(userId, applicationId, result) {
  if (!live() || !userId || !applicationId) return false;
  const kept = {
    method: result.method,
    status: result.status,
    steps: result.steps ?? undefined,
    checks: result.checks ?? undefined,
    nameMatches: result.nameMatches ?? undefined,
    verificationId: result.verificationId ?? undefined,
    completedAt: result.completedAt ?? undefined,
  };
  const changed = await withService(() =>
    sql.run(
      `UPDATE public.applications SET idv_status = ?, idv_json = ?, idv_checked_at = now()
       WHERE id = ? AND submitted_by = ? AND status = 'draft'`,
      [result.status, JSON.stringify(kept), applicationId, userId]
    )
  );
  return changed > 0;
}

export async function attachIncome(userId, applicationId, result) {
  if (!live() || !userId || !applicationId || result.status !== 'verified') return false;
  const changed = await withService(() =>
    sql.run(
      `UPDATE public.applications SET income_status = 'verified', income_verified_cents = ?, income_json = ?, income_checked_at = now()
       WHERE id = ? AND submitted_by = ? AND status = 'draft'`,
      [result.monthlyCents ?? null, JSON.stringify({ ...result, plaidUserId: undefined }), applicationId, userId]
    )
  );
  return changed > 0;
}

/** Records a verified (or pending) bank account. `summary` must already be display-safe (publicBankSummary). */
export async function recordBankAccount(userId, applicationId, summary, { plaidAccountId = null, itemId = null } = {}) {
  if (!live() || !userId) return null;
  return withService(async () => {
    const item = itemId ? await sql.one('SELECT id FROM private.plaid_items WHERE item_id = ?', [itemId]) : null;
    const row = await sql.one(
      `INSERT INTO public.bank_accounts (profile_id, application_id, plaid_item_ref, plaid_account_id, institution_name, account_name,
         account_subtype, mask, verification_status, verification_method, name_match, verified_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CASE WHEN ? = 'verified' THEN now() END)
       ON CONFLICT (plaid_account_id) WHERE plaid_account_id IS NOT NULL AND removed_at IS NULL
       DO UPDATE SET verification_status = excluded.verification_status, verified_at = excluded.verified_at,
                     application_id = COALESCE(excluded.application_id, public.bank_accounts.application_id)
       RETURNING id`,
      [userId, applicationId, item?.id ?? null, plaidAccountId, summary.institution, summary.accountName, summary.subtype,
        summary.mask, summary.status, summary.method, summary.nameMatch, summary.status]
    );
    if (applicationId) {
      await sql.run(
        `UPDATE public.applications SET bank_status = ?, bank_institution = ?, bank_account_subtype = ?, bank_mask = ?,
           bank_name_match = ?, bank_checked_at = now()
         WHERE id = ? AND submitted_by = ? AND status = 'draft'`,
        [summary.status, summary.institution, summary.subtype, summary.mask, summary.nameMatch, applicationId, userId]
      );
    }
    return row?.id ?? null;
  });
}
