// Multi-step rental applications: drafts the applicant fills in step by step, consent + e-signature,
// submission, supporting documents, and the landlord's decision with a reason category.
//
// Runs on both engines (lib/db.js). Live, every query runs as the signed-in user and the database enforces
// the rules (RLS + private.protect_application_fields): drafts are visible only to the applicant, only the
// server writes verification results, and submission requires a checked identity plus consent and signature.
// Demo mode (browser SQLite, no RLS) applies the same rules here.
import { oneOf, optionalCents, optionalText, requireAdmin, requireText } from '@/lib/core/admin';
import { currentUser, query, queryOne, transaction } from '@/lib/db';

const isBrowser = () => typeof window !== 'undefined';

export const APPLICATION_STEPS = [
  { step: 1, key: 'personal', label: 'About you' },
  { step: 2, key: 'rentalHistory', label: 'Rental history' },
  { step: 3, key: 'employment', label: 'Work & income' },
  { step: 4, key: 'household', label: 'Co-applicants & occupants' },
  { step: 5, key: 'petsVehicles', label: 'Pets & vehicles' },
  { step: 6, key: 'references', label: 'References' },
  { step: 7, key: 'documents', label: 'Documents' },
  { step: 8, key: 'verify', label: 'Identity & bank' },
  { step: 9, key: 'sign', label: 'Sign & submit' },
];

/** Stored status code -> what people see. */
export const STATUS_LABELS = {
  draft: 'Draft',
  new: 'Submitted',
  screening: 'Under review',
  approved: 'Approved',
  declined: 'Denied',
  withdrawn: 'Withdrawn',
};

export const DECISION_REASONS = [
  { value: 'income', label: 'Income does not meet the rent requirement', screening: true },
  { value: 'rental_history', label: 'Rental history', screening: true },
  { value: 'identity', label: 'Identity could not be verified', screening: true },
  { value: 'screening_report', label: 'Information in a screening or consumer report', screening: true },
  { value: 'incomplete', label: 'Application incomplete', screening: false },
  { value: 'unit_unavailable', label: 'Unit no longer available / another applicant chosen first', screening: false },
  { value: 'other', label: 'Other (explain in the note)', screening: false },
];
const SCREENING_REASONS = DECISION_REASONS.filter((r) => r.screening).map((r) => r.value);

export const DOCUMENT_KINDS = ['pay_stub', 'offer_letter', 'bank_statement', 'tax_return', 'reference_letter', 'pet_record', 'other'];
export const REFERENCE_RELATIONSHIPS = ['former_landlord', 'employer', 'coworker', 'personal', 'other'];
export const EMPLOYMENT_STATUSES = ['employed', 'self_employed', 'student', 'retired', 'not_employed', 'other'];
const OPEN_STATUSES = ['draft', 'new', 'screening'];

