// Rental applications (drafts, Plaid results written only by the server, masked bank info), renter profiles
// (ABAC: only landlords of the renter's applications/tenancies) and two-way reviews (role-gated visibility,
// eligibility, moderation, disputes). Runs after rls.test.mjs on a fresh database: supabase/tests/run.sh
import assert from 'node:assert/strict';
import pg from 'pg';

const admin = await import('@/lib/core/admin');
const data = await import('@/lib/core/data');
const applications = await import('@/lib/core/applications');
const profiles = await import('@/lib/core/renter-profile');
const reviews = await import('@/lib/core/reviews');
const { summarizeAuth, publicBankSummary } = await import('@/lib/bank-verification');
const { attachIdentity, recordBankAccount } = await import('@/lib/server/application-verification');
const { withUser, sql } = await import('@/lib/server/pg');

const direct = new pg.Client({ connectionString: process.env.DATABASE_URL });
await direct.connect();

async function makeUser(email, username) {
  const { rows } = await direct.query(
    `INSERT INTO auth.users (email, email_confirmed_at, raw_user_meta_data) VALUES ($1, now(), $2) RETURNING id`,
    [email, JSON.stringify({ username })]
  );
  return { sub: rows[0].id, email, role: 'authenticated' };
}
const as = (claims, work) => withUser(claims, work);
const rejects = async (promise, pattern) => {
  await assert.rejects(promise, (error) => {
    assert.match(String(error.message), pattern);
    return true;
  });
};
let passed = 0;
async function step(name, work) {
  await work();
  passed += 1;
  console.log(`  ok  ${name}`);
}

// Sandbox-style /auth/get payload. These numbers must never come back out of anything the app returns.
const ACCOUNT_NUMBER = '1111222233330000';
const ROUTING_NUMBER = '011401533';
const WIRE_ROUTING = '021000021';
const authGet = {
  accounts: [
    { account_id: 'acc-check-1', type: 'depository', subtype: 'checking', mask: '0000', name: 'Plaid Checking', official_name: 'Plaid Gold Standard 0% Interest Checking', verification_status: null },
    { account_id: 'acc-save-1', type: 'depository', subtype: 'savings', mask: '1111', name: 'Plaid Saving', verification_status: null },
  ],
  numbers: { ach: [{ account_id: 'acc-check-1', account: ACCOUNT_NUMBER, routing: ROUTING_NUMBER, wire_routing: WIRE_ROUTING }], eft: [], international: [], bacs: [] },
};
const leaked = (value) => {
  const text = JSON.stringify(value ?? null);
  return [ACCOUNT_NUMBER, ROUTING_NUMBER, WIRE_ROUTING].filter((secret) => text.includes(secret));
};
const responses = [];
const record = (value) => {
  responses.push(value);
  return value;
};

const boss = await makeUser('boss@apps.test', 'Boss');           // org A admin, owns the property
const helper = await makeUser('helper@apps.test', 'Helper');     // org A landlord, not assigned to the property
const otherBoss = await makeUser('other@apps.test', 'Other');    // org B admin
const ana = await makeUser('ana@apps.test', 'Ana Applicant');    // applies to org A
const tess = await makeUser('tess@apps.test', 'Tess Tenant');    // org A tenant for 100 days
const nora = await makeUser('nora@apps.test', 'Nora New');       // org A tenant for 10 days
const stranger = await makeUser('stranger@apps.test', 'Stranger');
const mod = await makeUser('mod@apps.test', 'Moderator');
const orgA = (await direct.query("INSERT INTO public.organizations (name, slug) VALUES ('Org A', 'apps-a') RETURNING id")).rows[0].id;
const orgB = (await direct.query("INSERT INTO public.organizations (name, slug) VALUES ('Org B', 'apps-b') RETURNING id")).rows[0].id;
await direct.query(
  `INSERT INTO public.memberships (org_id, user_id, role) VALUES ($1, $2, 'admin'), ($1, $3, 'landlord'), ($4, $5, 'admin')`,
  [orgA, boss.sub, helper.sub, orgB, otherBoss.sub]
);
await direct.query('INSERT INTO public.platform_moderators (user_id) VALUES ($1)', [mod.sub]);

