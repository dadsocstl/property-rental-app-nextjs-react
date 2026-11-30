// End-to-end check of the schema, RLS policies and lib/core SQL against a local Postgres.
//   supabase/tests/run.sh   (creates a scratch database, applies the stub + migrations, runs this file)
import assert from 'node:assert/strict';
import pg from 'pg';

const admin = await import('@/lib/core/admin');
const data = await import('@/lib/core/data');
const renter = await import('@/lib/core/renter');
const apply = await import('@/lib/core/apply');
const crm = await import('@/lib/core/crm');
const { withUser, withService, sql } = await import('@/lib/server/pg');
const { elevated } = await import('@/lib/db');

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

const boss = await makeUser('boss@example.test', 'Boss');
const host = await makeUser('host@example.test', 'Host');
const riley = await makeUser('riley@example.test', 'Riley');
const applicant = await makeUser('apply@example.test', 'Applicant');
const stranger = await makeUser('stranger@example.test', 'Stranger');
await direct.query("UPDATE public.profiles SET role = 'admin' WHERE id = $1", [boss.sub]);

let propertyId;
let unitId;
let tenantId;
let chargeId;
let workOrderId;

await step('new auth users get a profile', async () => {
  const { rows } = await direct.query('SELECT username, role FROM public.profiles ORDER BY username');
  assert.equal(rows.length, 5);
  assert.equal(rows.find((r) => r.username === 'Boss').role, 'admin');
});

await step('host lists a property (and its first unit)', async () => {
  propertyId = await as(host, () =>
    data.addProperty(host.sub, {
      name: 'Test House', type: 'House', description: 'A test listing', beds: 2, baths: 1.5, square_feet: 900,
      location: { street: '1 Main', city: 'Springfield', state: 'MO', zipcode: '65801' },
      amenities: ['Wifi'], rates: { monthly: 1500 }, seller_info: { name: 'Host', email: 'host@example.test', phone: '' },
      images: ['https://example.test/a.jpg'],
    })
  );
  const mine = await as(host, () => data.getPropertiesByOwner(host.sub));
  assert.equal(mine.length, 1);
  assert.deepEqual(mine[0].amenities, ['Wifi']);
  assert.equal(mine[0].rates.monthly, 1500);
});

await step('anonymous visitors see published listings and available units', async () => {
  const page = await as(null, () => data.getProperties({ page: 1 }));
  assert.equal(page.total, 1);
  const found = await as(null, () => data.searchProperties({ location: 'springfield', propertyType: 'house' }));
  assert.equal(found.length, 1);
  const units = await as(null, () => apply.getApplyableUnits(propertyId));
  assert.equal(units.length, 1);
  unitId = units[0].id;
  assert.equal(typeof unitId, 'number');
});

await step('drafts are hidden from the public but not the owner', async () => {
  await as(boss, () => admin.setListingStatus(propertyId, 'draft'));
  assert.equal((await as(null, () => data.getProperties({}))).total, 0);
  assert.equal((await as(stranger, () => data.getPropertyById(propertyId))), null);
  assert.ok(await as(host, () => data.getPropertyById(propertyId)));
  await as(boss, () => admin.setListingStatus(propertyId, 'published'));
});

await step('only the owner or an admin can edit a listing', async () => {
  const before = await as(stranger, () =>
    sql.run("UPDATE public.properties SET name = 'Hacked' WHERE id = ?", [propertyId])
  );
  assert.equal(before, 0);
  await rejects(as(stranger, () => data.deleteProperty(stranger.sub, propertyId)), /do not own/);
});

await step('non-admins cannot use management functions', async () => {
  await rejects(as(host, () => admin.getTenants()), /Only administrators/);
  await rejects(as(riley, () => crm.getLeads()), /Only administrators/);
  assert.equal((await as(riley, () => sql.query('SELECT * FROM public.crm_leads'))).length, 0);
});

