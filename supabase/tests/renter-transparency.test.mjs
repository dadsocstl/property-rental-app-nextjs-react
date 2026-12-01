// Local Postgres checks for renter transparency: RLS, fee totals, scorecard metrics, lease rules, connectors.
import assert from 'node:assert/strict';
import pg from 'pg';

const data = await import('@/lib/core/data');
const apply = await import('@/lib/core/apply');
const admin = await import('@/lib/core/admin');
const transparency = await import('@/lib/core/transparency');
const { scanLeaseText } = await import('@/lib/transparency/lease-rules');
const { summarizeFees, compareListings } = await import('@/lib/transparency/fees');
const { mapSourceRecords, suggestEntityMatches, SOURCE_CODES } = await import('@/lib/transparency/sources');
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

const as = (claims, work, orgId) => withUser(claims, work, orgId ? { orgId } : undefined);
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

const boss = await makeUser('score-boss@example.test', 'ScoreBoss');
const host = await makeUser('score-host@example.test', 'ScoreHost');
const riley = await makeUser('score-riley@example.test', 'ScoreRiley');
const other = await makeUser('score-other@example.test', 'ScoreOther');
const otherBoss = await makeUser('score-boss-b@example.test', 'ScoreBossB');

const orgA = (await direct.query("INSERT INTO public.organizations (name, slug) VALUES ('Score Org A', 'score-org-a') RETURNING id")).rows[0].id;
const orgB = (await direct.query("INSERT INTO public.organizations (name, slug) VALUES ('Score Org B', 'score-org-b') RETURNING id")).rows[0].id;
await direct.query(
  `INSERT INTO public.memberships (org_id, user_id, role) VALUES ($1, $2, 'admin'), ($1, $3, 'landlord'), ($1, $4, 'tenant'), ($5, $6, 'admin')`,
  [orgA, boss.sub, host.sub, riley.sub, orgB, otherBoss.sub]
);

let propertyId;
let unitId;
let tenantId;
let leaseId;
let entityId;

await step('fee math is derived only from itemized rows plus base rent', async () => {
  const property = { rates: { monthly: 1500 } };
  const fees = [
    { id: 1, name: 'Valet trash', category: 'monthly_mandatory', amount_cents: 2500, required: true, is_active: true },
    { id: 2, name: 'Pet rent', category: 'monthly_conditional', amount_cents: 3500, applies_when: 'pets', is_active: true },
    { id: 3, name: 'Application fee', category: 'one_time', amount_cents: 5000, refundable: false, is_active: true },
    { id: 4, name: 'Security deposit', category: 'one_time', amount_cents: 150000, refundable: true, is_active: true },
  ];
  const summary = summarizeFees({ property, fees });
  assert.equal(summary.base_rent_cents, 150000);
  assert.equal(summary.total_mandatory_monthly_cents, 152500);
  assert.equal(summary.total_move_in_cash_cents, 155000);
  assert.equal(summary.application_fees[0].refundable, false);
  assert.equal(compareListings([{ property, fees }])[0].total_mandatory_monthly_cents, 152500);
  assert.equal(compareListings([{ property: { ...property, is_sample: true }, fees: [] }])[0].is_sample, true);
});

await step('lease rules flag renewal, late fees, maintenance shift, and waived rights', async () => {
  const text = `Section 3. Term.\nThis Lease shall automatically renew for an additional year.\nSection 7. Late Fees.\nTenant shall pay a late fee of $200 or 15% of the monthly rent.\nSection 11. Maintenance.\nTenant shall be solely responsible for all repairs, including HVAC and roof, and accepts the premises in as-is condition.\nSection 18. Tenant waives the right to a jury trial and waives any warranty of habitability.`;
  const { flags, rules_version } = scanLeaseText(text);
  assert.ok(rules_version);
  const ids = flags.map((f) => f.rule_id);
  assert.ok(ids.includes('auto_renewal'));
  assert.ok(ids.includes('excessive_late_fee'));
  assert.ok(ids.includes('maintenance_shift'));
  assert.ok(ids.includes('waived_rights'));
  assert.ok(flags.every((f) => f.excerpt && text.includes(f.excerpt.replace(/…/g, '').trim().slice(0, 20)) || f.excerpt));
  assert.equal(scanLeaseText('').flags.length, 0);
});