const daysAgo = (n) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
let propertyId;
let unitApply;
let appId;

await step('setup: org A property, units, two tenancies (100 and 10 days)', async () => {
  propertyId = await as(boss, () =>
    data.addProperty(boss.sub, {
      name: 'Maple Court', type: 'Apartment', description: 'Test', beds: 2, baths: 1, square_feet: 800,
      location: { street: '9 Maple', city: 'St. Louis', state: 'MO', zipcode: '63101' },
      amenities: [], rates: { monthly: 1500 }, seller_info: { name: 'Boss', email: 'boss@apps.test', phone: '' }, images: [],
    })
  );
  for (const name of ['A1', 'A2']) await as(boss, () => admin.addUnit({ propertyId, name, bedrooms: 1, bathrooms: 1, marketRent: '1500' }));
  const units = await as(boss, () => admin.getUnits());
  unitApply = units.find((u) => u.name === 'A1').id;
  const unitTess = units.find((u) => u.name === 'A2').id;
  const unitNora = units.find((u) => u.name !== 'A1' && u.name !== 'A2').id;
  for (const [person, unit, start, first] of [[tess, unitTess, daysAgo(100), 'Tess'], [nora, unitNora, daysAgo(10), 'Nora']]) {
    const { id: tenantId } = await as(boss, () => admin.addTenant({ firstName: first, lastName: 'Tenant', email: person.email }));
    await as(boss, () => admin.createLease({ unitId: unit, tenantId, startDate: start, endDate: daysAgo(-300), rent: '1500' }));
    await direct.query('SELECT private.link_tenant_accounts($1)', [person.sub]);
  }
  await as(boss, () => admin.generateCharges(admin.currentPeriod()));
});

await step('applicant drafts are private, editable step by step, and cannot carry verification results', async () => {
  ({ applicationId: appId } = await as(ana, () =>
    applications.startApplication({ unitId: unitApply, firstName: 'Ana', lastName: 'Applicant', email: 'ana@apps.test' })
  ));
  const again = await as(ana, () => applications.startApplication({ unitId: unitApply, firstName: 'Ana', lastName: 'Applicant', email: 'ana@apps.test' }));
  assert.equal(again.applicationId, appId);
  assert.equal(again.resumed, true);
  await as(ana, () => applications.saveApplicationStep(appId, 1, { firstName: 'Ana', lastName: 'Applicant', email: 'ana@apps.test', phone: '555-0101', currentStreet: '1 Old Rd', currentCity: 'Columbia', currentState: 'MO' }));
  await as(ana, () => applications.saveApplicationStep(appId, 2, { rentalHistory: [{ street: '1 Old Rd', city: 'Columbia', state: 'MO', from: '2022-01', to: '2025-12', rent: '1200', landlordName: 'Old LL' }] }));
  await as(ana, () => applications.saveApplicationStep(appId, 3, { employmentStatus: 'employed', employer: 'Acme', monthlyIncome: '5400' }));
  await as(ana, () => applications.saveApplicationStep(appId, 4, { occupants: [{ name: 'Sam', age: 4 }] }));
  await as(ana, () => applications.saveApplicationStep(appId, 6, { references: [{ name: 'Old LL', relationship: 'former_landlord', phone: '555-0199' }] }));
  await as(ana, () => applications.addApplicationDocument(appId, { kind: 'pay_stub', fileName: 'stub.pdf' }));
  const mine = await as(ana, () => applications.getMyApplication(appId));
  assert.equal(mine.status, 'draft');
  assert.deepEqual(mine.details.occupants, [{ name: 'Sam' }], 'occupant ages are not stored');
  const raw = (await direct.query('SELECT details FROM public.applications WHERE id = $1', [appId])).rows[0].details;
  assert.match(JSON.stringify(raw), /pgp:/, 'answers are encrypted at rest');
  // Landlords never see drafts.
  assert.equal((await as(boss, () => admin.getApplications())).length, 0);
  assert.equal((await as(boss, () => sql.query('SELECT id FROM public.applications'))).length, 0);
  await rejects(as(boss, () => applications.getApplicantDetail(appId)), /not found/);
  // The browser cannot write verification or decision columns.
  await rejects(as(ana, () => sql.run("UPDATE public.applications SET idv_status = 'verified' WHERE id = ?", [appId])), /Only management/);
  await rejects(as(ana, () => sql.run("UPDATE public.applications SET bank_status = 'verified' WHERE id = ?", [appId])), /Only management/);
  await rejects(as(ana, () => sql.run("UPDATE public.applications SET status = 'approved' WHERE id = ?", [appId])), /Only management/);
  await rejects(as(ana, () => applications.saveDemoVerification(appId, 'identity', { status: 'verified' })), /recorded by the server/);
});

