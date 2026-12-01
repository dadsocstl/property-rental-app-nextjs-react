// Net-sheet math, Fair Housing screening, and off-market RLS checks.
//   supabase/tests/run.sh
import assert from 'node:assert/strict';
import pg from 'pg';

import { computeNetSheet } from '@/lib/offmarket/net-sheet.js';
import { computeRentVsSell } from '@/lib/offmarket/rent-vs-sell.js';
import { fairHousingCheck } from '@/lib/offmarket/fair-housing.js';
import { SOURCES } from '@/lib/offmarket/sources.js';
import { fetchRentEstimate } from '@/lib/offmarket/rentcast.js';
const offmarket = await import('@/lib/core/offmarket');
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

await step('Missouri transfer tax default is $0 and is cited', () => {
  const sheet = computeNetSheet({
    salePriceCents: 40_000_000,
    stateCode: 'MO',
    titleFeesCents: 0,
    escrowFeesCents: 0,
    recordingFeesCents: 0,
  });
  assert.equal(sheet.lines.transferTaxCents, 0);
  assert.equal(sheet.lines.transferTaxUsedMissouriDefault, true);
  assert.equal(SOURCES.moTransferTax.value, 0);
  assert.match(SOURCES.moTransferTax.source, /Article X, Section 25/);
});

await step('St. Louis County two-page recording default is $29', () => {
  const sheet = computeNetSheet({
    salePriceCents: 10_000_000,
    recordingCounty: 'St. Louis County',
    recordingPages: 2,
    titleFeesCents: 0,
    escrowFeesCents: 0,
  });
  assert.equal(sheet.lines.recordingFeesCents, 2900);
  assert.equal(sheet.lines.recordingUsedDefault, true);
});

await step('St. Charles County first-page recording default is $23', () => {
  const sheet = computeNetSheet({
    salePriceCents: 10_000_000,
    recordingCounty: 'St. Charles County',
    recordingPages: 1,
    titleFeesCents: 0,
    escrowFeesCents: 0,
  });
  assert.equal(sheet.lines.recordingFeesCents, 2300);
});

await step('Section 121 excludes up to $250k and does not cover depreciation', () => {
  const home = computeNetSheet({
    salePriceCents: 40_000_000,
    purchasePriceCents: 20_000_000,
    titleFeesCents: 0,
    escrowFeesCents: 0,
    recordingFeesCents: 0,
    isPrincipalResidence: true,
    ownedMonths: 36,
    usedMonths: 36,
    filingStatus: 'single',
    longTermCapitalGainsRate: 0.15,
    depreciationTakenCents: 2_000_000,
  });
  assert.equal(home.tax.section121.qualifies, true);
  assert.equal(home.tax.unrecaptured1250Cents, 2_000_000);
  assert.equal(home.tax.recaptureTaxCents, 500_000);
  // Gain is $220,000 (sale $400k minus adjusted basis $180k). $20k is unrecaptured 1250;
  // the remaining $200k is excluded under the $250k cap.
  assert.equal(home.tax.excludedCents, 20_000_000);
  assert.equal(home.tax.taxableLongTermGainCents, 0);
});

await step('FSBO 0% commission and unrecaptured 1250 on a rental sale', () => {
  const fsbo = computeNetSheet({
    salePriceCents: 30_000_000,
    mortgagePayoffCents: 18_000_000,
    commissionMode: 'none',
    titleFeesCents: 150000,
    escrowFeesCents: 50000,
    recordingFeesCents: 2900,
    purchasePriceCents: 20_000_000,
    isPrincipalResidence: true,
    ownedMonths: 36,
    usedMonths: 36,
    longTermCapitalGainsRate: 0.15,
  });
  assert.equal(fsbo.lines.commissionCents, 0);
  assert.equal(fsbo.walkAwayBeforeTaxCents, 11_797_100);
  assert.equal(fsbo.tax.taxableLongTermGainCents, 0);

  const rental = computeNetSheet({
    salePriceCents: 30_000_000,
    commissionMode: 'percent',
    commissionRate: 0.03,
    titleFeesCents: 0,
    escrowFeesCents: 0,
    recordingFeesCents: 0,
    purchasePriceCents: 20_000_000,
    depreciationTakenCents: 5_000_000,
    isPrincipalResidence: false,
    longTermCapitalGainsRate: 0.15,
  });
  assert.equal(rental.tax.excludedCents, 0);
  assert.equal(rental.tax.unrecaptured1250Cents, 5_000_000);
  assert.equal(rental.tax.recaptureTaxCents, 1_250_000);
});

