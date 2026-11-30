import 'server-only';
import { DEMO_DATA } from '@/lib/dev';
import { isDatabaseConfigured, sql, withService } from '@/lib/server/pg';
import { canEncrypt, seal } from '@/lib/server/secret-box';

/**
 * Keeps a linked Plaid Item for a signed-in user: the access token is sealed by the app (AES-256-GCM, key in
 * PLAID_TOKEN_ENCRYPTION_KEY) and the ciphertext is stored in Supabase Vault; private.plaid_items keeps only
 * the Vault secret id, and no browser role can read either. Without a database or an encryption key — and always in
 * demo mode — the Item is removed from Plaid instead, so a plaintext token is never kept anywhere.
 */
export async function keepOrRemoveItem(plaid, { accessToken, itemId, userId, purpose, products = [], institution = null, applicationId = null }) {
  if (DEMO_DATA || !userId || !isDatabaseConfigured() || !canEncrypt()) {
    await plaid.itemRemove({ access_token: accessToken }).catch(() => {});
    return { kept: false };
  }
  await withService(async () => {
    const { id } = await sql.one('SELECT private.store_plaid_token(?, ?) AS id', [itemId, seal(accessToken)]);
    await sql.run(
      `INSERT INTO private.plaid_items (profile_id, application_id, item_id, access_token_secret_id, institution_name, products, purpose)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (item_id) DO UPDATE SET access_token_secret_id = excluded.access_token_secret_id, removed_at = NULL`,
      [userId, applicationId, itemId, id, institution, products, purpose]
    );
  });
  return { kept: true };
}

/** Records a verification result the server read from Plaid (encrypted in the database), for submitApplication. */
export async function saveApplicantCheck(userId, kind, result) {
  if (DEMO_DATA || !userId || !isDatabaseConfigured()) return;
  await withService(() =>
    sql.one('SELECT private.save_applicant_check(?, ?, ?, ?::jsonb) AS id', [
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
      `SELECT status, result FROM private.applicant_checks_for(?, interval '30 days') WHERE kind = ?
       ORDER BY checked_at DESC LIMIT 1`,
      [userId, kind]
    )
  );
}
