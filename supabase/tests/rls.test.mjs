// End-to-end check of the schema, RLS policies and lib/core SQL against a local Postgres.
//   supabase/tests/run.sh   (creates a scratch database, applies the stub + migrations, runs this file)
import assert from 'node:assert/strict';
import pg from 'pg';

const admin = await import('@/lib/core/admin');
const data = await import('@/lib/core/data');
const renter = await import('@/lib/core/renter');
const apply = await import('@/lib/core/apply');
const applications = await import('@/lib/core/applications');
const crm = await import('@/lib/core/crm');
const documents = await import('@/lib/core/documents');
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
const otherBoss = await makeUser('other@example.test', 'Other Boss');
const helper = await makeUser('helper@example.test', 'Helper');
// Organization A: Boss (admin), Host and Helper (landlords). Organization B: Other Boss (admin).
const orgA = (await direct.query("INSERT INTO public.organizations (name, slug) VALUES ('Org A', 'org-a') RETURNING id")).rows[0].id;
const orgB = (await direct.query("INSERT INTO public.organizations (name, slug) VALUES ('Org B', 'org-b') RETURNING id")).rows[0].id;
await direct.query(
  `INSERT INTO public.memberships (org_id, user_id, role) VALUES ($1, $2, 'admin'), ($1, $3, 'landlord'), ($1, $4, 'landlord'), ($5, $6, 'admin')`,
  [orgA, boss.sub, host.sub, helper.sub, orgB, otherBoss.sub]
);

let propertyId;
let unitId;
let tenantId;
let chargeId;
let workOrderId;

await step('new auth users get a profile', async () => {
  const { rows } = await direct.query(`SELECT username FROM public.profiles WHERE email NOT LIKE '%@demo.timelesscarat.example' AND email NOT LIKE '%@tcp.demo' ORDER BY username`);
  assert.equal(rows.length, 7);
  assert.equal((await as(boss, () => data.getSessionUser())).role, 'admin');
  assert.equal((await as(host, () => data.getSessionUser())).role, 'landlord');
  assert.equal((await as(riley, () => data.getSessionUser())).role, 'user');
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
  await rejects(as(stranger, () => admin.getTenants()), /Only administrators/);
  await rejects(as(riley, () => crm.getLeads()), /Only administrators/);
  assert.equal((await as(riley, () => sql.query('SELECT * FROM public.crm_leads'))).length, 0);
});

