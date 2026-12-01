// Demo-mode (browser SQLite) schema and clearly labelled sample data for rental applications, renter profiles
// and two-way reviews. Mirrors supabase/migrations/*_applications_profiles_reviews.sql (without RLS: demo mode
// has one local user, and lib/core/applications.js / reviews.js apply the rules in code).

const APPLICATION_COLUMNS = [
  ['current_step', 'INTEGER NOT NULL DEFAULT 1'],
  ['details', "TEXT NOT NULL DEFAULT '{}'"],
  ['share_profile', 'INTEGER NOT NULL DEFAULT 0'],
  ['consent_screening_at', 'TEXT'],
  ['esign_name', 'TEXT'],
  ['esign_at', 'TEXT'],
  ['esign_ip_hash', 'TEXT'],
  ['submitted_at', 'TEXT'],
  ['updated_at', 'TEXT'],
  ['bank_status', "TEXT NOT NULL DEFAULT 'not_started'"],
  ['bank_institution', 'TEXT'],
  ['bank_account_subtype', 'TEXT'],
  ['bank_mask', 'TEXT'],
  ['bank_name_match', 'TEXT'],
  ['bank_checked_at', 'TEXT'],
  ['decision_reason', 'TEXT'],
  ['adverse_action_required', 'INTEGER NOT NULL DEFAULT 0'],
  ['adverse_action_sent_at', 'TEXT'],
  ['is_sample', 'INTEGER NOT NULL DEFAULT 0'],
];

const SCHEMA = `
CREATE TABLE IF NOT EXISTS application_documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  application_id INTEGER NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  document_id TEXT,
  kind TEXT NOT NULL,
  file_name TEXT NOT NULL,
  added_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS bank_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  application_id INTEGER REFERENCES applications(id) ON DELETE SET NULL,
  institution_name TEXT,
  account_name TEXT,
  account_subtype TEXT,
  mask TEXT,
  verification_status TEXT NOT NULL,
  verification_method TEXT,
  name_match TEXT,
  verified_at TEXT,
  removed_at TEXT,
  is_sample INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS renter_profiles (
  user_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  headline TEXT,
  about TEXT,
  visibility TEXT NOT NULL DEFAULT 'applications',
  show_rental_history INTEGER NOT NULL DEFAULT 1,
  show_income_ratio INTEGER NOT NULL DEFAULT 1,
  show_references INTEGER NOT NULL DEFAULT 1,
  is_sample INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS platform_moderators (
  user_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lease_id INTEGER NOT NULL REFERENCES leases(id) ON DELETE CASCADE,
  subject_kind TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  reviewer_id TEXT NOT NULL,
  reviewer_label TEXT,
  subject_label TEXT,
  lease_period TEXT,
  payment_timeliness INTEGER,
  property_care INTEGER,
  lease_compliance INTEGER,
  responsiveness INTEGER,
  maintenance INTEGER,
  fairness INTEGER,
  communication INTEGER NOT NULL,
  body TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  flagged_terms TEXT NOT NULL DEFAULT '[]',
  moderation_note TEXT,
  moderated_by TEXT,
  moderated_at TEXT,
  dispute_status TEXT,
  is_sample INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (reviewer_id, lease_id, subject_kind)
);
CREATE INDEX IF NOT EXISTS reviews_subject_idx ON reviews(subject_id, subject_kind, status);
CREATE TABLE IF NOT EXISTS review_responses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  review_id INTEGER NOT NULL UNIQUE REFERENCES reviews(id) ON DELETE CASCADE,
  author_id TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  flagged_terms TEXT NOT NULL DEFAULT '[]',
  moderation_note TEXT,
  moderated_by TEXT,
  moderated_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS review_disputes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  review_id INTEGER NOT NULL REFERENCES reviews(id) ON DELETE CASCADE,
  opened_by TEXT NOT NULL,
  reason TEXT NOT NULL,
  details TEXT,
  status TEXT NOT NULL DEFAULT 'open',
  resolution_note TEXT,
  resolved_by TEXT,
  resolved_at TEXT,
  respond_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`;

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const monthsAgo = (n) => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth() - n, 1);
};
const ym = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
const last = (db) => db.exec('SELECT last_insert_rowid()')[0].values[0][0];
const one = (db, sql, params = []) => db.exec(sql, params)[0]?.values[0] ?? null;