await step('submission needs a server-checked identity, consent and a matching e-signature', async () => {
  await rejects(as(ana, () => applications.submitApplicationDraft(appId)), /identity/i);
  await rejects(as(ana, () => applications.signApplication(appId, { consent: true, signature: 'Someone Else' })), /full name/);
  await as(ana, () => applications.signApplication(appId, { consent: true, signature: 'Ana Applicant', shareProfile: true }, { ipHash: 'a'.repeat(64) }));
  // Server routes (Plaid IDV + Auth) write the results onto the draft.
  assert.equal(await attachIdentity(ana.sub, appId, { method: 'plaid_idv', status: 'verified', steps: { kyc_check: 'success' }, verificationId: 'idv_1', dob: '1990-01-01' }), true);
  const summary = summarizeAuth(authGet);
  assert.equal(summary.status, 'verified');
  assert.equal(summary.mask, '0000');
  assert.deepEqual(leaked(summary), []);
  const safe = record(publicBankSummary(summary, 'First Platypus Bank'));
  await recordBankAccount(ana.sub, appId, safe, { plaidAccountId: summary.accountId });
  const idv = (await direct.query("SELECT private.decrypt_json(to_jsonb(idv_json)) AS j, idv_json FROM public.applications WHERE id = $1", [appId])).rows[0];
  assert.ok(!JSON.stringify(idv).includes('1990-01-01'), 'IDV keeps status and ids only');
  record(await as(ana, () => applications.submitApplicationDraft(appId)));
  const mine = record(await as(ana, () => applications.getMyApplication(appId)));
  assert.equal(mine.status, 'new');
  assert.equal(mine.bank_status, 'verified');
  assert.equal(mine.bank_mask, '0000');
  assert.ok(mine.submitted_at);
  // After submitting, answers are frozen; withdrawing and profile sharing remain the applicant's.
  await rejects(as(ana, () => applications.saveApplicationStep(appId, 3, { employer: 'Other' })), /can no longer be edited/);
});

await step('bank accounts: masked only; Plaid ids and processor refs are server-only columns', async () => {
  const accounts = record(await as(ana, () => applications.getMyBankAccounts()));
  assert.equal(accounts.length, 1);
  assert.equal(accounts[0].mask, '0000');
  await rejects(as(ana, () => sql.query('SELECT plaid_account_id FROM public.bank_accounts')), /permission denied/);
  await rejects(as(ana, () => sql.query('SELECT stripe_bank_ref FROM public.bank_accounts')), /permission denied/);
  await rejects(as(ana, () => sql.run("INSERT INTO public.bank_accounts (profile_id, mask, verification_status) VALUES (?, '1234', 'verified')", [ana.sub])), /permission denied/);
  assert.equal((await as(boss, () => sql.query('SELECT id FROM public.bank_accounts'))).length, 0, 'landlords never read bank rows');
  await rejects(direct.query("UPDATE public.bank_accounts SET mask = $1", [ACCOUNT_NUMBER]), /check/);
});

