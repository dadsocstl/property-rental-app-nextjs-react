import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { projectPropertyTax, firstReassessmentYear, taxFromAssessedAndLevy } from '@/lib/costmap/tax.js';
import { buildAllInCost, mortgagePrincipalAndInterest, roofReserve } from '@/lib/costmap/calculator.js';
import * as costmap from '@/lib/core/costmap';
import * as data from '@/lib/core/data';
import { FALLBACK_RULES, FALLBACK_LEVIES } from '@/lib/costmap/reference-fallback.js';
import { sampleLayers } from '@/lib/costmap/samples.js';
import { cached } from '@/lib/costmap/cache.js';
import { normalizeInputs } from '@/lib/core/costmap';
import { withUser, sql } from '@/lib/server/pg';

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

const mo = FALLBACK_RULES.MO;
const ca = FALLBACK_RULES.CA;
const fl = FALLBACK_RULES.FL;
const cityLevy = FALLBACK_LEVIES['29510'];

console.log('cost-neighborhood tests');

await step('Missouri even-year purchase: first reassessment is the next odd year (year 2)', () => {
  assert.equal(firstReassessmentYear(mo, 2026), 2027);
  const result = projectPropertyTax({
    rule: mo,
    levyRatePer100: cityLevy.rate_per_100,
    levyIsCompleteBillRate: true,
    levySource: 'official',
    purchasePriceCents: 32_500_000,
    currentAssessedCents: 4_820_000,
    currentAnnualTaxCents: 394_500,
    closingDate: '2026-06-15',
  });
  assert.equal(result.available, true);
  assert.equal(result.first_reassessment_year, 2027);
  assert.equal(result.year1.annual_cents, 394_500);
  assert.equal(result.year1.is_estimate, false);
  assert.equal(result.year2.is_estimate, true);
  // Estimated assessed = 32500000 * 0.19 = 6,175,000; tax = 6175000 * 8.1867 / 100
  const expected = taxFromAssessedAndLevy(Math.round(32_500_000 * 0.19), 8.1867);
  assert.equal(result.first_reassessment.annual_cents, expected);
  assert.equal(result.rule.sale_resets_assessment, false);
  assert.ok(result.annual_increase_cents > 0);
});

await step('Missouri odd-year purchase: year 2 stays at year-1 tax; first reassessment is year 3', () => {
  const result = projectPropertyTax({
    rule: mo,
    levyRatePer100: cityLevy.rate_per_100,
    levyIsCompleteBillRate: true,
    levySource: 'official',
    purchasePriceCents: 32_500_000,
    currentAssessedCents: 4_820_000,
    currentAnnualTaxCents: 394_500,
    closingDate: '2027-03-01',
  });
  assert.equal(result.first_reassessment_year, 2029);
  assert.equal(result.year2.annual_cents, 394_500);
  assert.match(result.year2.method, /2029/);
  assert.equal(result.first_reassessment.year, 2029);
});

await step('California sale resets assessed value; year-2 uses purchase price when a levy is supplied', () => {
  const result = projectPropertyTax({
    rule: ca,
    levyRatePer100: 1.1,
    levyIsCompleteBillRate: true,
    levySource: 'user',
    purchasePriceCents: 80_000_000,
    currentAssessedCents: 20_000_000,
    currentAnnualTaxCents: 220_000,
    closingDate: '2026-05-01',
  });
  assert.equal(result.rule.sale_resets_assessment, true);
  assert.equal(result.first_reassessment_year, 2027);
  assert.equal(result.year1.annual_cents, 220_000);
  assert.equal(result.first_reassessment.estimated_assessed_cents, 80_000_000);
  assert.equal(result.first_reassessment.annual_cents, taxFromAssessedAndLevy(80_000_000, 1.1));
});

await step('Florida sale also resets; missing current tax and assessed value blocks year-1', () => {
  const result = projectPropertyTax({
    rule: fl,
    levyRatePer100: 2,
    levyIsCompleteBillRate: true,
    levySource: 'user',
    purchasePriceCents: 50_000_000,
    closingDate: '2026-08-01',
  });
  assert.equal(result.rule.sale_resets_assessment, true);
  assert.equal(result.year1, null);
  assert.ok(result.first_reassessment.annual_cents);
});