// Sample applicants: all marked is_sample = 1 and "(sample)" in the notes so nobody mistakes them for real people.
const SAMPLE_APPLICANTS = [
  {
    id: 'sample-applicant-avery', first: 'Avery', last: 'Lindqvist', email: 'avery.sample@propertyrental.example', employer: 'Riverbend Health',
    income: 742500, status: 'new', idv: 'verified', bank: 'verified', share: 1, months: 26,
    history: [{ street: '210 Elm St', city: 'Columbia', state: 'MO', from: ym(monthsAgo(38)), to: ym(monthsAgo(1)), rentCents: 145000, landlordName: 'Oak Row Rentals', reasonForLeaving: 'Moving closer to work' }],
    references: [{ name: 'Oak Row Rentals', relationship: 'former_landlord' }, { name: 'J. Ortiz', relationship: 'employer' }],
  },
  {
    id: 'sample-applicant-jordan', first: 'Jordan', last: 'Achebe', email: 'jordan.sample@propertyrental.example', employer: 'Self-employed (design)',
    income: 520000, status: 'screening', idv: 'review', bank: 'pending', share: 1, months: 3,
    history: [{ street: '4 Market Sq', city: 'St. Louis', state: 'MO', from: ym(monthsAgo(20)), to: '', rentCents: 125000, landlordName: 'Private owner', reasonForLeaving: 'Lease ending' }],
    references: [{ name: 'M. Chen', relationship: 'personal' }],
  },
  {
    id: 'sample-applicant-casey', first: 'Casey', last: 'Morgan', email: 'casey.sample@propertyrental.example', employer: 'Gateway Logistics',
    income: 610000, status: 'new', idv: 'verified', bank: 'not_started', share: 0, months: 1,
    history: [],
    references: [{ name: 'Gateway Logistics HR', relationship: 'employer' }],
  },
];

