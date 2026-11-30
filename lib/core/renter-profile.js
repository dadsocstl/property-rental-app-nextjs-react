// Renter profiles: generated from the renter's own applications, tenancies, payments and reviews, plus a few
// settings the renter controls (headline, about, who can see it, which sections show).
//
// Live, the profile is built by private.renter_profile() in Postgres, which checks private.can_view_renter():
// the renter themself, landlords/admins of a property the renter applied to with "share my profile" on, or of a
// property the renter rents or rented. No browsing, no SSN/DOB/bank numbers/ID documents, no protected-class data.
// Demo mode computes the same shape here.
import { requireAdmin } from '@/lib/core/admin';
import { parseJson } from '@/lib/core/applications';
import { currentUser, query, queryOne } from '@/lib/db';
import { checkText } from '@/lib/review-screen';

const isBrowser = () => typeof window !== 'undefined';

export const PROFILE_VISIBILITY = [
  { value: 'applications', label: 'Landlords I apply to (when I choose to share) and my landlords' },
  { value: 'landlords_only', label: 'Only my current and past landlords' },
];

async function sessionUser() {
  const user = await currentUser();
  if (!user) throw new Error('Sign in to see your profile');
  return user;
}

const bool = (value) => value === true || value === 1 || value === '1' || value === 't';
const round1 = (value) => (value === null || value === undefined || Number.isNaN(value) ? null : Math.round(value * 10) / 10);
const avg = (rows, key) => {
  const values = rows.map((r) => Number(r[key])).filter((n) => n > 0);
  return values.length ? round1(values.reduce((a, b) => a + b, 0) / values.length) : null;
};
const monthsBetween = (from, to) => {
  const a = new Date(from);
  const b = new Date(to);
  return Math.max(0, (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth()) - (b.getDate() < a.getDate() ? 1 : 0));
};

/** The renter's own settings row (defaults when they never saved one). */
export async function getMyProfileSettings() {
  const user = await sessionUser();
  const row = await queryOne('SELECT * FROM renter_profiles WHERE user_id = ?', [user.id]);
  return {
    headline: row?.headline ?? '',
    about: row?.about ?? '',
    visibility: row?.visibility ?? 'applications',
    show_rental_history: row ? bool(row.show_rental_history) : true,
    show_income_ratio: row ? bool(row.show_income_ratio) : true,
    show_references: row ? bool(row.show_references) : true,
  };
}

export async function saveMyProfileSettings(values = {}) {
  const user = await sessionUser();
  const headline = String(values.headline ?? '').trim().slice(0, 120) || null;
  const about = String(values.about ?? '').trim().slice(0, 1000) || null;
  checkText(headline, 'Headline');
  checkText(about, 'About');
  const visibility = values.visibility === 'landlords_only' ? 'landlords_only' : 'applications';
  const flags = ['show_rental_history', 'show_income_ratio', 'show_references'].map((key) => values[key] !== false);
  const now = new Date().toISOString();
  await query(
    `INSERT INTO renter_profiles (user_id, headline, about, visibility, show_rental_history, show_income_ratio, show_references, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (user_id) DO UPDATE SET headline = excluded.headline, about = excluded.about, visibility = excluded.visibility,
       show_rental_history = excluded.show_rental_history, show_income_ratio = excluded.show_income_ratio,
       show_references = excluded.show_references, updated_at = excluded.updated_at`,
    [user.id, headline, about, visibility, ...flags, now, now]
  );
  return getMyProfileSettings();
}