await step('admin runs the portfolio: tenant, lease, charges, payment, vendor, ticket', async () => {
  ({ id: tenantId } = await as(boss, () =>
    admin.addTenant({ firstName: 'Riley', lastName: 'Renter', email: 'RILEY@example.test' })
  ));
  const today = new Date();
  const iso = (d) => d.toISOString().slice(0, 10);
  const start = new Date(today.getFullYear(), today.getMonth() - 1, 1);
  const end = new Date(today.getFullYear() + 1, today.getMonth(), 0);
  await as(boss, () => admin.createLease({ unitId, tenantId, startDate: iso(start), endDate: iso(end), rent: '1500', dueDay: 1 }));
  const generated = await as(boss, () => admin.generateCharges(admin.currentPeriod()));
  assert.equal(generated.created, 1);
  assert.equal((await as(boss, () => admin.generateCharges(admin.currentPeriod()))).created, 0);
  const charges = await as(boss, () => admin.getCharges(admin.currentPeriod()));
  chargeId = charges[0].id;
  assert.equal(charges[0].amount_cents, 150000);
  await as(boss, () => admin.recordPayment(chargeId, { amount: '500', paidOn: admin.todayIso(), method: 'check' }));
  const vendor = await as(boss, () => admin.addVendor({ name: 'Pipes Inc', category: 'plumber' }));
  assert.ok(vendor.message);
  const vendors = await as(boss, () => admin.getVendors());
  await as(boss, () => admin.addWorkOrder({ title: 'Leaky tap', unitId, vendorId: vendors[0].id }));
  const orders = await as(boss, () => admin.getWorkOrders());
  workOrderId = orders[0].id;
  await as(boss, () => admin.updateWorkOrder(workOrderId, { status: 'in_progress', cost: '120', scheduledFor: admin.todayIso() }));
  await as(boss, () => admin.addWorkOrderComment(workOrderId, { body: 'Internal: parts ordered', internal: true }));
  await as(boss, () => admin.addWorkOrderComment(workOrderId, { body: 'Plumber is coming', internal: false }));
  const events = await as(boss, () => admin.getWorkOrderEvents(workOrderId));
  assert.ok(events.some((e) => e.internal === true));
});

await step('admin dashboards load', async () => {
  const overview = await as(boss, () => admin.getOverview());
  assert.ok(overview);
  for (const fn of ['getLandlords', 'getUsers', 'getUnits', 'getListingsForUnits', 'getPortfolio', 'getVacancies', 'getTenants', 'getLeases', 'getApplications', 'getVendors', 'getWorkOrders']) {
    assert.ok(Array.isArray(await as(boss, () => admin[fn]())), fn);
  }
  assert.ok(await as(boss, () => admin.getPropertyDetail(propertyId)));
  assert.equal((await as(boss, () => admin.getChargePayments(chargeId))).length, 1);
});

await step('the tenant sees their own lease, balance and public ticket thread only', async () => {
  const account = await as(riley, () => renter.getRenterAccount());
  assert.equal(account.tenant.id, tenantId);
  assert.equal(account.lease.rent_cents, 150000);
  assert.equal(account.balanceCents, 100000);
  assert.equal(account.workOrders.length, 1);
  assert.equal(account.workOrders[0].vendor_name, 'Pipes Inc');
  assert.ok(account.workOrders[0].events.every((e) => !String(e.body).startsWith('Internal')));
  assert.ok(account.workOrders[0].events.some((e) => e.body === 'Plumber is coming'));
});

await step('a stranger sees none of it', async () => {
  const account = await as(stranger, () => renter.getRenterAccount());
  assert.equal(account.tenant, null);
  for (const table of ['tenants', 'leases', 'rent_charges', 'payments', 'work_orders', 'work_order_events', 'vendors', 'applications']) {
    assert.equal((await as(stranger, () => sql.query(`SELECT * FROM public.${table}`))).length, 0, table);
  }
  await rejects(as(null, () => sql.query('SELECT * FROM public.profiles')), /permission denied/);
});

