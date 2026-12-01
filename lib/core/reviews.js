// Two-way reviews after a tenancy: landlords review tenants, tenants review landlords.
//
// Who can read what (live: enforced by RLS on public.reviews; demo: by the filters below):
//   * tenant reviews: landlord/admin users who manage a property the tenant applied to (shared profile) or rented,
//     plus the tenant they are about; never other renters;
//   * landlord reviews: renter users (tenants or anyone with a submitted application), plus the landlord they are
//     about; never other landlords;
//   * the author always sees their own; moderators see everything to moderate it.
// Writing needs a real lease between the two people that ended, or has been active for review_min_lease_days().
// New text is screened (profanity, protected-class terms) and every review waits for moderation.
import { currentUser, query, queryOne, transaction } from '@/lib/db';
import { checkText, screenText } from '@/lib/review-screen';

const isBrowser = () => typeof window !== 'undefined';

export const MIN_LEASE_DAYS = 60;
export const TENANT_RATINGS = [
  { key: 'payment_timeliness', label: 'Paid rent on time' },
  { key: 'property_care', label: 'Took care of the home' },
  { key: 'lease_compliance', label: 'Followed the lease' },
  { key: 'communication', label: 'Communication' },
];
export const LANDLORD_RATINGS = [
  { key: 'responsiveness', label: 'Responsiveness' },
  { key: 'maintenance', label: 'Repairs & maintenance' },
  { key: 'fairness', label: 'Fair & as advertised' },
  { key: 'communication', label: 'Communication' },
];
export const DISPUTE_REASONS = [
  { value: 'inaccurate', label: 'Factually inaccurate' },
  { value: 'not_my_tenancy', label: 'Not about my tenancy' },
  { value: 'identity_mixup', label: 'Wrong person' },
  { value: 'discriminatory', label: 'Discriminatory' },
  { value: 'retaliatory', label: 'Retaliatory' },
  { value: 'other', label: 'Other' },
];
export const REVIEW_STATUS_LABELS = { pending: 'Awaiting moderation', published: 'Published', rejected: 'Rejected', removed: 'Removed' };

const RATING_KEYS = ['payment_timeliness', 'property_care', 'lease_compliance', 'responsiveness', 'maintenance', 'fairness', 'communication'];

async function sessionUser() {
  const user = await currentUser();
  if (!user) throw new Error('Sign in to use reviews');
  return user;
}

const flagList = (value) => {
  if (Array.isArray(value)) return value;
  try {
    return JSON.parse(value ?? '[]');
  } catch {
    return [];
  }
};
const normalize = (row) => (row ? { ...row, flagged_terms: flagList(row.flagged_terms) } : row);

function ratingsFor(kind, values) {
  const keys = (kind === 'tenant' ? TENANT_RATINGS : LANDLORD_RATINGS).map((r) => r.key);
  return Object.fromEntries(
    RATING_KEYS.map((key) => {
      if (!keys.includes(key)) return [key, null];
      const n = Number(values?.[key]);
      if (!Number.isInteger(n) || n < 1 || n > 5) throw new Error('Choose 1 to 5 stars for every rating');
      return [key, n];
    })
  );
}

function cleanBody(value, max = 2000) {
  const text = String(value ?? '').trim();
  if (text.length > max) throw new Error(`Keep it under ${max} characters`);
  checkText(text, 'Review');
  return text || null;
}

/* ---------- Demo-mode helpers (live mode uses private.* functions and RLS) ---------- */

const isDemoLandlord = (user) => user.role === 'admin' || user.role === 'landlord';
const today = () => new Date().toISOString().slice(0, 10);
const monthYear = (date) => new Date(`${String(date).slice(0, 10)}T12:00:00`).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });

