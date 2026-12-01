// Contractor escrow: ABAC isolation (landlord / GC / sub / inspector / other org) and the money invariants,
// run through lib/core/escrow.js exactly as the app does (pg driver, RLS as each user).
//   supabase/tests/run.sh
import assert from 'node:assert/strict';
import pg from 'pg';

const escrow = await import('@/lib/core/escrow');
const { withUser, sql } = await import('@/lib/server/pg');

const direct = new pg.Client({ connectionString: process.env.DATABASE_URL });
await direct.connect();

let passed = 0;
async function step(name, work) {
  await work();
  passed += 1;
  console.log(`  ok  ${name}`);
}
const rejects = async (promise, pattern) =>
  assert.rejects(promise, (error) => {
    assert.match(String(error.message), pattern);
    return true;
  });

async function makeUser(email, username) {
  const { rows } = await direct.query(
    `INSERT INTO auth.users (email, email_confirmed_at, raw_user_meta_data) VALUES ($1, now(), $2) RETURNING id`,
    [email, JSON.stringify({ username })]
  );
  return { sub: rows[0].id, email, role: 'authenticated' };
}
const as = (claims, work) => withUser(claims, work);

const landlord = await makeUser('esc-landlord@example.test', 'Escrow Landlord');
const gcUser = await makeUser('esc-gc@example.test', 'GC Person');
const subUser = await makeUser('esc-sub@example.test', 'Sub Person');
const otherGcUser = await makeUser('esc-gc2@example.test', 'Other GC');
const inspectorUser = await makeUser('esc-inspector@example.test', 'Inspector');
const otherOrgAdmin = await makeUser('esc-other@example.test', 'Other Org');
const orgE = (await direct.query("INSERT INTO public.organizations (name, slug) VALUES ('Escrow Org', 'escrow-org') RETURNING id")).rows[0].id;
const orgF = (await direct.query("INSERT INTO public.organizations (name, slug) VALUES ('Other Org', 'other-org') RETURNING id")).rows[0].id;
await direct.query("INSERT INTO public.memberships (org_id, user_id, role) VALUES ($1, $2, 'admin'), ($3, $4, 'admin')", [
  orgE, landlord.sub, orgF, otherOrgAdmin.sub,
]);
const propertyId = (await direct.query(
  `INSERT INTO public.properties (org_id, owner, name, type, beds, baths, square_feet, street, city, state)
   VALUES ($1, $2, 'Escrow House', 'House', 3, 2, 1400, '1 Escrow St', 'St. Louis', 'MO') RETURNING id`,
  [orgE, landlord.sub]
)).rows[0].id;
// A tenant record in the same org that contractors must never see.
await direct.query("INSERT INTO public.tenants (org_id, first_name, last_name, email) VALUES ($1, 'Private', 'Tenant', 'pt@example.test')", [orgE]);

let gcId, subId, otherGcId, inspectorId, projectId, milestones;

await step('escrow: landlord invites contractors; sign-in links accounts as contractor members', async () => {
  gcId = (await as(landlord, () => escrow.inviteContractor({ companyName: 'Sample GC Co', email: 'esc-gc@example.test', trade: 'general' }))).id;
  otherGcId = (await as(landlord, () => escrow.inviteContractor({ companyName: 'Other GC Co', email: 'esc-gc2@example.test' }))).id;
  inspectorId = (await as(landlord, () => escrow.inviteContractor({ companyName: 'Sample Inspections', email: 'esc-inspector@example.test', trade: 'inspection' }))).id;
  for (const u of [gcUser, otherGcUser, inspectorUser]) await direct.query('SELECT private.link_contractor_accounts($1)', [u.sub]);
  const roles = (await direct.query('SELECT role FROM public.memberships WHERE org_id = $1 ORDER BY role', [orgE])).rows.map((r) => r.role);
  assert.deepEqual(roles, ['admin', 'contractor', 'contractor', 'inspector']);
  // The GC brings its own sub; the sub links at sign-in too.
  subId = (await as(gcUser, () => escrow.addSubcontractor({ companyName: 'Sample Electric', email: 'esc-sub@example.test', trade: 'electrical' }))).id;
  await direct.query('SELECT private.link_contractor_accounts($1)', [subUser.sub]);
  const sub = (await direct.query('SELECT kind, parent_id, org_id FROM public.contractors WHERE id = $1', [subId])).rows[0];
  assert.equal(sub.kind, 'sub');
  assert.equal(sub.parent_id, gcId);
  assert.equal(sub.org_id, orgE);
  // A contractor cannot mark its own W-9 received or attach a payout account.
  await as(gcUser, () => sql.run("UPDATE public.contractors SET w9_status = 'received', stripe_account_id = 'acct_fake', payouts_enabled = true WHERE id = ?", [gcId]));
  const gc = (await direct.query('SELECT w9_status, stripe_account_id, payouts_enabled FROM public.contractors WHERE id = $1', [gcId])).rows[0];
  assert.deepEqual([gc.w9_status, gc.stripe_account_id, gc.payouts_enabled], ['missing', null, false]);
});

