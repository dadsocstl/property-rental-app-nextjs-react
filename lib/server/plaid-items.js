import 'server-only';
import { DEMO_DATA } from '@/lib/dev';
import { isDatabaseConfigured, sql, withService } from '@/lib/server/pg';
import { canEncrypt, seal } from '@/lib/server/secret-box';

/**
 * Keeps a linked Plaid Item for a signed-in user: the access token is encrypted (AES-256-GCM) and stored in
 * private.plaid_items, which no browser role can read. Without a database or an encryption key — and always in
 * demo mode — the Item is removed from Plaid instead, so a plaintext token is never kept anywhere.
 */
export async function keepOrRemoveItem(plaid, { accessToken, itemId, userId, purpose, products = [], institution = null, applicationId = null }) {
  if (DEMO_DATA || !userId || !isDatabaseConfigured() || !canEncrypt()) {
    await plaid.itemRemove({ access_token: accessToken }).catch(() => {});
    return { kept: false };
  }
  await withService(() =>
    sql.run(
      `INSERT INTO private.plaid_items (profile_id, application_id, item_id, access_token_ciphertext, institution_name, products, purpose)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (item_id) DO UPDATE SET access_token_ciphertext = excluded.access_token_ciphertext, removed_at = NULL`,
      [userId, applicationId, itemId, seal(accessToken), institution, products, purpose]
    )
  );
  return { kept: true };
}

/** Records a verification result the server read from Plaid, for submitApplication to copy onto the application. */
export async function saveApplicantCheck(userId, kind, result) {
  if (DEMO_DATA || !userId || !isDatabaseConfigured()) return;
  await withService(() =>
    sql.run('INSERT INTO private.applicant_checks (profile_id, kind, status, result) VALUES (?, ?, ?, ?)', [
      userId,
      kind,
      result.status ?? 'pending',
      JSON.stringify(result),
    ])
  );
}

export async function latestApplicantCheck(userId, kind) {
  return withService(() =>
    sql.one(
      `SELECT status, result FROM private.applicant_checks WHERE profile_id = ? AND kind = ?
       ORDER BY checked_at DESC LIMIT 1`,
      [userId, kind]
    )
  );
}