await step('rent-vs-sell uses 27.5-year straight-line depreciation', () => {
  const projection = computeRentVsSell(
    { years: 2, monthlyRentCents: 200000, depreciableBasisCents: 20_000_000 },
    { salePriceCents: 30_000_000, titleFeesCents: 0, escrowFeesCents: 0, recordingFeesCents: 0, purchasePriceCents: 20_000_000, longTermCapitalGainsRate: 0.15 }
  );
  assert.equal(projection.annualDepreciationCents, Math.round(20_000_000 / 27.5));
  assert.equal(projection.years.length, 2);
  assert.equal(projection.estimate, true);
});

await step('projected Section 121 tax is unknown until separate exit-date assumptions are supplied', () => {
  const saleNow = {
    salePriceCents: 40_000_000,
    purchasePriceCents: 20_000_000,
    titleFeesCents: 0,
    escrowFeesCents: 0,
    recordingFeesCents: 0,
    isPrincipalResidence: true,
    ownedMonths: 36,
    usedMonths: 36,
    filingStatus: 'single',
    longTermCapitalGainsRate: 0.15,
  };
  const inputs = { years: 2, monthlyRentCents: 100_000, depreciableBasisCents: 10_000_000 };
  const unknown = computeRentVsSell(inputs, saleNow);
  assert.equal(unknown.sellNow.tax.section121.qualifies, true);
  assert.equal(unknown.years[0].exitTaxCents, null);
  assert.equal(unknown.years[0].totalIfSellThisYearAfterTaxCents, null);

  const known = computeRentVsSell({
    ...inputs,
    exitSection121: {
      isPrincipalResidence: false,
      ownedMonths: 60,
      usedMonths: 0,
      filingStatus: 'single',
      usedExclusionInPriorTwoYears: false,
    },
  }, saleNow);
  assert.equal(known.years[0].exitTaxCents, null);
  assert.ok(known.years[1].exitTaxCents > 0);
  assert.equal(known.years[1].totalIfSellThisYearAfterTaxCents != null, true);
});

await step('forced RentCast refreshes still reserve the shared monthly call budget', async () => {
  const previousKey = process.env.RENTCAST_API_KEY;
  const previousLimit = process.env.RENTCAST_MONTHLY_LIMIT;
  const originalFetch = globalThis.fetch;
  let fetched = false;
  process.env.RENTCAST_API_KEY = 'test-key';
  process.env.RENTCAST_MONTHLY_LIMIT = '0';
  globalThis.fetch = async () => {
    fetched = true;
    return new Response(JSON.stringify({ rent: 1000 }), { status: 200 });
  };
  try {
    const result = await fetchRentEstimate(
      { street: '1 Test St', city: 'St. Louis', state: 'MO', zipcode: '63108' },
      { force: true }
    );
    assert.equal(result.status, 'rate_limited');
    assert.equal(fetched, false);
  } finally {
    globalThis.fetch = originalFetch;
    if (previousKey === undefined) delete process.env.RENTCAST_API_KEY;
    else process.env.RENTCAST_API_KEY = previousKey;
    if (previousLimit === undefined) delete process.env.RENTCAST_MONTHLY_LIMIT;
    else process.env.RENTCAST_MONTHLY_LIMIT = previousLimit;
  }
});

await step('Fair Housing screen flags familial-status wording and leaves ordinary ads alone', () => {
  const bad = fairHousingCheck('Cute bungalow, no kids please');
  assert.equal(bad.ok, false);
  assert.ok(bad.hits.includes('no kids'));
  assert.equal(fairHousingCheck('Three-bed near the park in St. Charles, washer and dryer').ok, true);
});

const seller = await makeUser('seller@example.test', 'Seller');
const buyer = await makeUser('buyer@example.test', 'Buyer');
const other = await makeUser('outsider@example.test', 'Outsider');
const operator = await makeUser('operator@example.test', 'Operator');

const orgSeller = (await direct.query("INSERT INTO public.organizations (name, slug) VALUES ('Seller Org', 'seller-org') RETURNING id")).rows[0].id;
const orgBuyer = (await direct.query("INSERT INTO public.organizations (name, slug) VALUES ('Buyer Org', 'buyer-org') RETURNING id")).rows[0].id;
const orgOperator = (await direct.query("INSERT INTO public.organizations (name, slug, is_operator) VALUES ('Platform', 'timeless-carat-properties', true) RETURNING id")).rows[0].id;
await direct.query(
  `INSERT INTO public.memberships (org_id, user_id, role) VALUES ($1, $2, 'admin'), ($3, $4, 'admin'), ($5, $6, 'admin')`,
  [orgSeller, seller.sub, orgBuyer, buyer.sub, orgOperator, operator.sub]
);