await step('escrow: project with the standard schedule; activation needs milestones = contract', async () => {
  projectId = (await as(landlord, () =>
    escrow.createEscrowProject({ propertyId, title: 'Kitchen renovation', kind: 'renovation', contract: '50000', retainagePct: '10',
      gcContractorId: gcId, fundingMode: 'per_milestone', standardSchedule: 'on' })
  )).id;
  await as(gcUser, () => escrow.addProjectMember(projectId, subId, 'sub'));
  await rejects(as(gcUser, () => escrow.addProjectMember(projectId, otherGcId, 'sub')), /own subcontractors|not found/);
  await as(landlord, () => escrow.addProjectMember(projectId, inspectorId, 'inspector'));
  const detail = await as(landlord, () => escrow.getEscrowProject(projectId));
  milestones = detail.milestones;
  assert.equal(milestones.length, 5);
  assert.equal(milestones.reduce((s, m) => s + m.amount_cents, 0), 5_000_000);
  await as(landlord, () => escrow.setProjectStatus(projectId, 'active'));
  // Pass-through: $9,000 of "Rough-in" goes straight to the electrical sub.
  await as(landlord, () => escrow.setMilestoneSplit(milestones[1].id, { contractorId: subId, amount: '9000' }));
});

await step('escrow ABAC: sub sees only its scope; other GC, other org and tenants-data stay hidden', async () => {
  const subView = await withUser(subUser, () => escrow.getEscrowProject(projectId));
  assert.equal(subView.role, 'sub');
  assert.deepEqual(subView.milestones.map((m) => m.id), [milestones[1].id]);
  assert.equal(subView.changeOrders.length, 0);
  const rawSub = await as(subUser, () => sql.query('SELECT id FROM public.milestones'));
  assert.equal(rawSub.length, 1);
  assert.equal((await as(subUser, () => sql.query('SELECT * FROM public.tenants'))).length, 0);
  assert.equal((await as(subUser, () => sql.query('SELECT * FROM public.escrow_ledger'))).length, 0);
  // The sub sees the property it works on, but not the org's member directory.
  assert.equal((await as(subUser, () => sql.query('SELECT id FROM public.properties WHERE id = ?', [propertyId]))).length, 1);
  assert.equal((await as(subUser, () => sql.query('SELECT id FROM public.profiles'))).length, 1);
  // A GC that is not on the project, and another organization's admin, see nothing.
  await rejects(as(otherGcUser, () => escrow.getEscrowProject(projectId)), /Project not found/);
  assert.equal((await as(otherGcUser, () => sql.query('SELECT * FROM public.escrow_projects'))).length, 0);
  assert.equal((await as(otherGcUser, () => sql.query('SELECT * FROM public.milestones'))).length, 0);
  assert.equal((await as(otherOrgAdmin, () => sql.query('SELECT * FROM public.escrow_projects'))).length, 0);
  assert.equal((await as(otherOrgAdmin, () => sql.query('SELECT * FROM public.contractors'))).length, 0);
  const gcView = await as(gcUser, () => escrow.getEscrowProject(projectId));
  assert.equal(gcView.milestones.length, 5);
});