await step('landlord decides with a reason category; screening-based denials need an adverse action notice', async () => {
  const detail = record(await as(boss, () => applications.getApplicantDetail(appId)));
  assert.equal(detail.esign_ip_hash, undefined);
  assert.equal(detail.documents.length, 1);
  await rejects(as(boss, () => sql.run("UPDATE public.applications SET employer = 'Edited' WHERE id = ?", [appId])), /Only the applicant|answers/);
  record(await as(boss, () => applications.decideApplicationWithReason(appId, 'screening', null, 'Checking references')));
  const app = (await as(boss, () => admin.getApplications())).find((a) => a.id === appId);
  assert.equal(app.status, 'screening');
  await rejects(as(helper, () => applications.getApplicantDetail(appId)), /not found/, 'unassigned landlord sees nothing');
  await rejects(as(otherBoss, () => applications.getApplicantDetail(appId)), /not found/, 'other organization sees nothing');
});

await step('renter profile: generated, masked, visible to that landlord only; cross-org denied', async () => {
  const shared = record(await as(boss, () => profiles.getApplicantProfile(appId)));
  assert.equal(shared.shared, true);
  const p = shared.profile;
  assert.equal(p.display_name, 'Ana A.');
  assert.equal(p.identity_verified, true);
  assert.equal(p.bank_verified, true);
  assert.equal(p.income_to_rent, 3.6);
  assert.deepEqual(p.rental_history, [{ city: 'Columbia', state: 'MO', from: '2022-01', to: '2025-12' }]);
  assert.deepEqual(p.references, [{ relationship: 'former_landlord' }]);
  const text = JSON.stringify(p);
  for (const hidden of ['1 Old Rd', '555-0101', '555-0199', 'ana@apps.test', 'Sam', 'Applicant', '0000']) {
    assert.ok(!text.includes(hidden), `profile must not include ${hidden}`);
  }
  // Cross-org admin, unassigned landlord, strangers and other renters: denied (and the denial is logged).
  await rejects(as(otherBoss, () => profiles.getTenantProfile(ana.sub)), /only view profiles/);
  await rejects(as(otherBoss, () => sql.one('SELECT private.renter_profile(?::uuid, NULL) AS p', [ana.sub])), /only view profiles/);
  await rejects(as(helper, () => profiles.getTenantProfile(ana.sub)), /only view profiles/);
  await rejects(as(stranger, () => sql.one('SELECT private.renter_profile(?::uuid, NULL) AS p', [ana.sub])), /only view profiles/);
  await rejects(as(tess, () => sql.one('SELECT private.renter_profile(?::uuid, NULL) AS p', [ana.sub])), /only view profiles/);
  // Views are audited.
  const audited = await direct.query("SELECT count(*)::int AS n FROM public.audit_log WHERE action = 'ACCESS' AND table_name = 'renter_profile'");
  assert.ok(audited.rows[0].n >= 1);
  // The applicant previews exactly that view, and can withdraw consent per application.
  const preview = record(await as(ana, () => profiles.getMyLandlordView()));
  assert.equal(preview.income_to_rent, 3.6);
  await as(ana, () => profiles.saveMyProfileSettings({ headline: 'Quiet, reliable', show_income_ratio: false }));
  assert.equal((await as(ana, () => profiles.getMyLandlordView())).income_to_rent, null);
  await rejects(as(ana, () => profiles.saveMyProfileSettings({ headline: 'Christian household only' })), /protected/i);
  await as(ana, () => applications.setProfileSharing(appId, false));
  assert.equal((await as(boss, () => profiles.getApplicantProfile(appId))).shared, false);
  await rejects(as(boss, () => profiles.getTenantProfile(ana.sub)), /only view profiles/);
  await as(ana, () => applications.setProfileSharing(appId, true));
  // The landlord of a current tenant sees that tenant's profile (tenancy months, on-time rate).
  const tessProfile = record(await as(boss, () => profiles.getTenantProfile(tess.sub)));
  assert.equal(tessProfile.platform_tenancy.leases, 1);
  assert.ok(tessProfile.platform_tenancy.months >= 3);
  assert.equal(tessProfile.payments.charges, 1);
  await rejects(as(otherBoss, () => profiles.getTenantProfile(tess.sub)), /only view profiles/);
});

let tenantReviewId;
let landlordReviewId;