let fsboId;
let mmmId;
let criteriaId;
let matchId;

await step('new off-market tables have RLS forced', async () => {
  const { rows } = await direct.query(`
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname IN (
        'offmarket_listings', 'offmarket_listing_terms', 'offmarket_seeker_criteria',
        'offmarket_matches', 'offmarket_messages', 'offmarket_blocks', 'offmarket_reports',
        'ownership_verifications', 'net_sheet_scenarios', 'fair_housing_flags'
      )
      AND c.relrowsecurity AND c.relforcerowsecurity
    ORDER BY 1`);
  assert.equal(rows.length, 10);
});

await step('seller posts a public FSBO listing in St. Charles', async () => {
  const listing = await as(seller, () =>
    offmarket.createListing({
      kind: 'fsbo',
      intent: 'sale',
      status: 'active',
      title: 'Sample brick two-story in St. Charles',
      description: 'Owner-listed home near the riverfront.',
      property_type: 'House',
      beds: 3,
      baths: 2,
      square_feet: 1600,
      city: 'St. Charles',
      state: 'MO',
      zipcode: '63301',
      county: 'St. Charles County',
      street: '100 Sample Ave',
      list_price_cents: 32_500_000,
      contact_email: 'seller@example.test',
      contact_phone: '636-555-0100',
      is_sample: true,
    })
  );
  fsboId = listing.id;
  assert.equal(listing.kind, 'fsbo');
  assert.equal(listing.status, 'active');
  assert.equal(listing.is_sample, true);
  assert.equal(listing.list_price_cents, 32_500_000);
  assert.equal(listing.terms.contact_email, 'seller@example.test');
});

await step('anonymous visitors see the FSBO but not contact details or a Make Me Move price', async () => {
  const page = await as(null, () => offmarket.listPublicListings({ state: 'MO', city: 'St. Charles' }));
  assert.equal(page.length, 1);
  assert.equal(page[0].id, fsboId);
  assert.equal(page[0].terms, null);
  const seen = await as(null, () => offmarket.getListing(fsboId));
  assert.ok(seen);
  assert.equal(seen.terms, null);
});

await step('seller posts a private Make Me Move listing', async () => {
  const listing = await as(seller, () =>
    offmarket.createListing({
      kind: 'make_me_move',
      intent: 'sale',
      status: 'active',
      title: 'Sample bungalow near Forest Park',
      description: 'Private Make Me Move post for a qualified buyer.',
      property_type: 'House',
      beds: 2,
      baths: 1,
      square_feet: 1100,
      city: 'St. Louis',
      state: 'MO',
      zipcode: '63108',
      county: 'St. Louis City',
      street: '200 Private Ln',
      move_price_cents: 28_000_000,
      contact_email: 'seller@example.test',
      is_sample: true,
    })
  );
  mmmId = listing.id;
  assert.equal(listing.kind, 'make_me_move');
  assert.equal(listing.terms.move_price_cents, 28_000_000);
  assert.equal(listing.street, '200 Private Ln');
});

await step('unmatched seekers and other organizations cannot see the Make Me Move listing or its price', async () => {
  const publicList = await as(buyer, () => offmarket.listPublicListings({ state: 'MO' }));
  assert.equal(publicList.every((row) => row.kind === 'fsbo'), true);
  assert.equal(publicList.some((row) => row.id === mmmId), false);
  assert.equal(await as(buyer, () => offmarket.getListing(mmmId)), null);
  assert.equal(await as(other, () => offmarket.getListing(mmmId)), null);
  const prices = await as(buyer, () => sql.query('SELECT move_price_cents FROM public.offmarket_listing_terms WHERE listing_id = ?', [mmmId]));
  assert.equal(prices.length, 0);
});

await step('discriminatory listing wording is rejected', async () => {
  await rejects(
    as(seller, () =>
      offmarket.createListing({
        kind: 'fsbo',
        intent: 'rent',
        status: 'active',
        title: 'Apartment, no kids',
        description: 'Quiet building.',
        city: 'St. Louis',
        state: 'MO',
        rent_cents: 150000,
      })
    ),
    /Fair Housing/
  );
});