await step('escrow ABAC: contractors cannot move money, approve, or submit outside their scope', async () => {
  await rejects(
    as(gcUser, () => sql.run("INSERT INTO public.escrow_ledger (project_id, entry_type, debit_account, credit_account, amount_cents) VALUES (?, 'funded', 'escrow_clearing', 'owner_funding', 100)", [projectId])),
    /row-level security/
  );
  assert.equal(await as(gcUser, () => sql.run("UPDATE public.milestones SET status = 'approved' WHERE id = ?", [milestones[0].id])), 0);
  await rejects(as(gcUser, () => escrow.decideMilestone(milestones[0].id, { decision: 'approve' })), /Only the landlord/);
  await rejects(as(subUser, () => escrow.submitMilestone(milestones[0].id, {})), /Milestone not found/);
  await rejects(
    as(subUser, () => sql.run("INSERT INTO public.milestone_submissions (milestone_id, contractor_id, status) VALUES (?, ?, 'pending')", [milestones[0].id, subId])),
    /row-level security/
  );
  await rejects(as(gcUser, () => escrow.recordManualFunding(projectId, {})), /Only the landlord/);
});

await step('escrow flow: fund → submit → approve → waiver → release (net of retainage)', async () => {
  const quote = await as(landlord, () => escrow.fundingQuote(projectId));
  assert.equal(quote.amount_cents, milestones[0].amount_cents); // per-milestone funding covers the next one
  await as(landlord, () => escrow.recordManualFunding(projectId, { reference: 'Wire 1001' }));
  await as(gcUser, () => escrow.submitMilestone(milestones[0].id, { notes: 'Permits pulled' }));
  await as(landlord, () => escrow.decideMilestone(milestones[0].id, { decision: 'approve' }));
  await rejects(as(landlord, () => escrow.planMilestoneRelease(milestones[0].id)), /lien waiver/);
  await as(gcUser, () => escrow.recordLienWaiver({ projectId, milestoneId: milestones[0].id, kind: 'conditional' }));
  await as(landlord, () => escrow.releaseMilestone(milestones[0].id));
  const detail = await as(landlord, () => escrow.getEscrowProject(projectId));
  assert.equal(detail.totals.released_cents, 450_000);
  assert.equal(detail.totals.retained_cents, 50_000);
  assert.equal(detail.totals.held_cents, 0);
  assert.equal(detail.milestones[0].status, 'released');
  // The sub never sees the GC's payout rows.
  assert.equal((await as(subUser, () => sql.query('SELECT * FROM public.escrow_ledger'))).length, 0);
});

await step('escrow invariants: ledger is append-only and cannot overdraw or overpay', async () => {
  await rejects(direct.query('UPDATE public.escrow_ledger SET amount_cents = 1'), /append-only/);
  await rejects(direct.query('DELETE FROM public.escrow_ledger'), /append-only/);
  await rejects(
    as(landlord, () => sql.run("INSERT INTO public.escrow_ledger (project_id, entry_type, debit_account, credit_account, amount_cents, created_by) VALUES (?, 'refunded', 'owner_funding', 'escrow_held', 100, ?)", [projectId, landlord.sub])),
    /Insufficient escrow_held/
  );
  await rejects(
    as(landlord, () => sql.run("INSERT INTO public.escrow_ledger (project_id, milestone_id, contractor_id, entry_type, debit_account, credit_account, amount_cents, created_by) VALUES (?, ?, ?, 'released', 'contractor_payout', 'escrow_held', 100, ?)", [projectId, milestones[1].id, gcId, landlord.sub])),
    /not approved/
  );
  await rejects(as(landlord, () => sql.run("UPDATE public.milestones SET amount_cents = 1 WHERE id = ?", [milestones[0].id])), /released milestone/);
});

