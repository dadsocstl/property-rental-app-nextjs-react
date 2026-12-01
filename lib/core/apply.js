import { optionalCents, optionalText, requireText } from '@/lib/core/admin';
import {
  saveApplicationStep,
  saveDemoVerification,
  signApplication,
  startApplication,
  submitApplicationDraft,
} from '@/lib/core/applications';
import { currentUser, query, transaction } from '@/lib/db';

const ID_STATUSES_THAT_MAY_SUBMIT = ['verified', 'review'];

async function sessionUser() {
  const user = await currentUser();
  if (!user) throw new Error('Sign in to apply');
  return user;
}

/** Units a renter can apply for on a listing: only those the landlord has marked as available. */
export async function getApplyableUnits(propertyId) {
  if (!propertyId) return [];
  return query(
    `SELECT un.id, un.name, un.bedrooms, un.bathrooms, un.sqft, un.market_rent_cents, un.status, p.name AS property_name
     FROM units un JOIN properties p ON p.id = un.property_id
     WHERE un.property_id = ? AND un.status IN ('vacant', 'turnover')
     ORDER BY un.name`,
    [propertyId]
  );
}

/** Applications the signed-in renter has submitted, newest first, with whatever decision has been recorded. */
export async function getMyApplications() {
  const user = await sessionUser();
  return query(
    `SELECT a.id, a.status, a.created_at, a.idv_status, a.income_status, a.income_verified_cents, a.decision_note, a.decided_at,
            un.name AS unit_name, un.market_rent_cents, p.name AS property_name
     FROM applications a
     LEFT JOIN units un ON un.id = a.unit_id
     LEFT JOIN properties p ON p.id = un.property_id
     WHERE a.submitted_by = ?
     ORDER BY a.created_at DESC`,
    [user.id]
  );
}

/**
 * One-page application (the original quick form): creates a draft, fills the personal and income steps and signs
 * it with the applicant's name. Returns the draft id; submitting is a separate step so the server can attach the
 * Plaid results it read itself in between (lib/actions/custom-apply.js). The full multi-step flow is in
 * lib/core/applications.js.
 */
export async function prepareQuickApplication(values) {
  const firstName = requireText(values.firstName, 'First name');
  const lastName = requireText(values.lastName, 'Last name');
  const email = requireText(values.email, 'Email');
  if (!/^\S+@\S+\.\S+$/.test(email)) throw new Error('Enter a valid email address');
  if (!Number(values.unitId)) throw new Error('Choose the unit you are applying for');
  if (!values.consent) throw new Error('Agree to the screening terms to submit');
  optionalCents(values.statedIncome);
  const { applicationId } = await startApplication({ ...values, firstName, lastName, email });
  await saveApplicationStep(applicationId, 1, { ...values, firstName, lastName, email, notes: optionalText(values.notes) });
  await saveApplicationStep(applicationId, 3, { employer: values.employer, monthlyIncome: values.statedIncome });
  await signApplication(applicationId, { consent: true, signature: `${firstName} ${lastName}`, shareProfile: Boolean(values.shareProfile) });
  return applicationId;
}

/**
 * Demo-mode quick submit. Identity must already have been checked by Plaid; income is optional. Live, the
 * Server Action in lib/actions/custom-apply.js replaces this and ignores the browser's results.
 */
export async function submitApplication(values) {
  const identity = values.identity;
  if (!identity || !ID_STATUSES_THAT_MAY_SUBMIT.includes(identity.status)) {
    throw new Error('Verify your identity with Plaid before submitting');
  }
  const applicationId = await prepareQuickApplication(values);
  await saveDemoVerification(applicationId, 'identity', identity);
  if (values.income?.status === 'verified') await saveDemoVerification(applicationId, 'income', values.income);
  return submitApplicationDraft(applicationId);
}

export async function withdrawApplication(applicationId) {
  const user = await sessionUser();
  return transaction(async ({ run }) => {
    const changed = await run(
      "UPDATE applications SET status = 'withdrawn' WHERE id = ? AND submitted_by = ? AND status IN ('new', 'screening')",
      [applicationId, user.id]
    );
    if (!changed) throw new Error('This application can no longer be withdrawn');
    return { message: 'Application withdrawn' };
  });
}