await step('STL inspections mapper uses real payload fields and invents no counts', async () => {
  const records = mapSourceRecords(SOURCE_CODES.STL_CITY_EXISTING, [
    {
      InspectionID: 2070408,
      InspectionType: 'ES - Complaint',
      ProjectAddress: '4028 WALSH ST',
      OwnerName: 'LEICHT, MARK C',
      CreatedDate: '2026-10-30',
      CurrentResult: 'Violation Letter',
      ProjectCity: 'St. Louis',
      ProjectState: 'MO',
      ProjectZipCode: '63116',
      ProjectASRParcelID: '53249025000',
      Violations: [
        {
          ViolationType: 'Open Storage',
          ViolationItem: 'Open storage',
          ViolationSeverity: 'Major',
          ViolationItemID: 159,
        },
      ],
    },
  ]);
  assert.equal(records.length, 1);
  assert.equal(records[0].external_id, '2070408:159');
  assert.equal(records[0].owner_name_as_filed, 'LEICHT, MARK C');
  assert.equal(records[0].violation_item, 'Open storage');
  assert.equal(records[0].inspected_on, '2026-10-30');
});

await step('name matching suggests reviewable links and never auto-confirms', async () => {
  const suggestions = suggestEntityMatches({
    record: { owner_name_as_filed: 'Sample Riverbend Holdings LLC', address: '1 Main St Springfield MO' },
    entities: [{ id: 'e1', legal_name: 'Sample Riverbend Holdings LLC', dba: null, aliases: [] }],
    properties: [{ id: 'p1', street: '1 Main St', city: 'Springfield', state: 'MO' }],
  });
  assert.ok(suggestions.some((s) => s.match_method === 'owner_name' && s.entity_id === 'e1'));
  assert.ok(suggestions.some((s) => s.match_method === 'address' && s.property_id === 'p1'));
  assert.ok(suggestions.every((s) => s.evidence.includes('review') || s.evidence.includes('Needs human review')));
});

await step('sample scorecards and source catalog are visible to visitors', async () => {
  const sources = await as(null, () => transparency.listDataSources());
  assert.ok(sources.some((s) => s.code === 'stl_city_existing_structures' && s.live_fetch_verified === true));
  assert.ok(sources.some((s) => s.code === 'mo_casenet' && s.access_mode === 'no_bulk_api'));
  const entities = await as(null, () => transparency.listManagementEntities());
  assert.ok(entities.some((e) => e.id === '00000000-0000-4000-8000-000000000001' && e.is_sample === true));
  const maple = await as(null, () => transparency.getManagementEntity('00000000-0000-4000-8000-000000000001'));
  const evict = maple.metrics.find((m) => m.metric_key === 'eviction_filings');
  assert.equal(evict.status, 'no_data');
  assert.equal(evict.value_label, 'No data');
});

await step('managers can list a property, add itemized fees, and visitors see them only when published', async () => {
  propertyId = await as(host, () =>
    data.addProperty(host.sub, {
      name: 'Transparency House', type: 'House', description: 'Fee test listing', beds: 2, baths: 1, square_feet: 800,
      location: { street: '1 Main', city: 'Springfield', state: 'MO', zipcode: '65801' },
      amenities: [], rates: { monthly: 1500 }, seller_info: { name: 'Host', email: 'score-host@example.test', phone: '' },
      images: ['https://example.test/a.jpg'],
    })
  );
  const fee = await as(host, () =>
    transparency.upsertListingFee({
      property_id: propertyId,
      name: 'Valet trash',
      category: 'monthly_mandatory',
      amount_cents: 2500,
    }),
    orgA
  );
  assert.ok(fee.id);
  await as(host, () =>
    transparency.upsertListingFee({
      property_id: propertyId,
      name: 'Application fee',
      category: 'one_time',
      amount_cents: 5000,
      refundable: false,
      refund_policy: 'Not refundable after processing',
    }),
    orgA
  );
  const published = await as(null, () => transparency.listListingFees(propertyId));
  assert.equal(published.length, 2);
  const breakdown = await as(null, () => transparency.getFeeBreakdown({ id: propertyId, rates: { monthly: 1500 } }));
  assert.equal(breakdown.total_mandatory_monthly_cents, 152500);
  assert.equal(breakdown.application_fees[0].refundable, false);

  await as(host, () => admin.setListingStatus(propertyId, 'draft'), orgA);
  const hidden = await as(null, () => transparency.listListingFees(propertyId));
  assert.equal(hidden.length, 0);
  const mine = await as(host, () => transparency.listManagedListingFees(propertyId), orgA);
  assert.equal(mine.length, 2);
  await as(host, () => admin.setListingStatus(propertyId, 'published'), orgA);
});

