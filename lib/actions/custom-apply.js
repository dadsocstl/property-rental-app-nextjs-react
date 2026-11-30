'use server';

import * as core from '@/lib/core/apply';
import { submitApplicationDraft } from '@/lib/core/applications';
import { elevated } from '@/lib/db';
import { runAction } from '@/lib/server/action';
import { sql } from '@/lib/server/pg';

const CHECK_WINDOW = "interval '1 day'";

/**
 * Quick one-page application: creates and signs a draft, attaches only the identity and income results this
 * server read from Plaid for the signed-in applicant (private.applicant_checks; whatever the browser sends for them
 * is ignored), then submits. The database refuses the submission unless identity is verified or in review.
 */
export async function submitApplication(values) {
  return runAction(async (claims) => {
    const checks = await elevated(() =>
      sql.query(
        `SELECT kind, status, result, checked_at FROM private.applicant_checks_for(?, ${CHECK_WINDOW})
         ORDER BY checked_at DESC`,
        [claims.sub]
      )
    );
    const identityCheck = checks.find((check) => check.kind === 'identity');
    const incomeCheck = checks.find((check) => check.kind === 'income' && check.status === 'verified');
    const identity = identityCheck?.result ?? null;
    const income = incomeCheck?.result ?? null;
    if (!identity || !['verified', 'review'].includes(identity.status)) {
      throw new Error('Verify your identity with Plaid before submitting');
    }

    const applicationId = await core.prepareQuickApplication({ ...values, identity: undefined, income: undefined });
    await elevated(() =>
      sql.run(
        `UPDATE public.applications SET
           idv_status = ?, idv_json = ?, idv_checked_at = ?,
           income_status = ?, income_verified_cents = ?, income_json = ?, income_checked_at = ?
         WHERE id = ? AND submitted_by = ? AND status = 'draft'`,
        [
          identity.status,
          JSON.stringify({ ...identity, label: 'identity' }),
          identityCheck.checked_at,
          income ? 'verified' : 'not_started',
          income?.monthlyCents ?? null,
          income ? JSON.stringify({ ...income, plaidUserId: undefined, label: 'income' }) : null,
          incomeCheck?.checked_at ?? null,
          applicationId,
          claims.sub,
        ]
      )
    );
    return submitApplicationDraft(applicationId);
  });
}