await step('a county placeholder levy with rate 0 and is_complete_bill_rate false is not used', () => {
  const result = projectPropertyTax({
    rule: mo,
    levyRatePer100: 0,
    levyIsCompleteBillRate: false,
    purchasePriceCents: 32_500_000,
    currentAssessedCents: 4_820_000,
  });
  assert.equal(result.available, false);
  assert.match(result.reason, /need a current tax bill|not available/i);
});

await step('mortgage principal and interest is labeled an estimate and matches the amortization formula', () => {
  const result = mortgagePrincipalAndInterest({
    purchasePriceCents: 32_500_000,
    downPaymentCents: 6_500_000,
    annualRatePercent: 6.5,
    termYears: 30,
  });
  assert.equal(result.available, true);
  assert.equal(result.is_estimate, true);
  assert.equal(result.loan_cents, 26_000_000);
  // P=260000, r=0.065/12, n=360
  const r = 0.065 / 12;
  const expected = (260_000 * (r * (1 + r) ** 360)) / ((1 + r) ** 360 - 1);
  assert.equal(result.monthly_cents, Math.round(expected * 100));
});

await step('roof reserve is not invented when replacement cost is missing', () => {
  const result = roofReserve({ roofYear: 2016, replacementCostCents: null, asOf: new Date('2026-11-30') });
  assert.equal(result.available, false);
  assert.equal(result.roof_age_years, 10);
  assert.match(result.reason, /Replacement cost not provided/);
});

await step('buyer calculator includes tax; renter variant omits tax and mortgage', () => {
  const buyer = buildAllInCost({
    mode: 'buyer',
    rule: mo,
    levy: cityLevy,
    inputs: {
      listing_price_cents: 32_500_000,
      current_assessed_value_cents: 4_820_000,
      current_annual_tax_cents: 394_500,
      insurance_quote_annual_cents: 180_000,
      electric_monthly_override_cents: 12_000,
      hoa_dues_monthly_cents: 12_500,
    },
    mortgageInput: { purchasePriceCents: 32_500_000, downPaymentCents: 6_500_000, annualRatePercent: 6.5, termYears: 30, closingDate: '2026-06-15' },
  });
  const renter = buildAllInCost({
    mode: 'renter',
    rule: mo,
    inputs: { insurance_quote_annual_cents: 17_300 },
    rentMonthlyCents: 185_000,
  });
  assert.ok(buyer.lines.find((l) => l.id === 'mortgage').available);
  assert.ok(buyer.lines.find((l) => l.id === 'property_tax').available);
  assert.equal(renter.lines.find((l) => l.id === 'mortgage'), undefined);
  assert.equal(renter.lines.find((l) => l.id === 'property_tax').available, false);
  assert.ok(renter.lines.find((l) => l.id === 'rent').available);
  assert.equal(buyer.lines.find((l) => l.id === 'insurance').is_override, true);
});

await step('homeowners insurance quotes do not replace the renter HO-4 average', async () => {
  const result = await costmap.composePropertyCost({
    property: { id: 'insurance-sample', rates: { monthly: 1850 } },
    inputs: { insurance_quote_annual_cents: 180_000 },
    insuranceAverage: {
      policy_form: 'HO-3',
      average_annual_premium_cents: 150_000,
      ho4: { policy_form: 'HO-4', average_annual_premium_cents: 17_300 },
    },
    skipLayers: true,
  });
  const buyerInsurance = result.buyer.lines.find((line) => line.id === 'insurance');
  const renterInsurance = result.renter.lines.find((line) => line.id === 'insurance');
  assert.equal(buyerInsurance.annual_cents, 180_000);
  assert.equal(renterInsurance.annual_cents, 17_300);
  assert.equal(renterInsurance.is_override, false);
});

await step('sample neighborhood data matches live layer shapes', () => {
  const layers = sampleLayers();
  assert.ok(Object.values(layers.hazards.ratings).every((rating) => rating.label && rating.available));
  assert.equal(layers.crossings.count, layers.crossings.features.length);
  assert.equal(layers.facilities.count, layers.facilities.features.length);
});