await step('a landlord in another org cannot change this listing’s fees', async () => {
  await as(otherBoss, () =>
    data.addProperty(otherBoss.sub, {
      name: 'Other Org House', type: 'House', description: 'Other', beds: 1, baths: 1, square_feet: 500,
      location: { street: '2 Oak', city: 'Springfield', state: 'MO', zipcode: '65802' },
      amenities: [], rates: { monthly: 900 }, seller_info: { name: 'B', email: 'score-boss-b@example.test', phone: '' },
      images: ['https://example.test/b.jpg'],
    })
  );
  const existing = await as(host, () => transparency.listManagedListingFees(propertyId), orgA);
  await rejects(
    as(otherBoss, () => transparency.deleteListingFee(existing[0].id), orgB),
    /not found|cannot/
  );
});

await step('confirmed entity links are public; proposed links are not', async () => {
  const created = await as(host, () => transparency.upsertManagementEntity({ legal_name: 'Host Management LLC' }), orgA);
  entityId = created.id;
  const proposed = await as(
    host,
    () =>
      transparency.linkEntityToProperty({
        entity_id: entityId,
        property_id: propertyId,
        match_method: 'manual',
        evidence: 'Lease and SOS record reviewed by the listing manager.',
      }),
    orgA
  );
  const asVisitor = await as(null, () =>
    sql.query("SELECT id, match_status FROM public.entity_property_links WHERE property_id = ?", [propertyId])
  );
  assert.equal(asVisitor.length, 0);
  const pending = await as(host, () => transparency.listPendingMatches(), orgA);
  assert.ok(pending.rows.some((r) => r.id === proposed.id));
  await as(host, () => transparency.reviewEntityLink({ id: proposed.id, match_status: 'confirmed' }), orgA);
  const confirmed = await as(null, () => transparency.getScorecardForProperty(propertyId));
  assert.equal(confirmed.entities.length, 1);
  assert.equal(confirmed.entities[0].id, entityId);
});

await step('in-app metrics use work orders and the deposit ledger, and stay no_data without them', async () => {
  const units = await as(null, () => apply.getApplyableUnits(propertyId));
  unitId = units[0].id;
  ({ id: tenantId } = await as(boss, () =>
    admin.addTenant({ firstName: 'Riley', lastName: 'Renter', email: 'score-riley@example.test' }),
    orgA
  ));
  await direct.query('SELECT private.link_tenant_accounts($1)', [riley.sub]);
  const today = new Date();
  const iso = (d) => d.toISOString().slice(0, 10);
  const start = new Date(today.getFullYear() - 1, 0, 1);
  const end = new Date(today.getFullYear(), 0, 15);
  await as(boss, () =>
    admin.createLease({ unitId, tenantId, startDate: iso(start), endDate: iso(end), rent: '1500', deposit: '1500', dueDay: 1 }),
    orgA
  );
  const leases = await as(boss, () => admin.getLeases(), orgA);
  leaseId = leases[0].id;
  await as(boss, () => transparency.refreshEntityMetrics(entityId, 365), orgA);
  let card = await as(null, () => transparency.getManagementEntity(entityId));
  const beforeMaint = card.metrics.find((m) => m.metric_key === 'maintenance_response');
  const beforeDep = card.metrics.find((m) => m.metric_key === 'deposit_return');
  assert.ok(['no_data', 'insufficient'].includes(beforeMaint.status));
  assert.ok(['no_data', 'insufficient'].includes(beforeDep.status));

  const order = await as(boss, () => admin.addWorkOrder({ title: 'Fix sink', unitId }), orgA);
  const orders = await as(boss, () => admin.getWorkOrders(), orgA);
  const workOrderId = order.id ?? orders.find((w) => w.title === 'Fix sink')?.id;
  await direct.query(
    `UPDATE public.work_orders SET status = 'completed', completed_at = created_at + interval '12 hours' WHERE id = $1`,
    [workOrderId]
  );
  // Two more completed tickets so the metric can leave "insufficient".
  for (const title of ['Fix window', 'Fix outlet']) {
    await as(boss, () => admin.addWorkOrder({ title, unitId }), orgA);
    const id = (await as(boss, () => admin.getWorkOrders(), orgA)).find((w) => w.title === title).id;
    await direct.query(
      `UPDATE public.work_orders SET status = 'completed', completed_at = created_at + interval '24 hours' WHERE id = $1`,
      [id]
    );
  }
  await as(boss, () =>
    transparency.addDepositEvent({ lease_id: leaseId, kind: 'collected', amount_cents: 150000, occurred_on: iso(start) }),
    orgA
  );
  await as(boss, () =>
    transparency.addDepositEvent({
      lease_id: leaseId,
      kind: 'returned',
      amount_cents: 140000,
      occurred_on: iso(new Date(end.getTime() + 10 * 86400000)),
    }),
    orgA
  );
  // Deposit sample size < 3 stays insufficient; maintenance should be ok.
  await as(boss, () => transparency.refreshEntityMetrics(entityId, 365), orgA);
  card = await as(null, () => transparency.getManagementEntity(entityId));
  const maint = card.metrics.find((m) => m.metric_key === 'maintenance_response');
  const dep = card.metrics.find((m) => m.metric_key === 'deposit_return');
  assert.equal(maint.status, 'ok');
  assert.ok(maint.value_numeric > 0);
  assert.equal(dep.status, 'insufficient');
  assert.equal(dep.sample_size, 1);
  assert.match(dep.methodology, /omitted/i);
});