async function demoReviewable(user) {
  const cutoff = new Date(Date.now() - MIN_LEASE_DAYS * 86_400_000).toISOString().slice(0, 10);
  const rows = await query(
    `SELECT l.id, l.start_date, l.end_date, l.status, p.owner, p.name AS property_name, p.city, p.state, t.user_id AS tenant_user,
       t.first_name, t.last_name
     FROM leases l JOIN units u ON u.id = l.unit_id JOIN properties p ON p.id = u.property_id JOIN tenants t ON t.id = l.tenant_id
     WHERE t.user_id IS NOT NULL AND (l.status = 'ended' OR (l.status = 'active' AND l.start_date <= ?))`,
    [cutoff]
  );
  const mine = await query('SELECT lease_id, subject_kind FROM reviews WHERE reviewer_id = ?', [user.id]);
  const done = (id, kind) => mine.some((r) => r.lease_id === id && r.subject_kind === kind);
  const period = (r) => `${monthYear(r.start_date)} – ${r.status === 'ended' ? monthYear(r.end_date) : 'present'}`;
  const out = [];
  rows.forEach((r) => {
    if (isDemoLandlord(user) && r.tenant_user !== user.id) {
      out.push({ lease_id: r.id, subject_kind: 'tenant', subject_id: r.tenant_user, subject_label: `${r.first_name} ${String(r.last_name).slice(0, 1)}.`,
        property_name: r.property_name, lease_period: period(r), lease_status: r.status, already_reviewed: done(r.id, 'tenant'), _row: r });
    }
    if (r.tenant_user === user.id && r.owner !== user.id) {
      out.push({ lease_id: r.id, subject_kind: 'landlord', subject_id: r.owner, subject_label: r.property_name,
        property_name: r.property_name, lease_period: period(r), lease_status: r.status, already_reviewed: done(r.id, 'landlord'), _row: r });
    }
  });
  return out;
}

async function demoModerator(user) {
  return Boolean(await queryOne('SELECT 1 AS ok FROM platform_moderators WHERE user_id = ?', [user.id]));
}

/* ---------- Reading ---------- */

/** Leases the signed-in user can review now, with the person/property each review would be about. */
export async function getReviewableLeases() {
  const user = await sessionUser();
  if (!isBrowser()) return query('SELECT * FROM private.reviewable_leases() ORDER BY lease_id DESC');
  return (await demoReviewable(user)).map(({ _row, ...rest }) => rest);
}

export async function isModerator() {
  const user = await currentUser();
  if (!user) return false;
  return Boolean(await queryOne('SELECT 1 AS ok FROM platform_moderators WHERE user_id = ?', [user.id]));
}

async function withResponses(reviews) {
  if (!reviews.length) return [];
  const ids = reviews.map((r) => r.id);
  const marks = ids.map(() => '?').join(', ');
  const responses = await query(`SELECT * FROM review_responses WHERE review_id IN (${marks})`, ids);
  return reviews.map((r) => ({ ...normalize(r), response: normalize(responses.find((x) => x.review_id === r.id)) ?? null }));
}

/** Reviews the signed-in user wrote (any status). */
export async function getMyWrittenReviews() {
  const user = await sessionUser();
  return withResponses(await query('SELECT * FROM reviews WHERE reviewer_id = ? ORDER BY created_at DESC', [user.id]));
}

/** Published reviews about the signed-in user, with their response and any dispute they opened. */
export async function getReviewsAboutMe() {
  const user = await sessionUser();
  const reviews = await withResponses(
    await query("SELECT * FROM reviews WHERE subject_id = ? AND status = 'published' ORDER BY created_at DESC", [user.id])
  );
  const disputes = await query('SELECT * FROM review_disputes WHERE opened_by = ? ORDER BY created_at DESC', [user.id]);
  return reviews.map((r) => ({ ...r, disputes: disputes.filter((d) => d.review_id === r.id) }));
}

/** Tenant reviews about one renter, for a landlord who manages a property they applied to or rented. */
export async function getTenantReviews(renterId) {
  const user = await sessionUser();
  if (isBrowser() && !isDemoLandlord(user) && user.id !== renterId) throw new Error('Only landlords can read tenant reviews');
  return withResponses(
    await query("SELECT * FROM reviews WHERE subject_kind = 'tenant' AND subject_id = ? AND status = 'published' ORDER BY created_at DESC", [
      String(renterId),
    ])
  );
}

