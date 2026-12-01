// Demo mode × renter/buyer/seller tools: reset_demo_data() seeds labeled sample rows for renter transparency,
// off-market/DIY seller tools and the all-in cost inputs in the single sample org, the demo personas see them
// through the app's own queries under RLS, and a second reset replaces rather than duplicates them.
//   supabase/tests/run.sh
import assert from 'node:assert/strict';
import pg from 'pg';

const transparency = await import('@/lib/core/transparency');
const offmarket = await import('@/lib/core/offmarket');
const costmap = await import('@/lib/core/costmap');
const { withUser, sql } = await import('@/lib/server/pg');
const direct = new pg.Client({ connectionString: process.env.DATABASE_URL });
await direct.connect();

let passed = 0;
async function step(name, work) {
  await work();
  passed += 1;
  console.log(`  ok  ${name}`);
}

await direct.query('SELECT private.purge_sample_data()');
const result = (await direct.query('SELECT public.reset_demo_data() AS r')).rows[0].r;
assert.equal(result.ok, true);
const orgId = result.org_id;
const claims = async (email) => {
  const { rows } = await direct.query('SELECT id FROM auth.users WHERE lower(email) = $1', [email]);
  return { sub: rows[0].id, email, role: 'authenticated' };
};
const morgan = await claims('landlord@demo.timelesscarat.example');
const jordan = await claims('tenant@demo.timelesscarat.example');
const casey = await claims('contractor@demo.timelesscarat.example');
const as = (c, work) => withUser(c, work, { orgId });
const count = async (table) =>
  Number((await direct.query(`SELECT count(*) AS n FROM public.${table} WHERE is_sample AND org_id = $1`, [orgId])).rows[0].n);

await step('demo reset: new feature rows are seeded in the sample org and labeled is_sample', async () => {
  for (const table of ['listing_fees', 'deposit_ledger', 'lease_scans', 'entity_property_links', 'offmarket_listings',
    'offmarket_seeker_criteria', 'offmarket_matches', 'net_sheet_scenarios', 'property_cost_inputs']) {
    assert.ok((await count(table)) > 0, `${table} seeded`);
  }
  const { rows } = await direct.query('SELECT count(*) AS n FROM public.organizations WHERE is_sample');
  assert.equal(Number(rows[0].n), 1, 'still a single sample org');
});

await step('demo reset: Jordan (tenant) sees the lease scan, fees and deposit ledger for the home', async () => {
  const scans = await as(jordan, () => transparency.listLeaseScans());
  assert.equal(scans.length, 1);
  const scan = await as(jordan, () => transparency.getLeaseScan(scans[0].id));
  assert.ok(scan.flags.length >= 3);
  const ledger = await as(jordan, () => transparency.listDepositLedger({}));
  assert.ok(ledger.length >= 1, 'tenant sees own deposit ledger');
  const fees = await as(jordan, () => sql.query('SELECT name FROM public.listing_fees WHERE org_id = ?', [orgId]));
  assert.ok(fees.length >= 5);
  const caseyScans = await as(casey, () => transparency.listLeaseScans());
  assert.equal(caseyScans.length, 0, "Casey cannot read Jordan's lease scan");
});

await step('demo reset: Morgan owns the off-market listings and net sheet; Jordan has the match', async () => {
  const mine = await as(morgan, () => offmarket.listMyListings());
  assert.equal(mine.length, 2);
  const sheets = await as(morgan, () => offmarket.listScenarios());
  assert.equal(sheets.length, 1);
  const criteria = await as(jordan, () => offmarket.listMyCriteria());
  assert.equal(criteria.length, 1);
  const matches = await as(jordan, () => offmarket.listMyMatches());
  assert.equal(matches.length, 1);
  const caseyListings = await as(casey, () => offmarket.listMyListings());
  assert.equal(caseyListings.length, 0);
});

await step('demo reset: all-in cost inputs render for the tenant building', async () => {
  const { rows } = await direct.query('SELECT property_id FROM public.property_cost_inputs WHERE org_id = $1', [orgId]);
  const inputs = await as(morgan, () => costmap.getCostInputs(rows[0].property_id));
  assert.equal(inputs?.listing_price_cents ?? inputs?.listingPriceCents, 28500000);
});

await step('demo reset: a second reset replaces the rows instead of duplicating them', async () => {
  const before = await count('listing_fees');
  const again = (await direct.query('SELECT public.reset_demo_data() AS r')).rows[0].r;
  assert.equal(again.ok, true);
  assert.equal(again.org_id, orgId);
  assert.equal(await count('listing_fees'), before);
  assert.equal(await count('offmarket_listings'), 2);
  assert.equal(await count('lease_scans'), 1);
});

await direct.end();
console.log(`\n${passed} demo renter/buyer/seller checks passed`);
process.exit(0);
