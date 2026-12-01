// RLS checks for property market-data caches and lease renewal alerts.
import assert from 'node:assert/strict';
import pg from 'pg';

const data = await import('@/lib/core/data');
const { withUser, withService, sql } = await import('@/lib/server/pg');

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
let passed = 0;
async function step(name, work) {
  await work();
  passed += 1;
  console.log(`  ok  ${name}`);
}

const boss = await makeUser('pd-boss@example.test', 'PdBoss');
const host = await makeUser('pd-host@example.test', 'PdHost');
const renter = await makeUser('pd-renter@example.test', 'PdRenter');
const outsider = await makeUser('pd-out@example.test', 'PdOut');
const orgA = (await direct.query("INSERT INTO public.organizations (name, slug) VALUES ('PD Org A', 'pd-org-a') RETURNING id")).rows[0].id;
const orgB = (await direct.query("INSERT INTO public.organizations (name, slug, is_demo) VALUES ('PD Org B', 'pd-org-b', true) RETURNING id")).rows[0].id;
await direct.query(
  `INSERT INTO public.memberships (org_id, user_id, role) VALUES ($1, $2, 'admin'), ($1, $3, 'landlord'), ($1, $4, 'tenant'), ($5, $6, 'admin')`,
  [orgA, boss.sub, host.sub, renter.sub, orgB, outsider.sub]
);

const propertyId = await as(host, () =>
  data.addProperty(host.sub, {
    name: 'Market Data House',
    type: 'House',
    description: 'For cache tests',
    beds: 2,
    baths: 1,
    square_feet: 1100,
    location: { street: '120 Tremont Street', city: 'Boston', state: 'MA', zipcode: '02108' },
    amenities: [],
    rates: { monthly: 2500 },
    seller_info: { name: 'Host', email: 'pd-host@example.test', phone: '' },
    images: ['https://example.test/a.jpg'],
  })
);
const unit = await as(host, () => sql.one('SELECT id FROM units WHERE property_id = ?', [propertyId]));
const tenant = await as(boss, () =>
  sql.one(
    `INSERT INTO tenants (first_name, last_name, email, user_id) VALUES ('Pat', 'Renter', 'pd-renter@example.test', ?) RETURNING id`,
    [renter.sub]
  )
);
const end = new Date();
end.setDate(end.getDate() + 30);
const endDate = end.toISOString().slice(0, 10);
const startDate = new Date();
startDate.setMonth(startDate.getMonth() - 6);
const lease = await as(boss, () =>
  sql.one(
    `INSERT INTO leases (unit_id, tenant_id, start_date, end_date, rent_cents, deposit_cents, status)
     VALUES (?, ?, ?, ?, 250000, 250000, 'active') RETURNING id`,
    [unit.id, tenant.id, startDate.toISOString().slice(0, 10), endDate]
  )
);

await step('manager can cache a RentCast payload for a managed property', async () => {
  const row = await as(host, () =>
    sql.one(
      `INSERT INTO property_data_cache (property_id, provider, cache_key, payload, is_sample)
       VALUES (?, 'rentcast_rent', 'test-key-rent', '{"rent": 3000}'::jsonb, false)
       RETURNING id, org_id, is_sample`,
      [propertyId]
    )
  );
  assert.equal(row.org_id, orgA);
  assert.equal(row.is_sample, false);
  const mine = await as(host, () => sql.query('SELECT provider FROM property_data_cache WHERE property_id = ?', [propertyId]));
  assert.ok(mine.some((r) => r.provider === 'rentcast_rent'));
});

await step('sample payloads are rejected for a non-demo organization', async () => {
  await assert.rejects(
    as(host, () =>
      sql.run(
        `INSERT INTO property_data_cache (property_id, provider, cache_key, payload, is_sample)
         VALUES (?, 'walkscore', 'test-key-sample', '{"walkscore": 90}'::jsonb, true)`,
        [propertyId]
      )
    ),
    /demo organization|row-level security|42501/i
  );
});

await step('another organization cannot read RentCast cache', async () => {
  const rows = await as(outsider, () => sql.query('SELECT * FROM property_data_cache WHERE property_id = ?', [propertyId]));
  assert.equal(rows.length, 0);
});

await withService(async () => {
  await sql.run(
    `INSERT INTO property_data_cache (org_id, property_id, provider, cache_key, payload, is_sample)
     VALUES (?, ?, 'walkscore', 'test-key-walk', '{"walkscore": 88, "logo_url": "https://cdn.walk.sc/images/api-logo.png"}'::jsonb, false)`,
    [orgA, propertyId]
  );
  await sql.run(
    `INSERT INTO property_data_cache (org_id, property_id, provider, cache_key, payload, is_sample)
     VALUES (?, ?, 'hud_fmr', 'zip:02108', '{"rents":{"twoBedroom": 2600}}'::jsonb, false)`,
    [orgA, propertyId]
  );
});

await step('anonymous visitors can read Walk Score and HUD FMR on a published listing, not RentCast', async () => {
  const publicRows = await withUser(null, () =>
    sql.query('SELECT provider FROM property_data_cache WHERE property_id = ? ORDER BY provider', [propertyId])
  );
  const providers = publicRows.map((r) => r.provider);
  assert.ok(providers.includes('walkscore'));
  assert.ok(providers.includes('hud_fmr'));
  assert.ok(!providers.includes('rentcast_rent'));
});

const alertId = (
  await withService(() =>
    sql.one(
      `INSERT INTO lease_renewal_alerts
         (org_id, lease_id, unit_id, property_id, window_end, current_rent_cents, suggested_rent_cents, hud_fmr_cents, suggestion_note, status)
       VALUES (?, ?, ?, ?, ?, 250000, 300000, 260000, 'Test suggestion', 'pending')
       RETURNING id`,
      [orgA, lease.id, unit.id, propertyId, endDate]
    )
  )
).id;