await step('tenant tickets: file, comment, withdraw; cannot self-complete or pay directly', async () => {
  await as(riley, () => renter.submitRenterWorkOrder({ title: 'Door sticks', priority: 'low' }));
  const account = await as(riley, () => renter.getRenterAccount());
  const open = account.workOrders.find((w) => w.title === 'Door sticks');
  await as(riley, () => renter.addRenterTicketComment(open.id, 'Front door'));
  await rejects(
    as(riley, () => sql.run("UPDATE public.work_orders SET status = 'completed' WHERE id = ?", [open.id])),
    /Only management/
  );
  await as(riley, () => renter.cancelRenterWorkOrder(open.id));
  await rejects(
    as(riley, () => sql.run("INSERT INTO public.payments (charge_id, paid_on, amount_cents) VALUES (?, '2026-01-01', 100000)", [chargeId])),
    /row-level security/
  );
  await rejects(
    as(riley, () => sql.run("INSERT INTO public.work_order_events (work_order_id, author_role, kind, body, internal) VALUES (?, 'landlord', 'comment', 'x', TRUE)", [workOrderId])),
    /row-level security/
  );
});

await step('users cannot promote themselves', async () => {
  await rejects(as(riley, () => sql.run("UPDATE public.profiles SET role = 'admin' WHERE id = auth.uid()")), /Only an administrator/);
  await as(riley, () => sql.run("UPDATE public.profiles SET username = 'Riles' WHERE id = auth.uid()"));
  assert.equal((await as(riley, () => data.getSessionUser())).name, 'Riles');
});

await step('admin role changes keep at least one admin', async () => {
  await as(boss, () => admin.setUserRole(host.sub, 'admin'));
  await as(boss, () => admin.setUserRole(host.sub, 'user'));
  await rejects(as(boss, () => admin.setUserRole(boss.sub, 'user')), /your own admin/);
});

await step('messages go only to the listing owner and only participants read them', async () => {
  await as(stranger, () => data.addMessage(stranger.sub, { propertyId, name: 'S', email: 's@example.test', body: 'Hi' }));
  const inbox = await as(host, () => data.getMessages(host.sub));
  assert.equal(inbox.length, 1);
  // The host cannot read the sender's profile, so the name typed into the form is shown.
  assert.equal(inbox[0].sender.username, 'S');
  assert.equal(await as(host, () => data.getUnreadMessageCount(host.sub)), 1);
  assert.equal(await as(host, () => data.toggleMessageRead(host.sub, inbox[0]._id)), true);
  assert.equal((await as(riley, () => data.getMessages(riley.sub))).length, 0);
  await rejects(
    as(stranger, () => sql.run(
      "INSERT INTO public.messages (sender, recipient, property, name, email) VALUES (auth.uid(), ?, ?, 'x', 'x@x.x')",
      [riley.sub, propertyId]
    )),
    /row-level security/
  );
});

await step('bookmarks are private', async () => {
  assert.equal((await as(riley, () => data.toggleBookmark(riley.sub, propertyId))).isBookmarked, true);
  assert.equal(await as(riley, () => data.isBookmarked(riley.sub, propertyId)), true);
  assert.equal((await as(stranger, () => sql.query('SELECT * FROM public.bookmarks'))).length, 0);
});

await step('applications: verification fields are server-only; applicant withdraws', async () => {
  await as(boss, () => crm.addLead({ firstName: 'Ann', lastName: 'Applicant', email: 'apply@example.test' }));
  const vacant = await as(boss, () => admin.addUnit({ propertyId, name: 'Unit B', bedrooms: 1, bathrooms: 1, marketRent: '1200' }));
  assert.ok(vacant);
  const [unitB] = (await as(null, () => apply.getApplyableUnits(propertyId))).filter((u) => u.name === 'Unit B');
  const result = await as(applicant, () =>
    apply.submitApplication({
      firstName: 'Ann', lastName: 'Applicant', email: 'apply@example.test', unitId: unitB.id, consent: true,
      identity: { status: 'verified', method: 'plaid_identity' },
    })
  );
  const [mine] = await as(applicant, () => apply.getMyApplications());
  assert.equal(mine.idv_status, 'not_started', 'browser-supplied verification must be discarded');
  await as(applicant, () =>
    elevated(() => sql.run("UPDATE public.applications SET idv_status = 'verified' WHERE id = ?", [result.applicationId]))
  );
  assert.equal((await as(applicant, () => apply.getMyApplications()))[0].idv_status, 'verified');
  const leads = await as(boss, () => crm.getLeads());
  assert.equal(leads.find((l) => l.email === 'apply@example.test').stage, 'applied');
  await rejects(
    as(applicant, () => sql.run("UPDATE public.applications SET status = 'approved' WHERE id = ?", [result.applicationId])),
    /Only management/
  );
  await as(applicant, () => apply.withdrawApplication(result.applicationId));
});