await step('escrow flow: dispute pauses release; change order adds scope; inspector signs off only', async () => {
  await as(landlord, () => escrow.recordManualFunding(projectId, {}));
  await rejects(as(gcUser, () => escrow.submitMilestone(milestones[1].id, {})), /photo/);
  await as(gcUser, () => escrow.submitMilestone(milestones[1].id, { photoLinks: 'https://example.test/rough-1.jpg https://example.test/rough-2.jpg' }));
  // The sub (in scope through its split) opens a dispute; the milestone is paused.
  await as(subUser, () => escrow.openDispute(milestones[1].id, { reason: 'Panel upgrade not included in the GC invoice' }));
  let detail = await as(landlord, () => escrow.getEscrowProject(projectId));
  assert.equal(detail.milestones[1].status, 'disputed');
  await rejects(as(landlord, () => escrow.decideMilestone(milestones[1].id, { decision: 'approve' })), /submitted/);
  assert.equal(await as(subUser, () => sql.run("UPDATE public.disputes SET status = 'resolved'")), 0);
  const dispute = detail.disputes[0];
  await as(gcUser, () => escrow.postDisputeMessage(dispute.id, { body: 'Agreed, adding a change order' }));
  await as(landlord, () => escrow.resolveDispute(dispute.id, { resolution: 'Split confirmed; panel via change order', outcome: 'approve' }));
  await as(gcUser, () => escrow.proposeChangeOrder(projectId, { title: '200A panel upgrade', amountDelta: '3500', daysDelta: '5' }));
  detail = await as(landlord, () => escrow.getEscrowProject(projectId));
  await as(landlord, () => escrow.decideChangeOrder(detail.changeOrders[0].id, true));
  detail = await as(landlord, () => escrow.getEscrowProject(projectId));
  assert.equal(detail.project.contract_cents, 5_350_000);
  assert.equal(detail.milestones.length, 6);
  // Inspector: may sign off, may not change amounts.
  await as(gcUser, () => escrow.submitMilestone(milestones[2].id, { photoLinks: 'https://example.test/insp.jpg', inspectionLabel: 'City permit #123 passed' }));
  await rejects(as(inspectorUser, () => sql.run('UPDATE public.milestones SET amount_cents = 1 WHERE id = ?', [milestones[2].id])), /Only the landlord/);
  await as(inspectorUser, () => escrow.decideMilestone(milestones[2].id, { decision: 'inspector_approve' }));
  const signed = (await direct.query('SELECT inspector_approved_by FROM public.milestones WHERE id = $1', [milestones[2].id])).rows[0];
  assert.equal(signed.inspector_approved_by, inspectorUser.sub);
});

await step('escrow flow: pass-through split, every milestone released, retainage at final completion', async () => {
  // Rough-in: waivers from both payees (GC net and the sub's pass-through), then release.
  await as(gcUser, () => escrow.recordLienWaiver({ projectId, milestoneId: milestones[1].id, kind: 'conditional' }));
  await rejects(as(landlord, () => escrow.releaseMilestone(milestones[1].id)), /lien waiver/);
  await as(subUser, () => escrow.recordLienWaiver({ projectId, milestoneId: milestones[1].id, kind: 'conditional' }));
  await as(landlord, () => escrow.releaseMilestone(milestones[1].id));
  const subPaid = await as(subUser, () => sql.query("SELECT amount_cents FROM public.escrow_ledger WHERE entry_type = 'released'"));
  assert.deepEqual(subPaid.map((r) => r.amount_cents), [900_000]);
  // The rest: fund, submit, approve, waiver, release.
  let detail = await as(landlord, () => escrow.getEscrowProject(projectId));
  for (const m of detail.milestones.filter((x) => x.status !== 'released')) {
    await as(landlord, () => escrow.recordManualFunding(projectId, {}));
    if (m.status === 'pending') {
      await as(gcUser, () => escrow.submitMilestone(m.id, { photoLinks: 'https://example.test/p.jpg', inspectionLabel: 'Final inspection passed' }));
    }
    await as(landlord, () => escrow.decideMilestone(m.id, { decision: 'approve' }));
    await as(gcUser, () => escrow.recordLienWaiver({ projectId, milestoneId: m.id, kind: 'conditional' }));
    await as(landlord, () => escrow.releaseMilestone(m.id));
  }
  await rejects(as(landlord, () => escrow.releaseRetainage(projectId)), /final conditional lien waiver/);
  await as(gcUser, () => escrow.recordLienWaiver({ projectId, kind: 'conditional' }));
  await as(landlord, () => escrow.releaseRetainage(projectId));
  detail = await as(landlord, () => escrow.getEscrowProject(projectId));
  assert.equal(detail.project.status, 'completed');
  assert.equal(detail.totals.held_cents, 0);
  assert.equal(detail.totals.retained_cents, 0);
  assert.equal(detail.totals.released_cents, 5_350_000);
  const portal = await as(gcUser, () => escrow.getContractorPortal());
  assert.ok(portal.payouts.length >= 6);
  assert.ok(portal.todo.some((t) => /unconditional/.test(t.title)));
});