/** Landlord reviews about the owner of a property, for renters deciding where to apply. */
export async function getLandlordReviewsForProperty(propertyId) {
  const user = await sessionUser();
  const owner = await queryOne('SELECT owner FROM properties WHERE id = ?', [String(propertyId)]);
  if (!owner) return { reviews: [], summary: null };
  if (isBrowser() && isDemoLandlord(user) && owner.owner !== user.id) {
    // Demo stand-in for the "landlord reviews are for renters" policy.
    return { reviews: [], summary: null, hidden: true };
  }
  const reviews = await withResponses(
    await query("SELECT * FROM reviews WHERE subject_kind = 'landlord' AND subject_id = ? AND status = 'published' ORDER BY created_at DESC", [
      owner.owner,
    ])
  );
  const average = (key) => {
    const values = reviews.map((r) => Number(r[key])).filter(Boolean);
    return values.length ? Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10 : null;
  };
  return {
    reviews,
    summary: reviews.length ? Object.fromEntries([['count', reviews.length], ...LANDLORD_RATINGS.map((r) => [r.key, average(r.key)])]) : null,
  };
}

/* ---------- Writing ---------- */

export async function writeReview(values = {}) {
  const user = await sessionUser();
  const leaseId = Number(values.leaseId);
  const kind = values.subjectKind === 'landlord' ? 'landlord' : 'tenant';
  const subjectId = String(values.subjectId ?? '');
  const ratings = ratingsFor(kind, values.ratings);
  const body = cleanBody(values.body);
  const columns = ['lease_id', 'subject_kind', 'subject_id', ...RATING_KEYS, 'body'];
  const params = [leaseId, kind, subjectId, ...RATING_KEYS.map((k) => ratings[k]), body];

  if (!isBrowser()) {
    // The database fills in reviewer, labels and lease period, screens the text and checks eligibility.
    return normalize(
      await queryOne(`INSERT INTO reviews (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')}) RETURNING *`, params)
    );
  }
  const eligible = (await demoReviewable(user)).find((r) => r.lease_id === leaseId && r.subject_kind === kind && r.subject_id === subjectId);
  if (!eligible) throw new Error(`You can review only after a lease ends or has run ${MIN_LEASE_DAYS} days, with someone you rented to or from`);
  if (eligible.already_reviewed) throw new Error('You already reviewed this lease');
  const r = eligible._row;
  const place = [r.city, r.state].filter(Boolean).join(', ');
  const now = new Date().toISOString();
  const flagged = screenText(body).flagged;
  return normalize(
    await queryOne(
      `INSERT INTO reviews (${columns.join(', ')}, reviewer_id, reviewer_label, subject_label, lease_period, flagged_terms, status, created_at, updated_at)
       VALUES (${columns.map(() => '?').join(', ')}, ?, ?, ?, ?, ?, 'pending', ?, ?) RETURNING *`,
      [...params, user.id, `Verified ${kind === 'tenant' ? 'landlord' : 'tenant'}${place ? ` · ${place}` : ''}`, eligible.subject_label,
        eligible.lease_period, JSON.stringify(flagged), now, now]
    )
  );
}

/** The author edits their review; it goes back to moderation. */
export async function updateReview(reviewId, values = {}) {
  const user = await sessionUser();
  const existing = await queryOne('SELECT * FROM reviews WHERE id = ? AND reviewer_id = ?', [Number(reviewId), user.id]);
  if (!existing) throw new Error('Review not found');
  if (existing.status === 'removed') throw new Error('A removed review cannot be edited');
  const ratings = ratingsFor(existing.subject_kind, values.ratings);
  const body = cleanBody(values.body);
  const sets = RATING_KEYS.map((k) => `${k} = ?`).join(', ');
  const params = [...RATING_KEYS.map((k) => ratings[k]), body];
  if (!isBrowser()) {
    return normalize(await queryOne(`UPDATE reviews SET ${sets}, body = ? WHERE id = ? RETURNING *`, [...params, existing.id]));
  }
  return normalize(
    await queryOne(`UPDATE reviews SET ${sets}, body = ?, status = 'pending', flagged_terms = ?, updated_at = ? WHERE id = ? RETURNING *`, [
      ...params,
      JSON.stringify(screenText(body).flagged),
      new Date().toISOString(),
      existing.id,
    ])
  );
}