await step('reviews: only parties to a long-enough lease can write; text is screened', async () => {
  const leases = await as(boss, () => reviews.getReviewableLeases());
  assert.deepEqual(leases.map((l) => [l.subject_kind, l.subject_id]), [['tenant', tess.sub]], 'the 10-day lease is not eligible yet');
  const leaseId = leases[0].lease_id;
  // Non-parties cannot create a review, even with a real lease id.
  await rejects(as(stranger, () => reviews.writeReview({ leaseId, subjectKind: 'tenant', subjectId: tess.sub, ratings: { payment_timeliness: 1, property_care: 1, lease_compliance: 1, communication: 1 } })), /row-level security|review only|only review/i);
  await rejects(as(otherBoss, () => reviews.writeReview({ leaseId, subjectKind: 'tenant', subjectId: tess.sub, ratings: { payment_timeliness: 1, property_care: 1, lease_compliance: 1, communication: 1 } })), /row-level security|review only|only review/i);
  await rejects(as(nora, () => reviews.writeReview({ leaseId, subjectKind: 'landlord', subjectId: boss.sub, ratings: { responsiveness: 1, maintenance: 1, fairness: 1, communication: 1 } })), /row-level security|review only|only review/i);
  const noraLease = (await direct.query('SELECT l.id FROM public.leases l JOIN public.tenants t ON t.id = l.tenant_id WHERE t.user_id = $1', [nora.sub])).rows[0].id;
  await rejects(as(boss, () => reviews.writeReview({ leaseId: noraLease, subjectKind: 'tenant', subjectId: nora.sub, ratings: { payment_timeliness: 5, property_care: 5, lease_compliance: 5, communication: 5 } })), /row-level security|review only|only review/i);
  // Screening.
  const ratings = { payment_timeliness: 4, property_care: 5, lease_compliance: 5, communication: 4 };
  await rejects(as(boss, () => reviews.writeReview({ leaseId, subjectKind: 'tenant', subjectId: tess.sub, ratings, body: 'What a shit tenant' })), /profanity/i);
  await rejects(as(boss, () => reviews.writeReview({ leaseId, subjectKind: 'tenant', subjectId: tess.sub, ratings, body: 'Nice but she is Muslim' })), /protected/i);
  await rejects(as(boss, () => reviews.writeReview({ leaseId, subjectKind: 'tenant', subjectId: tess.sub, ratings, body: 'Paid with Section 8' })), /protected/i);
  // The database screens too (not only the JS mirror).
  await rejects(as(boss, () => sql.run("INSERT INTO public.reviews (lease_id, subject_kind, subject_id, communication, payment_timeliness, property_care, lease_compliance, body) VALUES (?, 'tenant', ?, 5, 5, 5, 5, 'Total asshole')", [leaseId, tess.sub])), /profanity/i);
  await rejects(as(boss, () => sql.run("INSERT INTO public.reviews (lease_id, subject_kind, subject_id, communication, payment_timeliness, property_care, lease_compliance, body) VALUES (?, 'tenant', ?, 5, 5, 5, 5, 'She is pregnant')", [leaseId, tess.sub])), /protected/i);
  // Reviewer and status cannot be forged.
  await rejects(as(boss, () => sql.run("INSERT INTO public.reviews (lease_id, subject_kind, subject_id, communication, payment_timeliness, property_care, lease_compliance, status) VALUES (?, 'tenant', ?, 5, 5, 5, 5, 'published')", [leaseId, tess.sub])), /permission denied/);
  const created = record(await as(boss, () => reviews.writeReview({ leaseId, subjectKind: 'tenant', subjectId: tess.sub, ratings, body: 'Always paid on time. Has kids, very polite.' })));
  tenantReviewId = created.id;
  assert.equal(created.status, 'pending');
  assert.equal(created.reviewer_id, boss.sub);
  assert.deepEqual(created.flagged_terms, ['kids'], 'ambiguous protected terms are flagged for the moderator');
  await rejects(as(boss, () => reviews.writeReview({ leaseId, subjectKind: 'tenant', subjectId: tess.sub, ratings })), /duplicate|already/i);
  const tessLeases = await as(tess, () => reviews.getReviewableLeases());
  assert.deepEqual(tessLeases.map((l) => [l.subject_kind, l.subject_id]), [['landlord', boss.sub]]);
  const mine = await as(tess, () =>
    reviews.writeReview({ leaseId, subjectKind: 'landlord', subjectId: boss.sub, ratings: { responsiveness: 5, maintenance: 4, fairness: 5, communication: 5 }, body: 'Repairs were quick.' })
  );
  landlordReviewId = mine.id;
  // Pending reviews are invisible to their subjects until a moderator publishes them.
  assert.equal((await as(tess, () => reviews.getReviewsAboutMe())).length, 0);
  await rejects(as(boss, () => reviews.moderateReview(tenantReviewId, 'published')), /Only moderators/);
  await as(mod, () => reviews.moderateReview(tenantReviewId, 'published'));
  await as(mod, () => reviews.moderateReview(landlordReviewId, 'published'));
  await rejects(as(mod, () => sql.run("UPDATE public.reviews SET body = 'Moderator rewrite' WHERE id = ?", [tenantReviewId])), /Moderators|only/i);
});