await step('admin runs the portfolio: tenant, lease, charges, payment, vendor, ticket', async () => {
  ({ id: tenantId } = await as(boss, () =>
    admin.addTenant({ firstName: 'Riley', lastName: 'Renter', email: 'RILEY@example.test' })
  ));
  // At Riley's next sign-in the server links the tenant record to the confirmed email (tenant membership).
  await direct.query('SELECT private.link_tenant_accounts($1)', [riley.sub]);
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
  for (const fn of ['getLandlords', 'getUnits', 'getListingsForUnits', 'getPortfolio', 'getVacancies', 'getTenants', 'getLeases', 'getApplications', 'getVendors', 'getWorkOrders']) {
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
  await rejects(
    as(riley, () => sql.run("INSERT INTO public.memberships (org_id, user_id, role) VALUES (?, auth.uid(), 'admin')", [orgA])),
    /row-level security/
  );
  assert.equal(await as(riley, () => sql.run("UPDATE public.memberships SET role = 'admin' WHERE user_id = auth.uid()")), 0);
  assert.equal(await as(host, () => sql.run("UPDATE public.memberships SET role = 'admin' WHERE user_id = auth.uid()")), 0);
  await as(riley, () => sql.run("UPDATE public.profiles SET username = 'Riles' WHERE id = auth.uid()"));
  assert.equal((await as(riley, () => data.getSessionUser())).name, 'Riles');
});

await step('org admins manage memberships of their own organization only', async () => {
  assert.equal(await as(boss, () => sql.run("UPDATE public.memberships SET role = 'admin' WHERE user_id = ?", [host.sub])), 1);
  assert.equal(await as(boss, () => sql.run("UPDATE public.memberships SET role = 'landlord' WHERE user_id = ?", [host.sub])), 1);
  assert.equal(await as(otherBoss, () => sql.run("UPDATE public.memberships SET role = 'tenant' WHERE user_id = ?", [host.sub])), 0);
  assert.equal(await as(boss, () => sql.run('DELETE FROM public.memberships WHERE user_id = auth.uid()')), 0);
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
  // Live path of the quick form (lib/actions/custom-apply.js): draft + sign as the applicant, the server
  // attaches the Plaid result it read itself, then the applicant submits.
  const applicationId = await as(applicant, () =>
    apply.prepareQuickApplication({
      firstName: 'Ann', lastName: 'Applicant', email: 'apply@example.test', unitId: unitB.id, consent: true,
      identity: { status: 'verified', method: 'plaid_identity' },
    })
  );
  const result = { applicationId };
  await rejects(
    as(applicant, () => sql.run("UPDATE public.applications SET idv_status = 'verified' WHERE id = ?", [applicationId])),
    /verification|server|cannot|not allowed|Only/i
  );
  const [mine] = await as(applicant, () => apply.getMyApplications());
  assert.equal(mine.idv_status, 'not_started', 'browser-supplied verification must be discarded');
  await rejects(as(applicant, () => applications.submitApplicationDraft(applicationId)), /identity/i);
  await as(applicant, () =>
    elevated(() => sql.run("UPDATE public.applications SET idv_status = 'verified', idv_checked_at = now() WHERE id = ?", [applicationId]))
  );
  await as(applicant, () => applications.submitApplicationDraft(applicationId));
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

await step('cross-tenant isolation: organization B sees nothing of organization A', async () => {
  const tables = ['properties', 'units', 'tenants', 'leases', 'rent_charges', 'payments', 'payment_attempts', 'vendors',
    'work_orders', 'work_order_events', 'applications', 'crm_leads', 'crm_activities', 'audit_log'];
  for (const table of tables) {
    const rows = await as(otherBoss, () => sql.query(`SELECT * FROM public.${table} WHERE org_id = ?`, [orgA]));
    // Published listings and their vacant units are a public marketplace; everything else must be empty.
    if (table === 'properties' || table === 'units') {
      assert.ok(rows.every((r) => table === 'units' ? ['vacant', 'turnover'].includes(r.status) : r.listing_status === 'published'), table);
    } else {
      assert.equal(rows.length, 0, table);
    }
  }
  assert.equal((await as(otherBoss, () => admin.getTenants())).length, 0);
  assert.equal((await as(otherBoss, () => admin.getLeases())).length, 0);
  assert.equal((await as(otherBoss, () => crm.getLeads())).length, 0);
  // Asking for organization A as the "current" organization does not work without a membership there.
  const spoof = await withUser(otherBoss, () => sql.one('SELECT private.current_org_id() AS org'), { orgId: orgA });
  assert.equal(spoof.org, orgB);
  const forced = await withUser(otherBoss, async () => {
    await sql.one("SELECT set_config('app.org_id', ?, true)", [orgA]);
    return sql.one('SELECT private.current_org_id() AS org, (SELECT COUNT(*) FROM public.tenants) AS tenants');
  });
  assert.equal(forced.org, null);
  assert.equal(forced.tenants, 0);
  // Writes into A's records are refused.
  assert.equal(await as(otherBoss, () => sql.run("UPDATE public.properties SET name = 'X' WHERE id = ?", [propertyId])), 0);
  await rejects(
    as(otherBoss, () => sql.run("INSERT INTO public.leases (unit_id, start_date, end_date) VALUES (?, '2026-01-01', '2026-12-31')", [unitId])),
    /row-level security|organization/
  );
  await rejects(
    as(otherBoss, () => sql.run("INSERT INTO public.tenants (org_id, first_name, last_name) VALUES (?, 'X', 'Y')", [orgA])),
    /row-level security|organization/
  );
  // org_id can never be moved.
  await rejects(as(boss, () => sql.run('UPDATE public.vendors SET org_id = ?', [orgB])), /org_id cannot change/);
});

await step('ABAC: landlords see only the properties they own or are assigned', async () => {
  assert.equal((await as(helper, () => admin.getTenants())).length, 0);
  assert.equal((await as(helper, () => sql.query('SELECT * FROM public.leases'))).length, 0);
  assert.equal((await as(helper, () => sql.query('SELECT * FROM public.rent_charges'))).length, 0);
  assert.ok((await as(host, () => sql.query('SELECT * FROM public.leases'))).length >= 1);
  await as(boss, () => sql.run('UPDATE public.memberships SET property_ids = ARRAY[?]::uuid[] WHERE user_id = ?', [propertyId, helper.sub]));
  assert.ok((await as(helper, () => sql.query('SELECT * FROM public.leases'))).length >= 1);
  assert.ok((await as(helper, () => admin.getTenants())).length >= 1);
  // Landlords cannot see organization-wide records such as tenants without a lease on their properties.
  await as(boss, () => admin.addTenant({ firstName: 'No', lastName: 'Lease' }));
  assert.ok(!(await as(helper, () => admin.getTenants())).some((t) => t.last_name === 'Lease'));
  // A landlord cannot list into an organization they are not in.
  await rejects(
    as(helper, () => sql.run("INSERT INTO public.properties (org_id, owner, name, type, beds, baths, square_feet) VALUES (?, auth.uid(), 'x', 'House', 1, 1, 1)", [orgB])),
    /row-level security|organization/
  );
});

await step('audit trail: written by triggers, readable by org admins, append-only', async () => {
  const mine = await as(boss, () => sql.query("SELECT * FROM public.audit_log WHERE table_name = 'public.leases'"));
  assert.ok(mine.length >= 1);
  assert.ok(mine.every((r) => r.org_id === orgA && r.actor));
  assert.equal((await as(otherBoss, () => sql.query('SELECT * FROM public.audit_log WHERE org_id = ?', [orgA]))).length, 0);
  assert.equal((await as(riley, () => sql.query('SELECT * FROM public.audit_log'))).length, 0);
  await rejects(as(boss, () => sql.run('DELETE FROM public.audit_log')), /permission denied/);
  await rejects(withService(() => sql.run('UPDATE public.audit_log SET actor = NULL')), /permission denied/);
  await rejects(withService(() => sql.run('DELETE FROM public.audit_log')), /permission denied/);
  await as(riley, () => sql.one("SELECT private.log_access('assistant:get_my_lease', '{}'::jsonb)"));
  const access = await direct.query("SELECT * FROM public.audit_log WHERE action = 'ACCESS' AND actor = $1", [riley.sub]);
  assert.equal(access.rows.length, 1);
  assert.equal(access.rows[0].org_id, orgA);
});

await step('database webhooks: signed, minimal payloads once configured', async () => {
  await direct.query("SELECT vault.create_secret('https://app.example.test/api/webhooks/supabase', 'app_webhook_url')");
  await direct.query("SELECT vault.create_secret('whsec_test', 'app_webhook_secret')");
  await as(boss, () => admin.recordPayment(chargeId, { amount: '10', paidOn: admin.todayIso(), method: 'cash' }));
  const { rows } = await direct.query('SELECT url, body, headers FROM net.requests ORDER BY id DESC LIMIT 1');
  assert.equal(rows[0].url, 'https://app.example.test/api/webhooks/supabase');
  assert.equal(rows[0].body.table, 'payments');
  assert.equal(rows[0].body.record.amount_cents, 1000);
  assert.ok(!('reference' in rows[0].body.record));
  const { createHmac } = await import('node:crypto');
  const { rows: [text] } = await direct.query('SELECT $1::jsonb::text AS t', [JSON.stringify(rows[0].body)]);
  assert.equal(rows[0].headers['X-Webhook-Signature'], createHmac('sha256', 'whsec_test').update(text.t).digest('hex'));
});

await step('SRG: functions pin search_path, none executable by PUBLIC', async () => {
  const { rows } = await direct.query(`
    SELECT p.oid::regprocedure::text AS fn, p.proconfig,
      EXISTS (SELECT 1 FROM aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) a
              WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE') AS public_exec
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname IN ('public', 'private')`);
  assert.ok(rows.length > 20);
  for (const row of rows) {
    assert.ok((row.proconfig ?? []).some((c) => c.startsWith('search_path=')), `${row.fn} has no pinned search_path`);
    assert.equal(row.public_exec, false, `${row.fn} is executable by PUBLIC`);
  }
});

await step('SRG: verification results are encrypted at rest; retention purge runs', async () => {
  await withService(() => sql.one("SELECT private.save_applicant_check(?, 'identity', 'verified', ?::jsonb)", [riley.sub, JSON.stringify({ name: 'Riley Secret' })]));
  const raw = await direct.query('SELECT encode(result_enc, \'escape\') AS raw FROM private.applicant_checks WHERE profile_id = $1', [riley.sub]);
  assert.ok(!raw.rows[0].raw.includes('Riley Secret'));
  const [check] = await withService(() => sql.query("SELECT * FROM private.applicant_checks_for(?, interval '1 day')", [riley.sub]));
  assert.equal(check.result.name, 'Riley Secret');
  await rejects(as(riley, () => sql.query("SELECT * FROM private.applicant_checks_for(?, interval '1 day')", [riley.sub])), /permission denied/);
  const purged = await withService(() => sql.one('SELECT private.purge_expired() AS r'));
  assert.equal(typeof purged.r.audit_log, 'number');
  await rejects(direct.query('TRUNCATE public.audit_log'), /cannot be truncated/);
  await rejects(direct.query('DELETE FROM public.audit_log'), /retention period/);
  await rejects(as(boss, () => admin.addVendor({ name: 'x'.repeat(300) })), /./);
});

await step('SRG: tenant PII and verification details are field-encrypted, readable through the app', async () => {
  await as(boss, () => admin.updateTenant(tenantId, { firstName: 'Riley', lastName: 'Renter', email: 'riley@example.test', emergencyContact: 'Mom 555-0100' }));
  const stored = await direct.query('SELECT emergency_contact FROM public.tenants WHERE id = $1', [tenantId]);
  assert.match(stored.rows[0].emergency_contact, /^pgp:t:/);
  const viaApp = (await as(boss, () => admin.getTenants())).find((t) => t.id === tenantId);
  assert.equal(viaApp.emergency_contact, 'Mom 555-0100');
  const apps = await direct.query("SELECT idv_json FROM public.applications WHERE idv_json IS NOT NULL LIMIT 1");
  if (apps.rows.length) assert.match(String(apps.rows[0].idv_json), /^pgp:j:/);
  const leads = await direct.query("SELECT verification_json FROM public.crm_leads WHERE verification_json IS NOT NULL");
  assert.ok(leads.rows.every((r) => /^pgp:j:/.test(String(r.verification_json))));
  await rejects(as(null, () => sql.one("SELECT private.decrypt_pii(ARRAY['x'])")), /permission denied/);
});

await step('SRG: auditor role reads the audit log only; auth events sync', async () => {
  const auditor = await makeUser('auditor@example.test', 'Auditor');
  await direct.query("INSERT INTO public.memberships (org_id, user_id, role) VALUES ($1, $2, 'auditor')", [orgA, auditor.sub]);
  assert.ok((await as(auditor, () => sql.query('SELECT * FROM public.audit_log'))).length > 0);
  for (const table of ['tenants', 'leases', 'payments', 'applications', 'crm_leads', 'vendors']) {
    assert.equal((await as(auditor, () => sql.query(`SELECT * FROM public.${table}`))).length, 0, table);
  }
  await rejects(as(auditor, () => admin.getTenants()), /Only administrators/);
  const n = await withService(() => sql.one('SELECT private.sync_auth_events() AS n'));
  assert.equal(typeof n.n, 'number');
});

await step('assistant tools: tool token binds the user; queries run under RLS; calls are audited', async () => {
  process.env.ASSISTANT_TOOL_SECRET = 'test-secret-test-secret-test-secret-123';
  const { mintToolToken, verifyToolToken } = await import('@/lib/server/assistant-token');
  const { runTool } = await import('@/lib/server/assistant-tools');
  const token = mintToolToken({ sub: riley.sub, email: riley.email, org: orgA });
  const id = verifyToolToken(token);
  assert.equal(id.sub, riley.sub);
  assert.equal(verifyToolToken(token.slice(0, -2) + 'xx'), null);
  assert.equal(verifyToolToken(token.replace(/^tct1\.[^.]+/, 'tct1.' + Buffer.from(JSON.stringify({ sub: boss.sub, exp: 9e9 })).toString('base64url'))), null);
  const claims = { sub: id.sub, email: id.email, role: 'authenticated' };
  // (The lease was ended earlier in this run, so the balance tool is the one with data.)
  const balance = await withUser(claims, () => runTool('my_balance', {}), { orgId: id.org });
  assert.equal(balance.found, true);
  assert.match(balance.balance_due, /^\$/);
  const denied = await withUser(claims, () => runTool('portfolio_overview', {}), { orgId: id.org });
  assert.equal(denied.allowed, false);
  const bossView = await withUser(boss, () => runTool('portfolio_overview', {}), { orgId: orgA });
  assert.equal(bossView.allowed, true);
  assert.ok(bossView.total_units >= 1);
  // Organization B's admin gets B's (empty) portfolio, never A's.
  const other = await withUser(otherBoss, () => runTool('open_work_orders', {}), { orgId: orgA });
  assert.equal(other.work_orders.length, 0);
  const strangerLease = await withUser(stranger, () => runTool('my_lease', {}));
  assert.equal(strangerLease.found, false);
  const logged = await direct.query("SELECT count(*)::int AS n FROM public.audit_log WHERE table_name LIKE 'assistant:%'");
  assert.ok(logged.rows[0].n >= 5);
});

await step('document library: tenant A cannot see tenant B documents', async () => {
  const sam = await makeUser('sam@example.test', 'Sam');
  const samTenant = await as(boss, () => admin.addTenant({ firstName: 'Sam', lastName: 'Other', email: 'sam@example.test' }));
  await direct.query('SELECT private.link_tenant_accounts($1)', [sam.sub]);
  const rileyDoc = await as(riley, () =>
    documents.createDocumentRecord({ title: 'Riley rent receipt', category: 'receipt', vendorName: 'Riley', amountCents: 150000 })
  );
  const samDoc = await as(sam, () =>
    documents.createDocumentRecord({ title: 'Sam rent receipt', category: 'receipt', vendorName: 'Sam', amountCents: 120000 })
  );
  const rileySees = await as(riley, () => documents.listDocuments());
  const samSees = await as(sam, () => documents.listDocuments());
  assert.ok(rileySees.some((d) => d.id === rileyDoc.id));
  assert.ok(!rileySees.some((d) => d.id === samDoc.id), 'Riley must not see Sam\'s receipt');
  assert.ok(samSees.some((d) => d.id === samDoc.id));
  assert.ok(!samSees.some((d) => d.id === rileyDoc.id), 'Sam must not see Riley\'s receipt');
  assert.equal((await as(sam, () => documents.getDocument(rileyDoc.id))), null);
});

await step('document library: contractors see project documents by escrow scope, or shares', async () => {
  const builder = await makeUser('builder@example.test', 'Builder');
  const sparky = await makeUser('sparky@example.test', 'Sparky');
  await direct.query(
    "INSERT INTO public.memberships (org_id, user_id, role) VALUES ($1, $2, 'contractor'), ($1, $3, 'subcontractor')",
    [orgA, builder.sub, sparky.sub]
  );
  const ownerId = (await direct.query("SELECT user_id FROM public.memberships WHERE org_id = $1 AND role = 'admin' LIMIT 1", [orgA])).rows[0].user_id;
  const propertyId = (await direct.query(
    `INSERT INTO public.properties (org_id, owner, name, type, beds, baths, square_feet, street, city, state)
     VALUES ($1, $2, 'Docs Project House', 'House', 2, 1, 900, '100 Sample St', 'St. Louis', 'MO') RETURNING id`,
    [orgA, ownerId]
  )).rows[0].id;
  const gc = (await direct.query(
    "INSERT INTO public.contractors (org_id, user_id, company_name, kind, status) VALUES ($1, $2, 'Docs GC', 'general', 'active') RETURNING id",
    [orgA, builder.sub]
  )).rows[0].id;
  const sub = (await direct.query(
    "INSERT INTO public.contractors (org_id, user_id, parent_id, company_name, kind, trade, status) VALUES ($1, $2, $3, 'Docs Electric', 'sub', 'electrical', 'active') RETURNING id",
    [orgA, sparky.sub, gc]
  )).rows[0].id;
  const projectId = (await direct.query(
    "INSERT INTO public.escrow_projects (property_id, gc_contractor_id, title, contract_cents, status) VALUES ($1, $2, 'Docs kitchen', 1000000, 'active') RETURNING id",
    [propertyId, gc]
  )).rows[0].id;
  await direct.query("INSERT INTO public.project_members (project_id, contractor_id, role) VALUES ($1, $2, 'gc'), ($1, $3, 'sub')", [projectId, gc, sub]);
  const [mineMs, otherMs] = (await direct.query(
    `INSERT INTO public.milestones (project_id, position, title, amount_cents, assignee_contractor_id)
     VALUES ($1, 1, 'Wiring', 500000, $2), ($1, 2, 'Cabinets', 500000, NULL) RETURNING id`,
    [projectId, sub]
  )).rows.map((r) => r.id);

  const orgWide = await as(boss, () => documents.createDocumentRecord({ title: 'Internal lease packet', category: 'lease' }));
  const projectDoc = await as(boss, () => documents.createDocumentRecord({ title: 'Kitchen contract', category: 'contract', projectId }));
  const wiringDoc = await as(boss, () =>
    documents.createDocumentRecord({ title: 'Wiring inspection', category: 'inspection', projectId, milestoneId: mineMs })
  );
  const cabinetDoc = await as(boss, () =>
    documents.createDocumentRecord({ title: 'Cabinet invoice', category: 'invoice', projectId, milestoneId: otherMs })
  );
  // The GC sees every file on its project; the sub only files on milestones in its scope.
  const gcSees = (await as(builder, () => documents.listDocuments())).map((d) => d.id);
  assert.ok([projectDoc.id, wiringDoc.id, cabinetDoc.id].every((id) => gcSees.includes(id)), 'GC sees the project files');
  assert.ok(!gcSees.includes(orgWide.id), 'contractor should not see unrelated org documents');
  const subSees = (await as(sparky, () => documents.listDocuments())).map((d) => d.id);
  const subDirect = (await as(sparky, () => sql.query('SELECT id FROM public.documents'))).map((d) => d.id);
  assert.ok(subDirect.includes(wiringDoc.id), 'sub sees its milestone file');
  assert.ok(!subDirect.includes(cabinetDoc.id) && !subDirect.includes(projectDoc.id), 'RLS hides out-of-scope project files from the sub');
  assert.ok(!subSees.includes(cabinetDoc.id));
  // A sub cannot file a document against a milestone outside its scope.
  await rejects(
    as(sparky, () => documents.createDocumentRecord({ title: 'Sneaky', category: 'other', projectId, milestoneId: otherMs })),
    /row-level security|permission denied|not allowed|not part/i
  );
  await as(boss, () => documents.shareDocument(orgWide.id, { userId: builder.sub }));
  const afterShare = await as(builder, () => documents.listDocuments());
  assert.ok(afterShare.some((d) => d.id === orgWide.id), 'share should grant access');
});

await step('document library: storage paths are denied across organizations', async () => {
  const inA = await as(boss, () => documents.createDocumentRecord({ title: 'Org A file', category: 'other' }));
  const orgAId = (await direct.query('SELECT org_id FROM public.documents WHERE id = $1', [inA.id])).rows[0].org_id;
  const pathA = `${orgAId}/${inA.id}/1/file.pdf`;
  await as(boss, () => sql.run("UPDATE public.documents SET storage_path = ? WHERE id = ?", [pathA, inA.id]));
  const inserted = await as(boss, () =>
    sql.run("INSERT INTO storage.objects (bucket_id, name) VALUES ('documents', ?)", [pathA])
  );
  assert.equal(inserted, 1);
  const asA = await as(boss, () => sql.query("SELECT name FROM storage.objects WHERE bucket_id = 'documents' AND name = ?", [pathA]));
  assert.equal(asA.length, 1);
  const asB = await as(otherBoss, () => sql.query("SELECT name FROM storage.objects WHERE bucket_id = 'documents' AND name = ?", [pathA]));
  assert.equal(asB.length, 0, 'org B must not read org A storage objects');
  const spoofPath = `${orgB}/${inA.id}/1/file.pdf`;
  await rejects(
    as(otherBoss, () => sql.run("INSERT INTO storage.objects (bucket_id, name) VALUES ('documents', ?)", [spoofPath])),
    /row-level security|permission denied/,
  );
});

await step('assistant tool list_my_documents is scoped by RLS', async () => {
  process.env.ASSISTANT_TOOL_SECRET = 'test-secret-test-secret-test-secret-123';
  const { runTool } = await import('@/lib/server/assistant-tools');
  const mine = await withUser(riley, () => runTool('list_my_documents', {}), { orgId: orgA });
  assert.equal(mine.found, true);
  assert.ok(mine.documents.every((d) => !/Sam rent receipt/i.test(d.title)));
  assert.ok(mine.documents.some((d) => /Riley rent receipt/i.test(d.title)));
});


await step('demo mode: sample org is isolated from real organizations', async () => {
  const seeded = await direct.query('SELECT public.reset_demo_data() AS result');
  const result = seeded.rows[0].result;
  assert.equal(result.ok, true);
  const demoOrg = result.org_id;
  const landlordId = result.landlord;
  const tenantId = result.tenant;
  assert.ok(demoOrg && landlordId && tenantId, 'demo reset should provision the sample org and personas');
  const demoLandlord = {
    sub: landlordId,
    email: 'landlord@demo.timelesscarat.example',
    role: 'authenticated',
    app_metadata: { demo: true, demo_persona: 'landlord' },
  };
  const demoTenant = {
    sub: tenantId,
    email: 'tenant@demo.timelesscarat.example',
    role: 'authenticated',
    app_metadata: { demo: true, demo_persona: 'tenant' },
  };

  const listing = await withUser(
    demoLandlord,
    () => sql.one('SELECT id, name FROM public.properties WHERE org_id = ? ORDER BY name LIMIT 1', [demoOrg]),
    { orgId: demoOrg }
  );
  assert.ok(listing?.id, 'demo seed should include a listing');

  assert.equal((await withUser(demoLandlord, () => sql.one('SELECT private.is_demo_user() AS ok'), { orgId: demoOrg })).ok, true);
  assert.equal((await as(boss, () => sql.one('SELECT private.is_demo_user() AS ok'))).ok, false);

  assert.equal(await as(demoLandlord, () => data.getPropertyById(propertyId)), null, 'demo user must not see a real org listing');
  assert.equal(await as(boss, () => data.getPropertyById(listing.id)), null, 'real admin must not see a sample listing');
  assert.equal(await as(null, () => data.getPropertyById(listing.id)), null, 'anonymous visitors must not see sample listings');
  assert.ok(await withUser(demoLandlord, () => data.getPropertyById(listing.id), { orgId: demoOrg }), 'demo landlord should see the sample listing');

  const anonPage = await as(null, () => data.getProperties({}));
  const realListings = (await direct.query(
    `SELECT count(*)::int AS n FROM public.properties p JOIN public.organizations o ON o.id = p.org_id
      WHERE p.listing_status = 'published' AND NOT o.is_sample`
  )).rows[0].n;
  assert.equal(anonPage.total, realListings, 'anonymous marketplace must hide sample listings');
  const demoPage = await withUser(demoLandlord, () => data.getProperties({}), { orgId: demoOrg });
  assert.ok(demoPage.total >= 1, 'demo landlord should see sample listings');
  assert.ok(demoPage.properties.every((item) => /Hortense|Tower Grove|Cherokee/i.test(item.name)));

  const tenants = await withUser(demoLandlord, () => sql.query('SELECT * FROM public.tenants'), { orgId: demoOrg });
  assert.ok(tenants.length >= 1, 'demo landlord should see demo tenants');
  const strangerTenants = await as(stranger, () => sql.query('SELECT * FROM public.tenants WHERE org_id = ?', [demoOrg]));
  assert.equal(strangerTenants.length, 0, 'a real-org user must not see demo tenants');
  const demoSeesRealTenants = await withUser(demoTenant, () => sql.query('SELECT * FROM public.tenants WHERE org_id = ?', [orgA]), { orgId: orgA });
  assert.equal(demoSeesRealTenants.length, 0, 'a demo tenant must not see real-org tenants');

  await assert.rejects(
    () => direct.query("INSERT INTO public.memberships (org_id, user_id, role) VALUES ($1, $2, 'landlord')", [orgA, landlordId]),
    /sample organization|Demo accounts/i
  );
  await assert.rejects(
    () => direct.query("INSERT INTO public.memberships (org_id, user_id, role) VALUES ($1, $2, 'landlord')", [demoOrg, boss.sub]),
    /Only demo accounts/i
  );

  const again = await direct.query('SELECT public.reset_demo_data() AS result');
  assert.equal(again.rows[0].result.ok, true);
});

await direct.end();
console.log(`\n${passed} checks passed`);
process.exit(0);