await step('unavailable neighborhood lookups are not cached', async () => {
  const source = `test-negative-${randomUUID()}`;
  let calls = 0;
  for (let index = 0; index < 2; index += 1) {
    await cached(source, 'fixture', 86_400, async () => {
      calls += 1;
      return { available: false, reason: 'provider unavailable' };
    });
  }
  assert.equal(calls, 2);
});

// --- RLS / schema ---
const boss = await makeUser('cost-boss@example.test', 'CostBoss');
const host = await makeUser('cost-host@example.test', 'CostHost');
const stranger = await makeUser('cost-stranger@example.test', 'CostStranger');
const otherBoss = await makeUser('cost-other@example.test', 'CostOther');
const orgA = (await direct.query("INSERT INTO public.organizations (name, slug) VALUES ('Cost Org A', 'cost-org-a') RETURNING id")).rows[0].id;
const orgB = (await direct.query("INSERT INTO public.organizations (name, slug) VALUES ('Cost Org B', 'cost-org-b') RETURNING id")).rows[0].id;
await direct.query(
  `INSERT INTO public.memberships (org_id, user_id, role) VALUES ($1, $2, 'admin'), ($1, $3, 'landlord'), ($4, $5, 'admin')`,
  [orgA, boss.sub, host.sub, orgB, otherBoss.sub]
);

let propertyId;

await step('forced RLS is on for the new public tables', async () => {
  const { rows } = await direct.query(
    `SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
     FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relname IN
       ('property_tax_state_rules', 'county_levy_rates', 'insurance_premium_averages',
        'utility_average_costs', 'property_cost_inputs', 'property_hoa_documents')
     ORDER BY c.relname`
  );
  assert.equal(rows.length, 6);
  for (const row of rows) {
    assert.equal(row.relrowsecurity, true, row.relname);
    assert.equal(row.relforcerowsecurity, true, row.relname);
  }
  const cache = await direct.query(
    `SELECT c.relrowsecurity, c.relforcerowsecurity
     FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'private' AND c.relname = 'costmap_cache'`
  );
  assert.equal(cache.rows[0].relrowsecurity, true);
  assert.equal(cache.rows[0].relforcerowsecurity, true);
});

await step('anonymous visitors can read official reference tables, including the Missouri rule and City levy', async () => {
  const rule = await as(null, () => costmap.getTaxRule('MO'));
  assert.equal(rule.sale_resets_assessment, false);
  assert.equal(Number(rule.residential_assessment_ratio), 0.19);
  const electric = await as(null, () => costmap.getUtilityAverage('MO', 'electric'));
  assert.equal(electric.average_monthly_cents, 12918);
  assert.match(electric.source_url, /eia\.gov/);
  const ho3 = await as(null, () => costmap.getInsuranceAverage('MO', 'HO-3'));
  assert.equal(ho3.average_annual_premium_cents, 158900);
  const levy = await as(null, () => costmap.getCompleteLevy({ state: 'MO', countyFips: '29510' }));
  assert.equal(Number(levy.rate_per_100), 8.1867);
  assert.equal(levy.is_complete_bill_rate, true);
  const county = await as(null, () => costmap.getCompleteLevy({ state: 'MO', countyFips: '29189' }));
  assert.equal(county, null);
});