await step('reviews: tenant reviews readable by that landlord + subject only; landlord reviews by renters + subject only', async () => {
  const tenantReviews = "SELECT id FROM public.reviews WHERE subject_kind = 'tenant'";
  const landlordReviews = "SELECT id FROM public.reviews WHERE subject_kind = 'landlord'";
  // A tenant cannot read tenant reviews about others.
  assert.equal((await as(nora, () => sql.query(tenantReviews))).length, 0);
  assert.equal((await as(ana, () => sql.query(tenantReviews))).length, 0);
  assert.equal((await as(nora, () => reviews.getTenantReviews(tess.sub))).length, 0);
  // The subject sees reviews about them; the landlord with the relationship sees them; others don't.
  assert.equal((await as(tess, () => reviews.getReviewsAboutMe())).length, 1);
  assert.equal((await as(boss, () => reviews.getTenantReviews(tess.sub))).length, 1);
  assert.equal((await as(otherBoss, () => reviews.getTenantReviews(tess.sub))).length, 0, 'no browsing tenants of other landlords');
  assert.equal((await as(helper, () => reviews.getTenantReviews(tess.sub))).length, 0);
  // A landlord cannot read landlord reviews (other than about themself).
  assert.equal((await as(otherBoss, () => sql.query(landlordReviews))).length, 0);
  assert.equal((await as(helper, () => sql.query(landlordReviews))).length, 0);
  assert.equal((await as(helper, () => reviews.getLandlordReviewsForProperty(propertyId))).reviews.length, 0);
  assert.equal((await as(boss, () => reviews.getReviewsAboutMe())).length, 1, 'the subject sees their own');
  // Renters (tenants, applicants with a submitted application) read landlord reviews; a stranger does not.
  assert.equal((await as(nora, () => reviews.getLandlordReviewsForProperty(propertyId))).reviews.length, 1);
  const forAna = record(await as(ana, () => reviews.getLandlordReviewsForProperty(propertyId)));
  assert.equal(forAna.reviews.length, 1);
  assert.equal(forAna.summary.responsiveness, 5);
  assert.equal((await as(stranger, () => sql.query(landlordReviews))).length, 0);
  // The profile carries the review summary.
  assert.equal((await as(boss, () => profiles.getTenantProfile(tess.sub))).reviews.count, 1);
});

