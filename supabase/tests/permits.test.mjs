// RLS checks for the permit/zoning shared cache.
import assert from 'node:assert/strict';
import pg from 'pg';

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

const host = await makeUser('permits-host@example.test', 'PermitsHost');

await step('permit_activity_cache exists and forces row level security', async () => {
  const { rows } = await direct.query(
    `SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
     FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'private' AND c.relname = 'permit_activity_cache'`
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].relrowsecurity, true);
  assert.equal(rows[0].relforcerowsecurity, true);
});

await step('authenticated users cannot read or write the permit cache', async () => {
  await assert.rejects(as(host, () => sql.query('SELECT * FROM private.permit_activity_cache')), /permission denied|does not exist/i);
  await assert.rejects(
    as(host, () =>
      sql.run(
        `INSERT INTO private.permit_activity_cache (cache_key, source, payload, expires_at)
         VALUES ('x', 'test', '{}'::jsonb, now() + interval '1 hour')`
      )
    ),
    /permission denied|does not exist/i
  );
});

await step('service role can write and read the permit cache', async () => {
  await withService(() =>
    sql.run(
      `INSERT INTO private.permit_activity_cache (cache_key, source, payload, source_name, expires_at)
       VALUES ('stl-city-permits:test', 'stl-city-permits', '{"available":true}'::jsonb, 'City of St. Louis building permits', now() + interval '1 day')`
    )
  );
  const row = await withService(() => sql.one("SELECT cache_key, source FROM private.permit_activity_cache WHERE cache_key = 'stl-city-permits:test'"));
  assert.equal(row.source, 'stl-city-permits');
});

await step('jurisdictionsFor maps City, County and St. Charles correctly', async () => {
  const { jurisdictionsFor } = await import('@/lib/permits/jurisdictions.js');
  assert.equal(jurisdictionsFor({ countyFips: '29510' }).inStlCity, true);
  assert.equal(jurisdictionsFor({ countyFips: '29189' }).inStlCounty, true);
  assert.equal(jurisdictionsFor({ countyFips: '29183' }).inStCharles, true);
  assert.equal(jurisdictionsFor({ city: 'St. Louis', state: 'MO' }).inStlCity, true);
  assert.equal(jurisdictionsFor({ countyFips: '29510' }).inStlCounty, false);
});

await direct.end();
console.log(`${passed} permit cache checks passed`);