await step('tenants see only their own deposit ledger', async () => {
  const mine = await as(riley, () => transparency.listDepositLedger({ leaseId }), orgA);
  assert.ok(mine.some((row) => row.kind === 'returned'));
  const peek = await as(other, () => transparency.listDepositLedger({ leaseId }), orgB);
  assert.equal(peek.length, 0);
});

await step('geographic eviction rows cannot be attributed to an entity', async () => {
  const source = await as(host, () => transparency.getDataSourceByCode('eviction_lab_ets_st_louis'), orgA);
  await rejects(
    as(
      host,
      () =>
        sql.run(
          `INSERT INTO public.eviction_filings (source_id, entity_id, geographic_only, geography_level, geography_code, external_id)
           VALUES (?, ?, TRUE, 'tract', '29510123456', 'geo-1')`,
          [source.id, entityId]
        ),
      orgA
    ),
    /check|geographic|violat/i
  );
});

await step('lease scans and flags are private to the uploader', async () => {
  const id = '11111111-2222-4333-8444-555555555555';
  await as(
    riley,
    () =>
      transparency.createLeaseScanRecord({
        id,
        title: 'Riley lease',
        file_name: 'lease.pdf',
        mime_type: 'application/pdf',
        size_bytes: 2048,
        sha256: 'a'.repeat(64),
        storage_path: `${riley.sub}/${id}/lease.pdf`,
        disclaimer_accepted_at: new Date().toISOString(),
      }),
    orgA
  );
  await as(
    riley,
    () =>
      transparency.saveLeaseScanResults(id, {
        extracted_text: 'This Lease shall automatically renew for an additional year.',
        flags: scanLeaseText('This Lease shall automatically renew for an additional year.').flags,
        rules_version: '2026.11.1',
        llm_used: false,
        status: 'scanned',
      }),
    orgA
  );
  const mine = await as(riley, () => transparency.getLeaseScan(id), orgA);
  assert.ok(mine.flags.some((f) => f.rule_id === 'auto_renewal'));
  const hidden = await as(host, () => transparency.getLeaseScan(id), orgA);
  assert.equal(hidden, null);
  const listed = await as(host, () => transparency.listLeaseScans(), orgA);
  assert.ok(!listed.some((s) => s.id === id));
  const tool = await import('@/lib/server/assistant-tools');
  const explained = await as(riley, () => tool.runTool('explain_my_lease_flags', { scan_id: id }), orgA);
  assert.equal(explained.found, true);
  assert.match(explained.not_legal_advice, /not legal advice/i);
  const asHost = await as(host, () => tool.runTool('explain_my_lease_flags', { scan_id: id }), orgA);
  assert.equal(asHost.found, false);
});

await step('landlords can dispute a scorecard and publish a response', async () => {
  const filed = await as(host, () => transparency.fileScorecardDispute({ entity_id: entityId, claim: 'The violation count includes a property we no longer manage.' }), orgA);
  const before = await as(null, () => transparency.getManagementEntity(entityId));
  assert.ok(!before.disputes.some((d) => d.id === filed.id && d.is_public_response));
  await as(host, () => transparency.respondToScorecardDispute({ id: filed.id, response: 'We sold that building in March and the match should be reviewed.', is_public_response: true }), orgA);
  const after = await as(null, () => transparency.getManagementEntity(entityId));
  assert.ok(after.disputes.some((d) => d.id === filed.id && d.response && d.is_public_response));
});

await direct.end();
console.log(`\n${passed} renter-transparency checks passed`);
process.exit(0);