export function parseJson(value, fallback = null) {
  if (value === null || value === undefined || value === '') return fallback;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

async function sessionUser() {
  const user = await currentUser();
  if (!user) throw new Error('Sign in to apply');
  return user;
}

/* ---------- Input cleaning (the database also caps sizes) ---------- */

const str = (value, max) => {
  const text = String(value ?? '').trim().slice(0, max);
  return text || null;
};
const month = (value) => {
  const text = String(value ?? '').trim();
  return /^\d{4}-\d{2}$/.test(text) ? text : null;
};
const list = (value, max, clean) =>
  (Array.isArray(value) ? value : [])
    .slice(0, max)
    .map(clean)
    .filter((item) => item && Object.values(item).some((v) => v !== null && v !== ''));
const cents = (value) => {
  try {
    return optionalCents(value);
  } catch {
    throw new Error('Amounts must be positive numbers');
  }
};

/** Cleans one step's answers into the shape stored in applications.details. */
export function cleanStep(step, values = {}) {
  switch (Number(step)) {
    case 1:
      return {
        personal: {
          currentStreet: str(values.currentStreet, 200),
          currentCity: str(values.currentCity, 80),
          currentState: str(values.currentState, 40),
          currentZip: str(values.currentZip, 12),
        },
      };
    case 2:
      return {
        rentalHistory: list(values.rentalHistory, 5, (h) => ({
          street: str(h?.street, 200),
          city: str(h?.city, 80),
          state: str(h?.state, 40),
          from: month(h?.from),
          to: month(h?.to),
          rentCents: cents(h?.rent),
          landlordName: str(h?.landlordName, 120),
          landlordPhone: str(h?.landlordPhone, 40),
          reasonForLeaving: str(h?.reasonForLeaving, 300),
        })),
      };
    case 3:
      return {
        employment: {
          status: EMPLOYMENT_STATUSES.includes(values.employmentStatus) ? values.employmentStatus : null,
          employer: str(values.employer, 200),
          title: str(values.title, 120),
          startedOn: month(values.startedOn),
          otherIncomeCents: cents(values.otherIncome),
          otherIncomeSource: str(values.otherIncomeSource, 120),
        },
      };
    case 4:
      return {
        coApplicants: list(values.coApplicants, 3, (c) => ({
          firstName: str(c?.firstName, 100),
          lastName: str(c?.lastName, 100),
          email: str(c?.email, 320),
        })),
        // Names only: no ages or relationships (familial status is protected under the Fair Housing Act).
        occupants: list(values.occupants, 8, (o) => ({ name: str(o?.name, 120) })),
      };
    case 5:
      return {
        pets: list(values.pets, 4, (p) => ({ type: str(p?.type, 60), breed: str(p?.breed, 80), weightLbs: Number(p?.weightLbs) || null })),
        vehicles: list(values.vehicles, 4, (v) => ({ make: str(v?.make, 60), model: str(v?.model, 60), plate: str(v?.plate, 20) })),
      };
    case 6:
      return {
        references: list(values.references, 4, (r) => ({
          name: str(r?.name, 120),
          relationship: REFERENCE_RELATIONSHIPS.includes(r?.relationship) ? r.relationship : 'other',
          phone: str(r?.phone, 40),
          email: str(r?.email, 320),
        })),
      };
    default:
      return {};
  }
}

/* ---------- Applicant ---------- */

const MINE_SELECT = `
  SELECT a.id, a.status, a.current_step, a.created_at, a.updated_at, a.submitted_at, a.unit_id, a.share_profile,
         a.idv_status, a.income_status, a.income_verified_cents, a.bank_status, a.bank_institution, a.bank_mask,
         a.decision_note, a.decision_reason, a.decided_at, a.is_sample,
         un.name AS unit_name, un.market_rent_cents, p.id AS property_id, p.name AS property_name, p.city AS property_city
  FROM applications a
  LEFT JOIN units un ON un.id = a.unit_id
  LEFT JOIN properties p ON p.id = un.property_id`;

/** Every application the signed-in renter has, drafts included, newest first. */
export async function getMyApplicationsAll() {
  const user = await sessionUser();
  return query(`${MINE_SELECT} WHERE a.submitted_by = ? ORDER BY a.updated_at DESC, a.id DESC`, [user.id]);
}

/** One of my applications with everything I entered (decrypted on the server for me only). */
export async function getMyApplication(applicationId) {
  const user = await sessionUser();
  const row = await queryOne(
    `SELECT a.*, un.name AS unit_name, un.market_rent_cents, p.id AS property_id, p.name AS property_name
     FROM applications a LEFT JOIN units un ON un.id = a.unit_id LEFT JOIN properties p ON p.id = un.property_id
     WHERE a.id = ? AND a.submitted_by = ?`,
    [applicationId, user.id]
  );
  if (!row) throw new Error('Application not found');
  const documents = await query(
    'SELECT id, kind, file_name, document_id, created_at FROM application_documents WHERE application_id = ? ORDER BY created_at',
    [applicationId]
  );
  return { ...row, details: parseJson(row.details, {}), idv: parseJson(row.idv_json), income: parseJson(row.income_json), documents };
}

/** Starts (or resumes) a draft for a unit. Returns the draft id. */
export async function startApplication(values) {
  const user = await sessionUser();
  const unitId = Number(values.unitId);
  if (!unitId) throw new Error('Choose the unit you are applying for');
  const firstName = requireText(values.firstName, 'First name').slice(0, 100);
  const lastName = requireText(values.lastName, 'Last name').slice(0, 100);
  const email = requireText(values.email ?? user.email, 'Email').slice(0, 320);
  if (!/^\S+@\S+\.\S+$/.test(email)) throw new Error('Enter a valid email address');

  return transaction(async ({ get }) => {
    const existing = await get(
      "SELECT id, status FROM applications WHERE submitted_by = ? AND unit_id = ? AND status IN ('draft', 'new', 'screening')",
      [user.id, unitId]
    );
    if (existing?.status === 'draft') return { applicationId: existing.id, resumed: true };
    if (existing) throw new Error('You already have an open application for this unit');
    const unit = await get("SELECT id FROM units WHERE id = ? AND status IN ('vacant', 'turnover')", [unitId]);
    if (!unit) throw new Error('That unit is not open for applications');
    const now = new Date().toISOString();
    const { id } = await get(
      `INSERT INTO applications (unit_id, first_name, last_name, email, phone, desired_move_in, status, submitted_by,
         current_step, details, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'draft', ?, 1, ?, ?, ?) RETURNING id`,
      [unitId, firstName, lastName, email, optionalText(values.phone), optionalText(values.desiredMoveIn), user.id, '{}', now, now]
    );
    return { applicationId: id, resumed: false };
  });
}

/** Saves one step of a draft. Step 1 and 3 also update the top-level columns landlords filter on. */
export async function saveApplicationStep(applicationId, step, values = {}) {
  const user = await sessionUser();
  const stepNumber = Number(step);
  if (!(stepNumber >= 1 && stepNumber <= 9)) throw new Error('Unknown step');
  return transaction(async ({ get, run }) => {
    const app = await get("SELECT id, current_step, details FROM applications WHERE id = ? AND submitted_by = ? AND status = 'draft'", [
      applicationId,
      user.id,
    ]);
    if (!app) throw new Error('This application can no longer be edited');
    const details = { ...parseJson(app.details, {}), ...cleanStep(stepNumber, values) };
    const nextStep = Math.min(9, Math.max(Number(app.current_step) || 1, stepNumber + 1));
    const sets = ['details = ?', 'current_step = ?', 'updated_at = ?'];
    const params = [JSON.stringify(details), nextStep, new Date().toISOString()];
    if (stepNumber === 1) {
      sets.push('first_name = ?', 'last_name = ?', 'email = ?', 'phone = ?', 'desired_move_in = ?', 'notes = ?');
      const email = requireText(values.email, 'Email').slice(0, 320);
      if (!/^\S+@\S+\.\S+$/.test(email)) throw new Error('Enter a valid email address');
      params.push(
        requireText(values.firstName, 'First name').slice(0, 100),
        requireText(values.lastName, 'Last name').slice(0, 100),
        email,
        str(values.phone, 40),
        /^\d{4}-\d{2}-\d{2}$/.test(String(values.desiredMoveIn ?? '')) ? values.desiredMoveIn : null,
        str(values.notes, 2000)
      );
    }
    if (stepNumber === 3) {
      sets.push('employer = ?', 'monthly_income_cents = ?');
      params.push(str(values.employer, 200), cents(values.monthlyIncome));
    }
    await run(`UPDATE applications SET ${sets.join(', ')} WHERE id = ? AND submitted_by = ? AND status = 'draft'`, [
      ...params,
      applicationId,
      user.id,
    ]);
    return { message: 'Saved', currentStep: nextStep };
  });
}

function signatureMatches(signature, firstName, lastName) {
  const norm = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z]/g, '');
  const typed = norm(signature);
  return typed.includes(norm(firstName)) && typed.includes(norm(lastName));
}