await step('buyer criteria create a match against the private listing without revealing the price', async () => {
  const criteria = await as(buyer, () =>
    offmarket.saveCriteria({
      intent: 'buy',
      label: 'Sample St. Louis search',
      state: 'MO',
      cities: ['St. Louis'],
      counties: ['St. Louis City'],
      min_price_cents: 20_000_000,
      max_price_cents: 30_000_000,
      min_beds: 2,
      is_sample: true,
    })
  );
  criteriaId = criteria.id;
  const matches = await as(buyer, () => offmarket.listMyMatches());
  const hit = matches.find((row) => row.listing_id === mmmId);
  assert.ok(hit, 'expected a match on the Make Me Move listing');
  matchId = hit.id;
  assert.equal(hit.status, 'proposed');
  assert.equal(hit.mutual, false);
  const listing = await as(buyer, () => offmarket.getListing(mmmId));
  assert.ok(listing);
  assert.equal(listing.terms, null);
  assert.notEqual(listing.street, '200 Private Ln');
});

await step('contact details and the Make Me Move price appear only after both sides opt in', async () => {
  await as(buyer, () => offmarket.consentToMatch(matchId));
  const mid = await as(buyer, () => offmarket.getListing(mmmId));
  assert.equal(mid.terms, null);
  await as(seller, () => offmarket.consentToMatch(matchId));
  const after = await as(buyer, () => offmarket.getMatch(matchId));
  assert.equal(after.mutual, true);
  assert.equal(after.listing.terms.move_price_cents, 28_000_000);
  assert.equal(after.listing.terms.contact_email, 'seller@example.test');
  // A third party still cannot see the price.
  const outsider = await as(other, () => offmarket.getListing(mmmId));
  assert.equal(outsider, null);
  const leaked = await as(other, () => sql.query('SELECT move_price_cents FROM public.offmarket_listing_terms WHERE listing_id = ?', [mmmId]));
  assert.equal(leaked.length, 0);
});

await step('participants can message each other; blocked users cannot', async () => {
  const sent = await as(buyer, () => offmarket.sendMessage(matchId, 'Is the roof new?'));
  assert.equal(sent.sender, buyer.sub);
  const thread = await as(seller, () => offmarket.listMessages(matchId));
  assert.equal(thread.length, 1);
  await rejects(as(buyer, () => offmarket.sendMessage(matchId, 'Great, but no children allowed')), /Fair Housing|protected class/);
  await as(seller, () => offmarket.blockUser(buyer.sub, 'Sample block for tests'));
  await rejects(as(buyer, () => offmarket.sendMessage(matchId, 'Hello again')), /violat|policy|permission|not found|blocked|row-level/i);
  await as(seller, () => offmarket.unblockUser(buyer.sub));
});

await step('only a platform administrator can approve ownership verification', async () => {
  const submitted = await as(seller, () => offmarket.submitVerification(fsboId, null));
  assert.equal(submitted.status, 'pending');
  await rejects(as(seller, () => offmarket.reviewVerification(submitted.id, 'approved')), /platform administrator/);
  const approved = await as(operator, () => offmarket.reviewVerification(submitted.id, 'approved', 'Sample deed accepted'));
  assert.equal(approved.status, 'approved');
  const listing = await as(seller, () => offmarket.getListing(fsboId));
  assert.equal(listing.ownership_status, 'verified');
});

await step('net-sheet scenarios are visible only to their owner', async () => {
  const saved = await as(seller, () =>
    offmarket.saveScenario({
      label: 'Sample sale estimate',
      inputs: { salePriceCents: 32_500_000, mortgagePayoffCents: 10_000_000, commissionMode: 'none', stateCode: 'MO' },
    })
  );
  assert.ok(saved.id);
  const mine = await as(seller, () => offmarket.listScenarios());
  assert.equal(mine.some((row) => row.id === saved.id), true);
  const theirs = await as(buyer, () => offmarket.listScenarios());
  assert.equal(theirs.some((row) => row.id === saved.id), false);
});

await step('is_sample cannot be cleared by the listing owner', async () => {
  const before = await direct.query('SELECT is_sample FROM public.offmarket_listings WHERE id = $1', [fsboId]);
  assert.equal(before.rows[0].is_sample, true);
  await as(seller, () => sql.run('UPDATE public.offmarket_listings SET is_sample = false WHERE id = ?', [fsboId])).catch(() => {});
  const after = await direct.query('SELECT is_sample FROM public.offmarket_listings WHERE id = $1', [fsboId]);
  assert.equal(after.rows[0].is_sample, true);
});

console.log(`\n${passed} off-market checks passed`);
await direct.end();