export async function deleteReview(reviewId) {
  const user = await sessionUser();
  const changed = await transaction(({ run }) => run('DELETE FROM reviews WHERE id = ? AND reviewer_id = ?', [Number(reviewId), user.id]));
  if (!changed) throw new Error('Review not found');
}

/** The person a review is about posts (or edits) one public response. */
export async function respondToReview(reviewId, text) {
  const user = await sessionUser();
  const body = String(text ?? '').trim();
  if (!body) throw new Error('Write a response');
  if (body.length > 1000) throw new Error('Keep responses under 1000 characters');
  checkText(body, 'Response');
  const review = await queryOne("SELECT id, subject_id FROM reviews WHERE id = ? AND status = 'published'", [Number(reviewId)]);
  if (!review || review.subject_id !== user.id) throw new Error('You can respond only to published reviews about you');
  if (!isBrowser()) {
    return normalize(
      await queryOne(
        'INSERT INTO review_responses (review_id, body) VALUES (?, ?) ON CONFLICT (review_id) DO UPDATE SET body = excluded.body RETURNING *',
        [review.id, body]
      )
    );
  }
  const now = new Date().toISOString();
  return normalize(
    await queryOne(
      `INSERT INTO review_responses (review_id, author_id, body, status, flagged_terms, created_at, updated_at) VALUES (?, ?, ?, 'pending', ?, ?, ?)
       ON CONFLICT (review_id) DO UPDATE SET body = excluded.body, status = 'pending', flagged_terms = excluded.flagged_terms, updated_at = excluded.updated_at
       RETURNING *`,
      [review.id, user.id, body, JSON.stringify(screenText(body).flagged), now, now]
    )
  );
}

/** The person a review is about disputes it; a moderator decides. The reviewer can see the dispute. */
export async function disputeReview(reviewId, reason, details) {
  const user = await sessionUser();
  const allowed = DISPUTE_REASONS.map((r) => r.value);
  if (!allowed.includes(reason)) throw new Error('Choose a reason');
  const text = String(details ?? '').trim().slice(0, 2000) || null;
  const review = await queryOne("SELECT id, subject_id FROM reviews WHERE id = ? AND status = 'published'", [Number(reviewId)]);
  if (!review || review.subject_id !== user.id) throw new Error('You can dispute only published reviews about you');
  if (!isBrowser()) {
    return queryOne('INSERT INTO review_disputes (review_id, reason, details) VALUES (?, ?, ?) RETURNING *', [review.id, reason, text]);
  }
  if (await queryOne("SELECT 1 AS ok FROM review_disputes WHERE review_id = ? AND status = 'open'", [review.id])) {
    throw new Error('This review already has an open dispute');
  }
  const now = new Date().toISOString();
  const respondBy = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
  return transaction(async ({ run, get }) => {
    await run(
      `INSERT INTO review_disputes (review_id, opened_by, reason, details, status, respond_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'open', ?, ?, ?)`,
      [review.id, user.id, reason, text, respondBy, now, now]
    );
    await run("UPDATE reviews SET dispute_status = 'open' WHERE id = ?", [review.id]);
    return get('SELECT * FROM review_disputes WHERE id = last_insert_rowid()');
  });
}

/* ---------- Moderation ---------- */

async function requireModerator() {
  const user = await sessionUser();
  const ok = isBrowser() ? await demoModerator(user) : await isModerator();
  if (!ok) throw new Error('Only moderators can do that');
  return user;
}