function seedApplicantsAndProfiles(db) {
  const now = new Date().toISOString();
  const units = db.exec(
    "SELECT u.id, u.market_rent_cents FROM units u WHERE u.status IN ('vacant', 'turnover') ORDER BY u.id LIMIT 3"
  )[0]?.values ?? [];
  if (!units.length) return;
  SAMPLE_APPLICANTS.forEach((a, index) => {
    const created = new Date(Date.now() - a.months * 30 * 86_400_000).toISOString();
    db.run('INSERT OR IGNORE INTO profiles (id, email, username, image, created_at, updated_at) VALUES (?, ?, ?, NULL, ?, ?)', [
      a.id, a.email, `${a.first} ${a.last} (sample)`, created, created,
    ]);
    const [unitId] = units[index % units.length];
    const details = {
      personal: { currentCity: a.history[0]?.city ?? 'Kansas City', currentState: 'MO' },
      rentalHistory: a.history,
      employment: { status: a.employer.startsWith('Self') ? 'self_employed' : 'employed', employer: a.employer },
      coApplicants: [],
      occupants: [],
      pets: [],
      vehicles: [],
      references: a.references,
    };
    const submitted = new Date(Date.now() - (index + 1) * 2 * 86_400_000).toISOString();
    db.run(
      `INSERT INTO applications (unit_id, first_name, last_name, email, phone, employer, monthly_income_cents, desired_move_in, status, notes,
         created_at, submitted_by, idv_status, idv_json, idv_checked_at, income_status, income_verified_cents, current_step, details,
         share_profile, consent_screening_at, esign_name, esign_at, submitted_at, updated_at, bank_status, bank_institution,
         bank_account_subtype, bank_mask, bank_name_match, bank_checked_at, is_sample)
       VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, 'Sample applicant (demo data)', ?, ?, ?, ?, ?, ?, ?, 9, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      [
        unitId, a.first, a.last, a.email, a.employer, a.income, ymd(new Date(Date.now() + 30 * 86_400_000)), a.status, submitted, a.id,
        a.idv, JSON.stringify({ method: 'plaid_idv', status: a.idv, steps: { documentary_verification: 'success', selfie_check: 'success', kyc_check: a.idv === 'verified' ? 'success' : 'failed' }, nameMatches: true, label: 'identity' }),
        submitted, a.status === 'new' ? 'verified' : 'not_started', a.status === 'new' ? a.income : null, JSON.stringify(details), a.share,
        submitted, `${a.first} ${a.last}`, submitted, submitted, submitted, a.bank,
        a.bank === 'not_started' ? null : 'First Platypus Bank (sandbox)', a.bank === 'not_started' ? null : 'checking',
        a.bank === 'not_started' ? null : '0000', a.bank === 'not_started' ? null : 'match', a.bank === 'not_started' ? null : submitted,
      ]
    );
    const appId = last(db);
    if (a.bank !== 'not_started') {
      db.run(
        `INSERT INTO bank_accounts (profile_id, application_id, institution_name, account_name, account_subtype, mask, verification_status,
           verification_method, name_match, verified_at, is_sample, created_at, updated_at)
         VALUES (?, ?, 'First Platypus Bank (sandbox)', 'Plaid Checking', 'checking', '0000', ?, ?, 'match', ?, 1, ?, ?)`,
        [a.id, appId, a.bank, a.bank === 'verified' ? 'instant_auth' : 'pending_automatic_verification', a.bank === 'verified' ? submitted : null, now, now]
      );
    }
    db.run('INSERT INTO application_documents (application_id, kind, file_name, added_by, created_at) VALUES (?, ?, ?, ?, ?)', [
      appId, 'pay_stub', 'sample-pay-stub.pdf', a.id, submitted,
    ]);
    db.run(
      `INSERT OR IGNORE INTO renter_profiles (user_id, headline, about, visibility, is_sample, created_at, updated_at)
       VALUES (?, ?, ?, 'applications', 1, ?, ?)`,
      [a.id, 'Sample renter profile', 'Demo data: this applicant is fictional and shown only so the pages have something to render.', now, now]
    );
  });
}

function seedReviews(db) {
  const now = new Date().toISOString();
  // Riley's demo tenancy: link the tenant record to the demo account so reviews have a real lease behind them.
  db.run("UPDATE tenants SET user_id = 'seed-renter' WHERE lower(email) = 'riley@propertyrental.example' AND user_id IS NULL");
  const riley = one(
    db,
    `SELECT l.id, l.start_date, p.owner, p.name, p.city, p.state FROM leases l JOIN tenants t ON t.id = l.tenant_id
     JOIN units u ON u.id = l.unit_id JOIN properties p ON p.id = u.property_id WHERE t.user_id = 'seed-renter' ORDER BY l.id LIMIT 1`
  );
  // A past tenancy for a sample applicant, so landlords can see how tenant reviews and disputes look.
  const unit = one(db, "SELECT u.id, p.owner, p.name, p.city, p.state FROM units u JOIN properties p ON p.id = u.property_id ORDER BY u.id LIMIT 1");
  if (unit) {
    const [unitId, owner, , city, state] = unit;
    db.run(
      `INSERT INTO tenants (first_name, last_name, email, employer, monthly_income_cents, notes, created_at, user_id)
       VALUES ('Avery', 'Lindqvist', 'avery.sample@propertyrental.example', 'Riverbend Health', 742500, 'Sample tenant (demo data)', ?, 'sample-applicant-avery')`,
      [now]
    );
    const tenantId = last(db);
    db.run(
      `INSERT INTO leases (unit_id, tenant_id, start_date, end_date, rent_cents, deposit_cents, due_day, late_fee_cents, status, notes, created_at)
       VALUES (?, ?, ?, ?, 145000, 145000, 1, 5000, 'ended', 'Sample lease (demo data)', ?)`,
      [unitId, tenantId, ymd(monthsAgo(38)), ymd(monthsAgo(14)), now]
    );
    const leaseId = last(db);
    const period = `${ym(monthsAgo(38))} – ${ym(monthsAgo(14))}`;
    db.run(
      `INSERT INTO reviews (lease_id, subject_kind, subject_id, reviewer_id, reviewer_label, subject_label, lease_period, payment_timeliness,
         property_care, lease_compliance, communication, body, status, is_sample, created_at, updated_at)
       VALUES (?, 'tenant', 'sample-applicant-avery', ?, ?, 'Avery L.', ?, 5, 4, 5, 5, ?, 'published', 1, ?, ?)`,
      [leaseId, owner, `Verified landlord · ${[city, state].filter(Boolean).join(', ')}`, period,
        'Sample review (demo data): rent arrived on time every month and the unit was returned in good shape.', now, now]
    );
    const reviewId = last(db);
    db.run(
      "INSERT INTO review_responses (review_id, author_id, body, status, created_at, updated_at) VALUES (?, 'sample-applicant-avery', ?, 'published', ?, ?)",
      [reviewId, 'Sample response (demo data): thank you, it was a great place to live.', now, now]
    );
  }
  if (riley) {
    const [leaseId, start, owner, name, city, state] = riley;
    const period = `${String(start).slice(0, 7)} – present`;
    db.run(
      `INSERT INTO reviews (lease_id, subject_kind, subject_id, reviewer_id, reviewer_label, subject_label, lease_period, responsiveness,
         maintenance, fairness, communication, body, status, is_sample, created_at, updated_at)
       VALUES (?, 'landlord', ?, 'seed-renter', ?, ?, ?, 4, 4, 5, 4, ?, 'published', 1, ?, ?)`,
      [leaseId, owner, `Verified tenant · ${[city, state].filter(Boolean).join(', ')}`, name, period,
        'Sample review (demo data): repairs were scheduled within a couple of days and the lease terms were explained clearly.', now, now]
    );
    db.run(
      `INSERT INTO reviews (lease_id, subject_kind, subject_id, reviewer_id, reviewer_label, subject_label, lease_period, payment_timeliness,
         property_care, lease_compliance, communication, body, status, dispute_status, is_sample, created_at, updated_at)
       VALUES (?, 'tenant', 'seed-renter', ?, ?, 'Riley R.', ?, 3, 4, 4, 4, ?, 'published', 'open', 1, ?, ?)`,
      [leaseId, owner === 'seed-renter' ? 'seed-host-1' : owner, `Verified landlord · ${[city, state].filter(Boolean).join(', ')}`, period,
        'Sample review (demo data): one payment arrived late but communication was good throughout.', now, now]
    );
    const disputed = last(db);
    const due = new Date(Date.now() + 30 * 86_400_000);
    db.run(
      `INSERT INTO review_disputes (review_id, opened_by, reason, details, status, respond_by, created_at, updated_at)
       VALUES (?, 'seed-renter', 'inaccurate', 'Sample dispute (demo data): the late payment was a bank processing delay.', 'open', ?, ?, ?)`,
      [disputed, ymd(due), now, now]
    );
  }
  db.run(
    `INSERT OR IGNORE INTO renter_profiles (user_id, headline, about, visibility, is_sample, created_at, updated_at)
     VALUES ('seed-renter', 'Quiet professional, pays by autopay', 'Demo profile: edit me under My profile.', 'applications', 1, ?, ?)`,
    [now, now]
  );
  db.run("INSERT OR IGNORE INTO platform_moderators (user_id, created_at) VALUES ('seed-host-1', ?)", [now]);
}

/** Schema step for SCHEMA_VERSION 12 in lib/sqlite.js. */
export function migrateApplicationsReviews(db) {
  const existing = db.exec('PRAGMA table_info(applications)')[0]?.values.map((col) => col[1]) ?? [];
  APPLICATION_COLUMNS.forEach(([name, type]) => {
    if (!existing.includes(name)) db.exec(`ALTER TABLE applications ADD COLUMN ${name} ${type}`);
  });
  db.exec(SCHEMA);
  if (db.exec("SELECT 1 FROM profiles WHERE id = 'seed-host-1'")[0]) {
    seedApplicantsAndProfiles(db);
    seedReviews(db);
  }
}