await step('landlords can read renewal alerts; tenants and other orgs cannot', async () => {
  const hostRows = await as(host, () => sql.query('SELECT id, suggested_rent_cents FROM lease_renewal_alerts WHERE id = ?', [alertId]));
  assert.equal(hostRows.length, 1);
  assert.equal(hostRows[0].suggested_rent_cents, 300000);
  const tenantRows = await as(renter, () => sql.query('SELECT id FROM lease_renewal_alerts WHERE id = ?', [alertId]));
  assert.equal(tenantRows.length, 0);
  const outRows = await as(outsider, () => sql.query('SELECT id FROM lease_renewal_alerts WHERE id = ?', [alertId]));
  assert.equal(outRows.length, 0);
});

await step('a landlord can approve a pending alert but cannot change the suggested rent', async () => {
  await assert.rejects(
    as(host, () => sql.run('UPDATE lease_renewal_alerts SET suggested_rent_cents = 1 WHERE id = ?', [alertId])),
    /cannot be edited|row-level security|42501/i
  );
  const updated = await as(host, () =>
    sql.one("UPDATE lease_renewal_alerts SET status = 'approved' WHERE id = ? RETURNING status, approved_by", [alertId])
  );
  assert.equal(updated.status, 'approved');
  assert.equal(updated.approved_by, host.sub);
});


await step('a demo organization may store a labeled sample payload', async () => {
  const demoProperty = await as(outsider, () =>
    data.addProperty(outsider.sub, {
      name: 'Demo Cache House',
      type: 'House',
      description: 'Demo',
      beds: 2,
      baths: 2,
      square_feet: 1000,
      location: { street: '120 Tremont Street', city: 'Boston', state: 'MA', zipcode: '02108' },
      amenities: [],
      rates: { monthly: 3000 },
      seller_info: { name: 'Out', email: 'pd-out@example.test', phone: '' },
      images: ['https://example.test/d.jpg'],
    })
  );
  const row = await as(outsider, () =>
    sql.one(
      `INSERT INTO property_data_cache (property_id, provider, cache_key, payload, is_sample)
       VALUES (?, 'walkscore', 'demo-sample-walk', '{"sample": true, "disclaimer": "Sample data for the Timeless Carat demo.", "walkscore": 98}'::jsonb, true)
       RETURNING is_sample`,
      [demoProperty]
    )
  );
  assert.equal(row.is_sample, true);
});

await step('usage and shared cache are not readable as an authenticated user; monthly caps work', async () => {
  await assert.rejects(as(host, () => sql.query('SELECT * FROM private.property_data_usage')), /permission denied|does not exist/i);
  await assert.rejects(as(host, () => sql.query('SELECT * FROM private.property_data_shared_cache')), /permission denied|does not exist/i);
  const first = await withService(() => sql.one("SELECT private.reserve_property_data_call('test-provider', 2) AS ok"));
  const second = await withService(() => sql.one("SELECT private.reserve_property_data_call('test-provider', 2) AS ok"));
  const third = await withService(() => sql.one("SELECT private.reserve_property_data_call('test-provider', 2) AS ok"));
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  assert.equal(third.ok, false);
});

await step('org_id cannot be reassigned and new tables force row level security', async () => {
  await assert.rejects(
    as(host, () => sql.run("UPDATE property_data_cache SET org_id = ? WHERE cache_key = 'test-key-rent'", [orgB])),
    /cannot change|42501|row-level security/i
  );
  const { rows } = await direct.query(
    `SELECT c.relname, c.relforcerowsecurity
     FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname IN ('public', 'private')
       AND c.relname IN ('property_data_cache', 'lease_renewal_alerts', 'property_data_shared_cache', 'property_data_usage')
     ORDER BY 1`
  );
  assert.equal(rows.length, 4);
  for (const row of rows) assert.equal(row.relforcerowsecurity, true, row.relname);
});

await step('cache and renewal writes are recorded in the audit log', async () => {
  const { rows } = await direct.query(
    `SELECT table_name, action FROM public.audit_log
     WHERE table_name IN ('public.property_data_cache', 'public.lease_renewal_alerts')`
  );
  assert.ok(rows.some((row) => row.table_name === 'public.property_data_cache' && row.action === 'INSERT'));
  assert.ok(rows.some((row) => row.table_name === 'public.lease_renewal_alerts' && row.action === 'INSERT'));
  assert.ok(rows.some((row) => row.table_name === 'public.lease_renewal_alerts' && row.action === 'UPDATE'));
});

await step('suggestRenewalRate uses live figures only and never invents a number', async () => {
  const { suggestRenewalRate } = await import('@/lib/property-data/renewals.js');
  const both = suggestRenewalRate({
    currentRentCents: 190000,
    rentcast: { rent: 2000, rentLow: 1800, rentHigh: 2200 },
    fmr: { fmrForBeds: 1800, year: '2026' },
  });
  assert.equal(both.suggestedRentCents, 200000);
  assert.match(both.suggestionNote, /RentCast/);
  assert.match(both.suggestionNote, /HUD Fair Market Rent/);
  const onlyHud = suggestRenewalRate({ fmr: { fmrForBeds: 1500 } });
  assert.equal(onlyHud.suggestedRentCents, 150000);
  const none = suggestRenewalRate({});
  assert.equal(none.suggestedRentCents, null);
  assert.equal(none.status, 'insufficient_data');
});

await direct.end();
console.log(`\n${passed} property-data checks passed`);
process.exit(0);