/** Screening consent + typed e-signature (+ optional profile sharing). `evidence.ipHash` comes from the server. */
export async function signApplication(applicationId, values = {}, evidence = {}) {
  const user = await sessionUser();
  if (!values.consent) throw new Error('Agree to the screening authorization to continue');
  const signature = requireText(values.signature, 'Your signature').slice(0, 200);
  return transaction(async ({ get, run }) => {
    const app = await get("SELECT first_name, last_name FROM applications WHERE id = ? AND submitted_by = ? AND status = 'draft'", [
      applicationId,
      user.id,
    ]);
    if (!app) throw new Error('This application can no longer be edited');
    if (!signatureMatches(signature, app.first_name, app.last_name)) {
      throw new Error(`Type your full name (${app.first_name} ${app.last_name}) to sign`);
    }
    const now = new Date().toISOString();
    await run(
      `UPDATE applications SET consent_screening_at = ?, esign_name = ?, esign_at = ?, esign_ip_hash = ?, share_profile = ?, updated_at = ?
       WHERE id = ? AND submitted_by = ? AND status = 'draft'`,
      [now, signature, now, evidence.ipHash ?? null, values.shareProfile ? 1 : 0, now, applicationId, user.id]
    );
    return { message: 'Signed' };
  });
}

/** Submits a signed draft. Identity must already be checked (by the server, live). */
export async function submitApplicationDraft(applicationId) {
  const user = await sessionUser();
  return transaction(async ({ get, run }) => {
    const app = await get(
      "SELECT id, unit_id, email, idv_status, consent_screening_at, esign_at FROM applications WHERE id = ? AND submitted_by = ? AND status = 'draft'",
      [applicationId, user.id]
    );
    if (!app) throw new Error('This application was already submitted or withdrawn');
    if (!['verified', 'review'].includes(app.idv_status)) throw new Error('Verify your identity before submitting');
    if (!app.consent_screening_at || !app.esign_at) throw new Error('Agree to screening and sign the application before submitting');
    const now = new Date().toISOString();
    await run("UPDATE applications SET status = 'new', submitted_at = ?, updated_at = ? WHERE id = ? AND submitted_by = ? AND status = 'draft'", [
      now,
      now,
      applicationId,
      user.id,
    ]);
    if (isBrowser()) {
      // Demo mode: the live database moves the matching CRM lead to "applied" with a trigger.
      const lead = await get('SELECT id FROM crm_leads WHERE lower(email) = lower(?) AND application_id IS NULL', [app.email]);
      if (lead) {
        await run("UPDATE crm_leads SET application_id = ?, stage = 'applied' WHERE id = ?", [applicationId, lead.id]);
        await run("INSERT INTO crm_activities (lead_id, kind, body, created_at) VALUES (?, 'stage', 'Submitted an application online', ?)", [
          lead.id,
          now,
        ]);
      }
    }
    return { applicationId, message: 'Application submitted' };
  });
}