export async function getModerationQueue() {
  await requireModerator();
  const [reviews, responses, disputes] = await Promise.all([
    query("SELECT * FROM reviews WHERE status = 'pending' ORDER BY created_at"),
    query("SELECT * FROM review_responses WHERE status = 'pending' ORDER BY created_at"),
    query(
      `SELECT d.*, r.body AS review_body, r.subject_kind, r.subject_label, r.reviewer_label, r.reviewer_id, r.subject_id
       FROM review_disputes d JOIN reviews r ON r.id = d.review_id WHERE d.status = 'open' ORDER BY d.respond_by`
    ),
  ]);
  return { reviews: reviews.map(normalize), responses: responses.map(normalize), disputes };
}

const MODERATION_STATUSES = ['published', 'rejected', 'removed'];

export async function moderateReview(reviewId, status, note) {
  const user = await requireModerator();
  if (!MODERATION_STATUSES.includes(status)) throw new Error('Unknown decision');
  const text = String(note ?? '').trim().slice(0, 500) || null;
  if (status !== 'published' && !text) throw new Error('Add a short note explaining the decision');
  if (!isBrowser()) return normalize(await queryOne('UPDATE reviews SET status = ?, moderation_note = ? WHERE id = ? RETURNING *', [status, text, Number(reviewId)]));
  const review = await queryOne('SELECT reviewer_id FROM reviews WHERE id = ?', [Number(reviewId)]);
  if (review?.reviewer_id === user.id) throw new Error('You cannot moderate your own review');
  return normalize(
    await queryOne('UPDATE reviews SET status = ?, moderation_note = ?, moderated_by = ?, moderated_at = ?, updated_at = ? WHERE id = ? RETURNING *', [
      status, text, user.id, new Date().toISOString(), new Date().toISOString(), Number(reviewId),
    ])
  );
}

export async function moderateResponse(responseId, status, note) {
  const user = await requireModerator();
  if (!['published', 'rejected'].includes(status)) throw new Error('Unknown decision');
  const text = String(note ?? '').trim().slice(0, 500) || null;
  if (!isBrowser()) {
    return normalize(await queryOne('UPDATE review_responses SET status = ?, moderation_note = ? WHERE id = ? RETURNING *', [status, text, Number(responseId)]));
  }
  return normalize(
    await queryOne('UPDATE review_responses SET status = ?, moderation_note = ?, moderated_by = ?, moderated_at = ? WHERE id = ? RETURNING *', [
      status, text, user.id, new Date().toISOString(), Number(responseId),
    ])
  );
}

/** Upheld: the review is removed. Rejected: it stays published. Moderators who wrote or are the subject of it can't decide. */
export async function resolveDispute(disputeId, status, note) {
  const user = await requireModerator();
  if (!['upheld', 'rejected'].includes(status)) throw new Error('Unknown decision');
  const text = String(note ?? '').trim().slice(0, 1000);
  if (!text) throw new Error('Explain the decision; both sides can see it');
  if (!isBrowser()) return queryOne('UPDATE review_disputes SET status = ?, resolution_note = ? WHERE id = ? RETURNING *', [status, text, Number(disputeId)]);
  const dispute = await queryOne(
    'SELECT d.*, r.reviewer_id, r.subject_id FROM review_disputes d JOIN reviews r ON r.id = d.review_id WHERE d.id = ?',
    [Number(disputeId)]
  );
  if (!dispute || dispute.status !== 'open') throw new Error('Dispute not found');
  if ([dispute.reviewer_id, dispute.subject_id].includes(user.id)) throw new Error('You are a party to this review; another moderator must decide');
  const now = new Date().toISOString();
  return transaction(async ({ run, get }) => {
    await run('UPDATE review_disputes SET status = ?, resolution_note = ?, resolved_by = ?, resolved_at = ?, updated_at = ? WHERE id = ?', [
      status, text, user.id, now, now, dispute.id,
    ]);
    await run(`UPDATE reviews SET dispute_status = ?, status = CASE WHEN ? = 'upheld' THEN 'removed' ELSE status END WHERE id = ?`, [
      status, status, dispute.review_id,
    ]);
    return get('SELECT * FROM review_disputes WHERE id = ?', [dispute.id]);
  });
}