await step('managers can store cost inputs on their listing; other organizations cannot', async () => {
  propertyId = await as(host, () =>
    data.addProperty(host.sub, {
      name: 'CWE Sample House', type: 'House', description: 'A test listing', beds: 3, baths: 2, square_feet: 1600,
      location: { street: '1 Lindell', city: 'St. Louis', state: 'MO', zipcode: '63108' },
      amenities: [], rates: { monthly: 1850 }, seller_info: { name: 'Host', email: 'cost-host@example.test', phone: '' },
      images: ['https://example.test/a.jpg'],
    })
  );
  const saved = await as(host, () =>
    costmap.upsertCostInputs(propertyId, {
      listing_price: 325000,
      current_assessed_value: 48200,
      current_annual_tax: 3945,
      current_tax_year: 2025,
      county_fips: '29510',
      county_name: 'St. Louis City',
      latitude: 38.6443,
      longitude: -90.2615,
      census_tract: '29510112700',
      hoa_dues_monthly: 125,
      hoa_rental_cap: 'Sample cap for tests',
    })
  );
  assert.equal(saved.listing_price_cents, 32_500_000);
  assert.equal(saved.hoa_dues_monthly_cents, 12_500);
  assert.equal(saved.current_tax_year, 2025);
  assert.equal(Number(saved.latitude), 38.6443);
  assert.equal(Number(saved.longitude), -90.2615);
  assert.equal(saved.census_tract, '29510112700');
  const updated = await as(host, () =>
    costmap.upsertCostInputs(propertyId, {
      listing_price: 325000,
      current_assessed_value: 48200,
      current_annual_tax: 3945,
      current_tax_year: saved.current_tax_year,
      county_fips: saved.county_fips,
      county_name: saved.county_name,
      latitude: saved.latitude,
      longitude: saved.longitude,
      census_tract: saved.census_tract,
      hoa_dues_monthly: 0,
    })
  );
  assert.equal(updated.current_tax_year, 2025);
  assert.equal(Number(updated.latitude), 38.6443);
  assert.equal(Number(updated.longitude), -90.2615);
  assert.equal(updated.census_tract, '29510112700');
  assert.equal(updated.hoa_dues_monthly_cents, 0);
  assert.equal(normalizeInputs({ electric_monthly: null }).electric_monthly_override_cents, null);
  assert.equal(normalizeInputs({ electric_monthly: 0 }).electric_monthly_override_cents, 0);
  const published = await as(null, () => costmap.getCostInputs(propertyId));
  assert.equal(published.current_annual_tax_cents, 394_500);
  const other = await as(otherBoss, () =>
    sql.run('UPDATE public.property_cost_inputs SET hoa_notes = ? WHERE property_id = ?', ['hacked', propertyId])
  );
  assert.equal(other, 0);
  await rejects(
    as(stranger, () => costmap.upsertCostInputs(propertyId, { hoa_notes: 'nope' })),
    /not found|do not have access|permission|row-level security|does not belong to your organization|No organization/i
  );
});

await step('a signed-in visitor who is not a manager cannot insert HOA documents', async () => {
  await rejects(
    as(stranger, () => costmap.addHoaDocument({ propertyId, title: 'Bylaws', kind: 'bylaws' })),
    /not found|do not have access|permission|row-level security|does not belong to your organization|No organization/i
  );
  const docs = await as(host, () =>
    costmap.addHoaDocument({ propertyId, title: 'Sample bylaws', kind: 'bylaws', sourceNote: 'test', isSample: true })
  );
  assert.equal(docs.length, 1);
  assert.equal(docs[0].is_sample, true);
  const publicDocs = await as(null, () => costmap.listHoaDocuments(propertyId));
  assert.equal(publicDocs.length, 1);
});

await step('private costmap cache is denied to authenticated users and readable only via service role', async () => {
  await rejects(as(host, () => sql.query('SELECT cache_key FROM private.costmap_cache')), /permission denied/i);
  const { rows } = await direct.query("SELECT is_sample FROM private.costmap_cache WHERE cache_key = 'sample:stl-central-west-end'");
  assert.equal(rows[0].is_sample, true);
});

await step('policies use (select auth.uid()) rather than raw auth.uid() on cost tables', async () => {
  const { rows } = await direct.query(
    `SELECT polname, pg_get_expr(polqual, polrelid) AS using_expr, pg_get_expr(polwithcheck, polrelid) AS check_expr
     FROM pg_policy
     WHERE polrelid IN (
       'public.property_cost_inputs'::regclass,
       'public.property_hoa_documents'::regclass
     )`
  );
  assert.ok(rows.length > 0);
  for (const row of rows) {
    const expr = `${row.using_expr ?? ''} ${row.check_expr ?? ''}`;
    if (expr.includes('auth.uid()')) {
      assert.match(expr, /\(select auth\.uid\(\)\)/i, row.polname);
      assert.doesNotMatch(expr.replaceAll('(select auth.uid())', '').replaceAll('(SELECT auth.uid())', ''), /auth\.uid\(\)/);
    }
  }
});

await direct.end();
console.log(`${passed} checks passed`);
