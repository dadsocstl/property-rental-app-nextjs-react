'use server';

import * as core from '@/lib/core/apply';
import { elevated } from '@/lib/db';
import { runAction } from '@/lib/server/action';
import { sql } from '@/lib/server/pg';

const CHECK_WINDOW = "interval '1 day'";

/**
 * Submits an application using only the identity and income results this server read from Plaid for the
 * signed-in applicant (private.applicant_checks); whatever the browser sends for them is ignored.
 */
export async function submitApplication(values) {
  return runAction(async (claims) => {
    const checks = await elevated(() =>
      sql.query(
        `SELECT kind, status, result, checked_at FROM private.applicant_checks
         WHERE profile_id = ? AND checked_at > now() - ${CHECK_WINDOW}
         ORDER BY checked_at DESC`,
        [claims.sub]
      )
    );
    const identityCheck = checks.find((check) => check.kind === 'identity');
    const incomeCheck = checks.find((check) => check.kind === 'income' && check.status === 'verified');
    const identity = identityCheck?.result ?? null;
    const income = incomeCheck?.result ?? null;

    const result = await core.submitApplication({ ...values, identity, income });

    await elevated(() =>
      sql.run(
        `UPDATE public.applications SET
           idv_status = ?, idv_json = ?, idv_checked_at = ?,
           income_status = ?, income_verified_cents = ?, income_json = ?, income_checked_at = ?
         WHERE id = ? AND submitted_by = ?`,
        [
          identity.status,
          JSON.stringify({ ...identity, label: 'identity' }),
          identityCheck.checked_at,
          income ? 'verified' : 'not_started',
          income?.monthlyCents ?? null,
          income ? JSON.stringify({ ...income, label: 'income' }) : null,
          incomeCheck?.checked_at ?? null,
          result.applicationId,
          claims.sub,
        ]
      )
    );
    return result;
  });
}