export async function discardDraft(applicationId) {
  const user = await sessionUser();
  return transaction(async ({ run }) => {
    await run("DELETE FROM application_documents WHERE application_id = ? AND application_id IN (SELECT id FROM applications WHERE submitted_by = ? AND status = 'draft')", [
      applicationId,
      user.id,
    ]);
    const changed = await run("DELETE FROM applications WHERE id = ? AND submitted_by = ? AND status = 'draft'", [applicationId, user.id]);
    if (!changed) throw new Error('Only drafts can be discarded');
    return { message: 'Draft discarded' };
  });
}

/** Per-application consent to show my renter profile to this landlord. */
export async function setProfileSharing(applicationId, share) {
  const user = await sessionUser();
  return transaction(async ({ run }) => {
    const changed = await run('UPDATE applications SET share_profile = ? WHERE id = ? AND submitted_by = ? AND status <> ?', [
      share ? 1 : 0,
      applicationId,
      user.id,
      'withdrawn',
    ]);
    if (!changed) throw new Error('Application not found');
    return { message: share ? 'Your profile is shared with this landlord' : 'Your profile is no longer shared with this landlord' };
  });
}

export async function addApplicationDocument(applicationId, values = {}) {
  const user = await sessionUser();
  const kind = oneOf(values.kind, DOCUMENT_KINDS, 'document type');
  const fileName = requireText(values.fileName, 'File name').slice(0, 200);
  const documentId = optionalText(values.documentId);
  if (documentId && !/^[0-9a-f-]{36}$/i.test(documentId)) throw new Error('Unknown document');
  return transaction(async ({ get, run }) => {
    const app = await get("SELECT id FROM applications WHERE id = ? AND submitted_by = ? AND status IN ('draft', 'new', 'screening')", [
      applicationId,
      user.id,
    ]);
    if (!app) throw new Error('Documents can only be added to open applications');
    await run('INSERT INTO application_documents (application_id, document_id, kind, file_name, added_by, created_at) VALUES (?, ?, ?, ?, ?, ?)', [
      applicationId,
      documentId,
      kind,
      fileName,
      user.id,
      new Date().toISOString(),
    ]);
    return { message: 'Document added' };
  });
}

export async function removeApplicationDocument(documentRowId) {
  const user = await sessionUser();
  return transaction(async ({ run }) => {
    const changed = await run(
      "DELETE FROM application_documents WHERE id = ? AND added_by = ? AND application_id IN (SELECT id FROM applications WHERE status = 'draft')",
      [documentRowId, user.id]
    );
    if (!changed) throw new Error('Documents can only be removed from drafts');
    return { message: 'Document removed' };
  });
}

/**
 * Demo mode only: stores a verification result the browser got back from the Plaid routes. Live, the server
 * writes these columns itself (lib/server/application-verification.js) and this function refuses to run.
 */
