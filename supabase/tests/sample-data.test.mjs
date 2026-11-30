// Sample data: seed renders through the app's own queries under RLS for each demo role, and the purge
// removes it completely (including the append-only ledger rows of the sample organization only).
//   supabase/tests/run.sh
import assert from 'node:assert/strict';
import pg from 'pg';

const escrow = await import('@/lib/core/escrow');
const admin = await import('@/lib/core/admin');
const { withUser, sql } = await import('@/lib/server/pg');
const direct = new pg.Client({ connectionString: process.env.DATABASE_URL });
await direct.connect();

let passed = 0;
async function step(name, work) {
  await work();
  passed += 1;
  console.log(`  ok  ${name}`);
}
const claimsFor = async (email) => {
  const { rows } = await direct.query('SELECT id FROM auth.users WHERE email = $1', [email]);
  return { sub: rows[0].id, email, role: 'authenticated' };
};

// Demo mode allows one sample organization; start from the sample-data seed rather than the demo personas'.
await direct.query('SELECT private.purge_sample_data()');
const orgId = (await direct.query('SELECT private.seed_sample_data() AS id')).rows[0].id;
assert.equal((await direct.query('SELECT private.seed_sample_data() AS id')).rows[0].id, orgId, 'seeding twice is a no-op');

await step('sample data: landlord dashboards render from the seed', async () => {
  const landlord = await claimsFor('sample.landlord@example.com');
  const overview = await withUser(landlord, () => escrow.getEscrowOverview());
  assert.equal(overview.projects.length, 3);
  assert.equal(overview.totals.funded_cents, 4_140_000);
  assert.equal(overview.awaitingReview, 1);
  assert.equal(overview.openDisputes, 1);
  const kitchen = overview.projects.find((p) => p.title === 'Sample kitchen turnover');
  const detail = await withUser(landlord, () => escrow.getEscrowProject(kitchen.id));
  assert.equal(detail.milestones[0].status, 'released');
  assert.equal(detail.milestones[1].status, 'submitted');
  assert.ok(detail.milestones[1].submissions[0].evidence.every((e) => e.document_id));
  const portfolio = await withUser(landlord, () => admin.getOverview());
  assert.ok(portfolio, 'management overview renders');
  const names = (await withUser(landlord, () => sql.query('SELECT name, street FROM public.properties WHERE org_id = ?', [orgId]))).map((p) => `${p.name} ${p.street}`);
  assert.ok(names.length === 2 && names.every((n) => /Sample/.test(n)), JSON.stringify(names));
});

await step('sample data: GC, sub and inspector logins see their scope only', async () => {
  const gc = await withUser(await claimsFor('sample.gc@example.com'), () => escrow.getContractorPortal());
  assert.deepEqual(gc.projects.map((p) => p.title), ['Sample kitchen turnover']);
  const sub = await withUser(await claimsFor('sample.sub@example.com'), () => escrow.getContractorPortal());
  assert.deepEqual(sub.projects.map((p) => p.title), ['Sample kitchen turnover']);
  assert.deepEqual(sub.milestones.map((m) => m.title), ['Rough-in complete'], 'sub sees only the milestone with its split');
  const inspector = await withUser(await claimsFor('sample.inspector@example.com'), () => escrow.getContractorPortal());
  assert.equal(inspector.projects[0].role, 'inspector');
  const tenantSees = await withUser(await claimsFor('sample.tenant.a@example.com'), () => sql.query('SELECT id FROM public.escrow_projects'));
  assert.equal(tenantSees.length, 0, 'tenants see no escrow data');
  const tenantDocs = await withUser(await claimsFor('sample.tenant.a@example.com'), () =>
    sql.query('SELECT title FROM public.documents WHERE project_id IS NOT NULL OR milestone_id IS NOT NULL'));
  assert.deepEqual(tenantDocs, [], 'contract files (invoices, waivers, evidence) are not visible to tenants of the property');
});

await step('sample data: purge removes the sample organization, its ledger and demo users, nothing else', async () => {
  const before = (await direct.query('SELECT count(*)::int AS n FROM public.organizations WHERE NOT is_sample')).rows[0].n;
  const result = (await direct.query('SELECT private.purge_sample_data() AS r')).rows[0].r;
  assert.equal(result.purged, true);
  assert.equal(result.ledger_rows, 8);
  assert.equal(result.demo_users, 5);
  assert.equal((await direct.query('SELECT count(*)::int AS n FROM public.organizations')).rows[0].n, before);
  assert.equal((await direct.query("SELECT count(*)::int AS n FROM auth.users WHERE email LIKE 'sample.%@example.com'")).rows[0].n, 0);
  // The ledger is still append-only for everyone else.
  const other = (await direct.query('SELECT id FROM public.escrow_ledger LIMIT 1')).rows[0];
  if (other) await assert.rejects(direct.query('DELETE FROM public.escrow_ledger WHERE id = $1', [other.id]), /append-only/);
  await assert.rejects(direct.query("SELECT set_config('app.purge_sample', 'on', false); DELETE FROM public.escrow_ledger"), /append-only/);
  assert.equal((await direct.query('SELECT private.purge_sample_data() AS r')).rows[0].r.purged, false);
});

await direct.end();
console.log(`\n${passed} sample-data checks passed`);
process.exit(0);