/** Demo-mode twin of private.renter_profile(): same fields, same masking. */
async function demoProfile(renterId, applicationId, viewerId) {
  const settings = (await queryOne('SELECT * FROM renter_profiles WHERE user_id = ?', [renterId])) ?? {};
  const self = renterId === viewerId;
  const showHistory = settings.show_rental_history === undefined ? true : bool(settings.show_rental_history);
  const showRatio = settings.show_income_ratio === undefined ? true : bool(settings.show_income_ratio);
  const showRefs = settings.show_references === undefined ? true : bool(settings.show_references);
  if (!self && (settings.visibility ?? 'applications') === 'landlords_only') {
    const tenant = await queryOne('SELECT 1 AS ok FROM tenants WHERE user_id = ?', [renterId]);
    if (!tenant) throw new Error('This renter only shares their profile with their own landlords');
  }
  const app = await queryOne(
    `SELECT a.*, u.market_rent_cents FROM applications a LEFT JOIN units u ON u.id = a.unit_id
     WHERE a.submitted_by = ? AND a.status NOT IN ('draft', 'withdrawn') AND (? IS NULL OR a.id = ?)
       AND (? = 1 OR a.share_profile = 1)
     ORDER BY COALESCE(a.submitted_at, a.created_at) DESC LIMIT 1`,
    [renterId, applicationId, applicationId, self ? 1 : 0]
  );
  const details = parseJson(app?.details, {}) ?? {};
  const income = app ? (app.income_status === 'verified' ? app.income_verified_cents : null) ?? app.monthly_income_cents : null;
  const rent = app?.market_rent_cents;
  const yearAgo = new Date(Date.now() - 365 * 86_400_000).toISOString();
  const idv = await queryOne(
    `SELECT SUM(CASE WHEN idv_status = 'verified' THEN 1 ELSE 0 END) AS verified, SUM(CASE WHEN idv_status = 'review' THEN 1 ELSE 0 END) AS review
     FROM applications WHERE submitted_by = ? AND idv_checked_at > ?`,
    [renterId, yearAgo]
  );
  const bank = await queryOne(
    "SELECT 1 AS ok FROM bank_accounts WHERE profile_id = ? AND verification_status = 'verified' AND removed_at IS NULL",
    [renterId]
  );
  const profile = await queryOne('SELECT username, created_at FROM profiles WHERE id = ?', [renterId]);
  const leases = await query(
    "SELECT l.start_date, l.end_date FROM leases l JOIN tenants t ON t.id = l.tenant_id WHERE t.user_id = ? AND l.status IN ('active', 'ended')",
    [renterId]
  );
  const today = new Date().toISOString().slice(0, 10);
  const charges = await query(
    `SELECT c.id, c.due_date, c.amount_cents,
       (SELECT COALESCE(SUM(p.amount_cents), 0) FROM payments p WHERE p.charge_id = c.id AND p.paid_on <= date(c.due_date, '+5 days')) AS on_time_paid
     FROM rent_charges c JOIN leases l ON l.id = c.lease_id JOIN tenants t ON t.id = l.tenant_id
     WHERE t.user_id = ? AND COALESCE(c.waived, 0) = 0 AND c.due_date <= ?`,
    [renterId, today]
  );
  const reviews = await query("SELECT * FROM reviews WHERE subject_id = ? AND subject_kind = 'tenant' AND status = 'published'", [renterId]);
  const tenantName = await queryOne('SELECT first_name, last_name FROM tenants WHERE user_id = ? ORDER BY created_at DESC LIMIT 1', [renterId]);
  const nameSource = app ?? tenantName;
  return {
    renter_id: renterId,
    application_id: app?.id ?? null,
    viewer_is_self: self,
    display_name: nameSource
      ? `${nameSource.first_name} ${String(nameSource.last_name ?? '').slice(0, 1)}.`
      : String(profile?.username ?? 'Renter').split(' ')[0],
    headline: settings.headline ?? null,
    about: settings.about ?? null,
    member_since: profile?.created_at ?? null,
    identity_verified: Number(idv?.verified ?? 0) > 0,
    identity_in_review: Number(idv?.review ?? 0) > 0,
    bank_verified: Boolean(bank),
    income_to_rent: showRatio && rent > 0 && income > 0 ? round1(income / rent) : null,
    income_verified: showRatio && app?.income_status === 'verified',
    rental_history: showHistory
      ? (Array.isArray(details.rentalHistory) ? details.rentalHistory : []).map((h) => ({
          city: String(h?.city ?? '').slice(0, 80),
          state: String(h?.state ?? '').slice(0, 40),
          from: String(h?.from ?? '').slice(0, 7),
          to: String(h?.to ?? '').slice(0, 7) || 'present',
        }))
      : null,
    platform_tenancy: {
      leases: leases.length,
      months: leases.reduce((sum, l) => sum + monthsBetween(l.start_date, l.end_date < today ? l.end_date : today), 0),
    },
    payments: { charges: charges.length, on_time: charges.filter((c) => c.on_time_paid >= c.amount_cents).length },
    references: showRefs
      ? (Array.isArray(details.references) ? details.references : []).map((r) => ({ relationship: String(r?.relationship ?? '').slice(0, 40) }))
      : null,
    reviews: {
      count: reviews.length,
      disputed: reviews.filter((r) => r.dispute_status === 'open').length,
      payment_timeliness: avg(reviews, 'payment_timeliness'),
      property_care: avg(reviews, 'property_care'),
      communication: avg(reviews, 'communication'),
      lease_compliance: avg(reviews, 'lease_compliance'),
    },
  };
}

async function buildProfile(renterId, applicationId, viewer) {
  if (!isBrowser()) {
    const row = await queryOne('SELECT private.renter_profile(?::uuid, ?::bigint) AS profile', [renterId, applicationId ?? null]);
    return row?.profile ?? null;
  }
  return demoProfile(renterId, applicationId ?? null, viewer.id);
}

/** Exactly what a landlord sees (the renter's own settings applied), for the "preview as landlord" panel. */
export async function getMyLandlordView() {
  const user = await sessionUser();
  const profile = await buildProfile(user.id, null, user);
  return profile ? { ...profile, viewer_is_self: false } : null;
}

/** A landlord/admin opening the profile attached to one application (requires the applicant to share it). */
export async function getApplicantProfile(applicationId) {
  const adminId = await requireAdmin();
  const app = await queryOne('SELECT id, submitted_by, share_profile, status FROM applications WHERE id = ?', [Number(applicationId)]);
  if (!app) throw new Error('Application not found');
  if (!app.submitted_by) return { shared: false, reason: 'Entered by staff: no renter account is linked.' };
  if (!bool(app.share_profile)) return { shared: false, reason: 'The applicant chose not to share their renter profile.' };
  return { shared: true, profile: await buildProfile(app.submitted_by, app.id, { id: adminId }) };
}

/** A landlord/admin opening a current or past tenant's profile (live: the database checks the relationship). */
export async function getTenantProfile(renterId) {
  const adminId = await requireAdmin();
  return buildProfile(String(renterId), null, { id: adminId });
}