await step('CRM pipeline and application conversion', async () => {
  await as(boss, () => crm.addLead({ firstName: 'Lee', lastName: 'Lead', email: 'lee@example.test' }));
  const lead = (await as(boss, () => crm.getLeads())).find((l) => l.email === 'lee@example.test');
  await as(boss, () => crm.setLeadStage(lead.id, 'contacted'));
  await as(boss, () => crm.logActivity(lead.id, { kind: 'call', body: 'Called' }));
  await as(boss, () => crm.setFollowUp(lead.id, admin.todayIso()));
  await as(boss, () => crm.recordVerification(lead.id, { status: 'verified', checks: { name: true, email: true, phone: false } }));
  await as(boss, () => crm.promoteLead(lead.id));
  assert.ok((await as(boss, () => crm.getLeadActivities(lead.id))).length >= 3);
  const app = (await as(boss, () => admin.getApplications())).find((a) => a.email === 'lee@example.test');
  await as(boss, () => admin.decideApplication(app.id, 'approved', 'Welcome'));
  const converted = await as(boss, () => admin.convertApplication(app.id));
  assert.equal(typeof converted.tenantId, 'number');
  await as(boss, () => crm.deleteLead(lead.id));
});

await step('remaining admin writes', async () => {
  const units = await as(boss, () => admin.getUnits());
  const unitB = units.find((u) => u.name === 'Unit B');
  await as(boss, () => admin.updateUnit(unitB.id, { name: 'Unit B2', bedrooms: 2, bathrooms: 1, marketRent: '1300' }));
  await as(boss, () => admin.setUnitStatus(unitB.id, 'unavailable'));
  await as(boss, () => admin.updateTenant(tenantId, { firstName: 'Riley', lastName: 'Renter', email: 'riley@example.test' }));
  const [payment] = await as(boss, () => admin.getChargePayments(chargeId));
  await as(boss, () => admin.deletePayment(payment.id));
  await as(boss, () => admin.setChargeWaived(chargeId, true));
  await as(boss, () => admin.setChargeWaived(chargeId, false));
  await as(boss, () => admin.setListingFeatured(propertyId, true));
  assert.equal((await as(null, () => data.getFeaturedProperties())).length, 1);
  await as(boss, () => admin.addApplication({ firstName: 'Walk', lastName: 'In', unitId: unitB.id }));
  const app = (await as(boss, () => admin.getApplications())).find((a) => a.first_name === 'Walk');
  await as(boss, () => admin.setApplicationStatus(app.id, 'screening'));
  const [lease] = await as(boss, () => admin.getLeases());
  await as(boss, () => admin.endLease(lease.id));
  await rejects(as(boss, () => admin.removeProperty(propertyId)), /lease history/);
});

await step('server-only tables are closed to signed-in users', async () => {
  await rejects(as(riley, () => sql.query('SELECT * FROM private.plaid_items')), /permission denied/);
  await rejects(as(riley, () => sql.query('SELECT private.rate_limit_hit(?, 5, 60)', ['x'])), /permission denied/);
  const allowed = await withService(() => sql.one('SELECT private.rate_limit_hit(?, 1, 60) AS ok', ['k']));
  assert.equal(allowed.ok, true);
  const blocked = await withService(() => sql.one('SELECT private.rate_limit_hit(?, 1, 60) AS ok', ['k']));
  assert.equal(blocked.ok, false);
});

await step('a failed action rolls back everything it wrote', async () => {
  const before = (await as(boss, () => admin.getTenants())).length;
  await rejects(
    as(boss, async () => {
      await admin.addTenant({ firstName: 'Temp', lastName: 'Row' });
      throw new Error('boom');
    }),
    /boom/
  );
  assert.equal((await as(boss, () => admin.getTenants())).length, before);
});

await direct.end();
console.log(`\n${passed} checks passed`);
process.exit(0);