await step('escrow + document library: evidence and lien waivers are library documents, scoped like the milestones', async () => {
  const evidence = (await direct.query(
    `SELECT e.kind, e.document_id, d.category, d.project_id, d.milestone_id, m.id AS m_id, m.project_id AS m_project
     FROM public.milestone_evidence e JOIN public.milestone_submissions s ON s.id = e.submission_id
     JOIN public.milestones m ON m.id = s.milestone_id LEFT JOIN public.documents d ON d.id = e.document_id`
  )).rows;
  assert.ok(evidence.length > 0);
  for (const e of evidence) {
    assert.ok(e.document_id, 'every evidence row links a document');
    assert.equal(String(e.project_id), String(e.m_project));
    assert.equal(String(e.milestone_id), String(e.m_id));
  }
  const waivers = (await direct.query(
    'SELECT w.document_id, d.category FROM public.lien_waivers w LEFT JOIN public.documents d ON d.id = w.document_id'
  )).rows;
  assert.ok(waivers.length > 0 && waivers.every((w) => w.document_id && w.category === 'lien_waiver'));
  // The sub sees library documents only on milestones in its scope; the GC sees the whole project.
  const subDocs = await as(subUser, () => sql.query('SELECT milestone_id FROM public.documents WHERE project_id = ?', [projectId]));
  const gcDocs = await as(gcUser, () => sql.query('SELECT milestone_id FROM public.documents WHERE project_id = ?', [projectId]));
  assert.ok(subDocs.length > 0 && subDocs.length < gcDocs.length);
  assert.ok(subDocs.every((d) => String(d.milestone_id) === String(milestones[1].id)));
  // A document from another project cannot be attached as evidence.
  const otherProject = (await as(landlord, () =>
    escrow.createEscrowProject({ propertyId, title: 'Other job', contract: '1000', gcContractorId: gcId })
  )).id;
  const foreign = (await direct.query(
    `INSERT INTO public.documents (org_id, owner_user_id, category, title, project_id) VALUES ($1, $2, 'other', 'Foreign', $3) RETURNING id`,
    [orgE, landlord.sub, otherProject]
  )).rows[0].id;
  await rejects(as(landlord, () => escrow.recordLienWaiver({ projectId, milestoneId: milestones[1].id, kind: 'unconditional', contractorId: gcId, documentId: foreign })), /not part of this project/);
  await rejects(
    direct.query('INSERT INTO public.lien_waivers (project_id, contractor_id, kind, through_amount_cents, signed_on, document_id) VALUES ($1, $2, $3, 1, now(), $4)', [projectId, gcId, 'conditional', foreign]),
    /not part of this project/
  );
});

await step('escrow audit: every state change is in the audit log', async () => {
  const { rows } = await direct.query(
    "SELECT DISTINCT table_name FROM public.audit_log WHERE org_id = $1 AND table_name LIKE 'public.%' ORDER BY 1",
    [orgE]
  );
  const tables = rows.map((r) => r.table_name);
  for (const t of ['contractors', 'escrow_projects', 'milestones', 'milestone_submissions', 'lien_waivers', 'disputes', 'change_orders', 'escrow_ledger']) {
    assert.ok(tables.includes(`public.${t}`), t);
  }
});

await direct.end();
console.log(`\n${passed} escrow checks passed`);
process.exit(0);