export async function saveDemoVerification(applicationId, kind, result) {
  if (!isBrowser()) throw new Error('Verification results are recorded by the server');
  const user = await sessionUser();
  const now = new Date().toISOString();
  const sets = {
    identity: ['idv_status = ?, idv_json = ?, idv_checked_at = ?', [result.status, JSON.stringify(result), now]],
    income: [
      'income_status = ?, income_verified_cents = ?, income_json = ?, income_checked_at = ?',
      [result.status === 'verified' ? 'verified' : 'not_started', result.monthlyCents ?? null, JSON.stringify(result), now],
    ],
    bank: [
      'bank_status = ?, bank_institution = ?, bank_account_subtype = ?, bank_mask = ?, bank_name_match = ?, bank_checked_at = ?',
      [result.status, result.institution ?? null, result.subtype ?? null, result.mask ?? null, result.nameMatch ?? null, now],
    ],
  }[kind];
  if (!sets) throw new Error('Unknown verification');
  return transaction(async ({ run }) => {
    await run(`UPDATE applications SET ${sets[0]} WHERE id = ? AND submitted_by = ? AND status = 'draft'`, [...sets[1], applicationId, user.id]);
    if (kind === 'bank' && result.status !== 'failed') {
      await run(
        `INSERT INTO bank_accounts (profile_id, application_id, institution_name, account_name, account_subtype, mask, verification_status,
           verification_method, name_match, verified_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [user.id, applicationId, result.institution ?? null, result.accountName ?? null, result.subtype ?? null, result.mask ?? null,
          result.status, result.method ?? null, result.nameMatch ?? null, result.status === 'verified' ? now : null, now, now]
      );
    }
    return { message: 'Saved' };
  });
}

export async function getMyBankAccounts() {
  const user = await sessionUser();
  return query(
    `SELECT id, application_id, institution_name, account_name, account_subtype, mask, verification_status, verification_method,
            name_match, verified_at, created_at
     FROM bank_accounts WHERE profile_id = ? AND removed_at IS NULL ORDER BY created_at DESC`,
    [user.id]
  );
}

/* ---------- Landlord ---------- */

/** A submitted application in full, for the landlord deciding it (RLS: only units they manage, never drafts). */
export async function getApplicantDetail(applicationId) {
  await requireAdmin();
  const row = await queryOne(
    `SELECT a.*, un.name AS unit_name, un.market_rent_cents, p.id AS property_id, p.name AS property_name
     FROM applications a LEFT JOIN units un ON un.id = a.unit_id LEFT JOIN properties p ON p.id = un.property_id
     WHERE a.id = ? AND a.status <> 'draft'`,
    [applicationId]
  );
  if (!row) throw new Error('Application not found');
  const documents = await query(
    'SELECT id, kind, file_name, document_id, created_at FROM application_documents WHERE application_id = ? ORDER BY created_at',
    [applicationId]
  );
  const { esign_ip_hash: _ip, ...rest } = row;
  return { ...rest, details: parseJson(row.details, {}), idv: parseJson(row.idv_json), income: parseJson(row.income_json), documents };
}

/** Records the decision with a reason category. Denials based on screening need an adverse action notice. */
export async function decideApplicationWithReason(applicationId, status, reason, note) {
  await requireAdmin();
  oneOf(status, ['screening', 'approved', 'declined'], 'decision');
  const decisionReason = status === 'declined' ? oneOf(reason, DECISION_REASONS.map((r) => r.value), 'reason') : null;
  const text = optionalText(note)?.slice(0, 2000) ?? null;
  if (status === 'declined' && decisionReason === 'other' && !text) throw new Error('Explain the reason in the note');
  const adverse = status === 'declined' && SCREENING_REASONS.includes(decisionReason);
  return transaction(async ({ run }) => {
    const changed = await run(
      `UPDATE applications SET status = ?, decision_reason = ?, decision_note = ?, decided_at = ?, adverse_action_required = ?
       WHERE id = ? AND status NOT IN ('draft', 'withdrawn')`,
      [status, decisionReason, text, new Date().toISOString(), adverse ? 1 : 0, applicationId]
    );
    if (!changed) throw new Error('Application not found');
    return {
      adverseActionRequired: adverse,
      message: status === 'approved' ? 'Application approved' : status === 'declined' ? 'Application denied' : 'Moved to review',
    };
  });
}

export async function markAdverseActionSent(applicationId) {
  await requireAdmin();
  return transaction(async ({ run }) => {
    const changed = await run(
      "UPDATE applications SET adverse_action_sent_at = ? WHERE id = ? AND status = 'declined' AND adverse_action_required = ?",
      [new Date().toISOString(), applicationId, 1]
    );
    if (!changed) throw new Error('No adverse action notice is due for this application');
    return { message: 'Notice marked as sent' };
  });
}