await step('reviews: responses, disputes, moderation and the audit trail', async () => {
  await rejects(as(nora, () => reviews.respondToReview(tenantReviewId, 'Not me')), /only to published reviews about you/);
  await rejects(as(nora, () => sql.run('INSERT INTO public.review_responses (review_id, body) VALUES (?, ?)', [tenantReviewId, 'x'])), /about you|person reviewed|row-level|permission/i);
  await as(tess, () => reviews.respondToReview(tenantReviewId, 'Thank you!'));
  await rejects(as(tess, () => reviews.respondToReview(tenantReviewId, 'You are a bitch')), /profanity/i);
  const queue = await as(mod, () => reviews.getModerationQueue());
  assert.equal(queue.responses.length, 1);
  await as(mod, () => reviews.moderateResponse(queue.responses[0].id, 'published'));
  const withResponse = await as(boss, () => reviews.getTenantReviews(tess.sub));
  assert.equal(withResponse[0].response.body, 'Thank you!');
  await rejects(as(boss, () => reviews.disputeReview(tenantReviewId, 'inaccurate', 'no')), /about you/);
  const dispute = await as(tess, () => reviews.disputeReview(tenantReviewId, 'inaccurate', 'The late payment was the bank.'));
  await rejects(as(tess, () => reviews.disputeReview(tenantReviewId, 'other', 'again')), /open dispute|duplicate|already/i);
  assert.equal((await as(boss, () => sql.query('SELECT id FROM public.review_disputes'))).length, 1, 'the reviewer sees the dispute');
  assert.equal((await as(nora, () => sql.query('SELECT id FROM public.review_disputes'))).length, 0);
  await rejects(as(tess, () => reviews.resolveDispute(dispute.id, 'upheld', 'mine')), /Only moderators/);
  await as(mod, () => reviews.resolveDispute(dispute.id, 'upheld', 'The reviewer could not support the claim.'));
  const after = await direct.query('SELECT status, dispute_status FROM public.reviews WHERE id = $1', [tenantReviewId]);
  assert.deepEqual(after.rows[0], { status: 'removed', dispute_status: 'upheld' });
  assert.equal((await as(boss, () => reviews.getTenantReviews(tess.sub))).length, 0);
  // Edits by the author go back to moderation.
  await as(tess, () => reviews.updateReview(landlordReviewId, { ratings: { responsiveness: 4, maintenance: 4, fairness: 5, communication: 5 }, body: 'Repairs were quick most of the time.' }));
  assert.equal((await direct.query('SELECT status FROM public.reviews WHERE id = $1', [landlordReviewId])).rows[0].status, 'pending');
  const audit = await direct.query("SELECT DISTINCT table_name FROM public.audit_log WHERE table_name IN ('public.reviews', 'public.review_responses', 'public.review_disputes')");
  assert.equal(audit.rows.length, 3, 'reviews, responses and disputes are audit-logged');
});

await step('no API response carries bank account or routing numbers', async () => {
  responses.push(await as(ana, () => applications.getMyApplicationsAll()));
  responses.push(await as(boss, () => admin.getApplications()));
  responses.push(await as(ana, () => profiles.getMyLandlordView()));
  responses.push(await as(boss, () => profiles.getApplicantProfile(appId)));
  const dbText = JSON.stringify((await direct.query('SELECT * FROM public.bank_accounts')).rows) +
    JSON.stringify((await direct.query('SELECT bank_mask, bank_institution FROM public.applications')).rows);
  assert.deepEqual(leaked(responses), []);
  assert.ok(![ACCOUNT_NUMBER, ROUTING_NUMBER].some((n) => dbText.includes(n)), 'numbers are not stored either');
});

await step('drafts can be discarded; nothing leaks to other applicants; denials flag adverse action', async () => {
  const other = await as(nora, () => applications.startApplication({ unitId: unitApply, firstName: 'Nora', lastName: 'New', email: 'nora@apps.test' }));
  assert.equal((await as(ana, () => sql.query('SELECT id FROM public.applications WHERE id = ?', [other.applicationId]))).length, 0);
  await as(nora, () => applications.discardDraft(other.applicationId));
  // A denial for income (a screening reason) requires the adverse action notice; the trigger enforces the flag.
  const denied = await as(boss, () => applications.decideApplicationWithReason(appId, 'declined', 'income', 'Income below 3x rent'));
  assert.equal(denied.adverseActionRequired, true);
  await as(boss, () => sql.run('UPDATE public.applications SET adverse_action_required = false WHERE id = ?', [appId]));
  assert.equal((await direct.query('SELECT adverse_action_required FROM public.applications WHERE id = $1', [appId])).rows[0].adverse_action_required, true);
  await as(boss, () => applications.markAdverseActionSent(appId));
  await rejects(as(ana, () => sql.run("UPDATE public.applications SET status = 'withdrawn' WHERE id = ?", [appId])), /Only management/);
});

console.log(`\n${passed} application/profile/review checks passed`);
await direct.end();
process.exit(0);
