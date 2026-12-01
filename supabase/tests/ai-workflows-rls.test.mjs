// RLS / grants checks for the AI workflow tables (supabase/migrations/*_ai_workflows.sql).
//   supabase/tests/run.sh   (runs after rls.test.mjs on the same scratch database)
import assert from 'node:assert/strict';
import pg from 'pg';

const { withUser, withEngine, sql } = await import('@/lib/server/pg');

const direct = new pg.Client({ connectionString: process.env.DATABASE_URL });
await direct.connect();
const q = async (text, params) => (await direct.query(text, params)).rows;

let passed = 0;
async function step(name, work) {
  await work();
  passed += 1;
  console.log(`  ok  ${name}`);
}
const rejects = (promise, pattern = /permission denied|row-level security|violates|not allowed|Only the decision|already decided/) =>
  assert.rejects(promise, (error) => {
    assert.match(String(error.message), pattern);
    return true;
  });

async function makeUser(email) {
  const [row] = await q(`INSERT INTO auth.users (email, email_confirmed_at, raw_user_meta_data) VALUES ($1, now(), $2) RETURNING id`, [email, JSON.stringify({ username: email.split('@')[0] })]);
  return { sub: row.id, email, role: 'authenticated' };
}
const as = (claims, work) => withUser(claims, work);
const vec = (hot) => `[${Array.from({ length: 1536 }, (_, i) => (i === hot ? 1 : 0)).join(',')}]`;

// Fixture: org A (admin, landlord, two tenants), org B (admin, one tenant).
const sfx = Math.random().toString(36).slice(2, 8);
const aAdmin = await makeUser(`ai-admin-${sfx}@example.test`);
const aHost = await makeUser(`ai-host-${sfx}@example.test`);
const aRiley = await makeUser(`ai-riley-${sfx}@example.test`);
const aSam = await makeUser(`ai-sam-${sfx}@example.test`);
const bAdmin = await makeUser(`ai-badmin-${sfx}@example.test`);
const bTenant = await makeUser(`ai-btenant-${sfx}@example.test`);
const stranger = await makeUser(`ai-stranger-${sfx}@example.test`);
const [{ id: orgA }] = await q(`INSERT INTO public.organizations (name, slug) VALUES ('AI Org A', $1) RETURNING id`, [`ai-a-${sfx}`]);
const [{ id: orgB }] = await q(`INSERT INTO public.organizations (name, slug) VALUES ('AI Org B', $1) RETURNING id`, [`ai-b-${sfx}`]);
await q(
  `INSERT INTO public.memberships (org_id, user_id, role) VALUES ($1,$2,'admin'),($1,$3,'landlord'),($1,$4,'tenant'),($1,$5,'tenant'),($6,$7,'admin'),($6,$8,'tenant')`,
  [orgA, aAdmin.sub, aHost.sub, aRiley.sub, aSam.sub, orgB, bAdmin.sub, bTenant.sub]
);
const property = async (org, owner, name) =>
  (await q(`INSERT INTO public.properties (org_id, owner, name, type, beds, baths, square_feet, listing_status) VALUES ($1,$2,$3,'House',2,1,900,'published') RETURNING id`, [org, owner, name]))[0].id;
const pA = await property(orgA, aHost.sub, 'AI House A');
const pA2 = await property(orgA, aAdmin.sub, 'AI House A2 (admin-owned)');
const pB = await property(orgB, bAdmin.sub, 'AI House B');
const unit = async (org, prop) => (await q(`INSERT INTO public.units (org_id, property_id, name, bedrooms, market_rent_cents, status) VALUES ($1,$2,'1',2,150000,'occupied') RETURNING id`, [org, prop]))[0].id;
const uA = await unit(orgA, pA);
const uA2 = await unit(orgA, pA2);
const uB = await unit(orgB, pB);
const tenant = async (org, user, first) => (await q(`INSERT INTO public.tenants (org_id, user_id, first_name, last_name) VALUES ($1,$2,$3,'Test') RETURNING id`, [org, user, first]))[0].id;
const tRiley = await tenant(orgA, aRiley.sub, 'Riley');
const tSam = await tenant(orgA, aSam.sub, 'Sam');
const tB = await tenant(orgB, bTenant.sub, 'Bea');
const lease = async (org, u, t) =>
  (await q(`INSERT INTO public.leases (org_id, unit_id, tenant_id, start_date, end_date, rent_cents, late_fee_cents) VALUES ($1,$2,$3,'2026-01-01','2026-12-31',150000,7500) RETURNING id`, [org, u, t]))[0].id;
const lRiley = await lease(orgA, uA, tRiley);
const lSam = await lease(orgA, uA2, tSam);
const lB = await lease(orgB, uB, tB);

const chunk = async (org, prop, leaseId, kind, title, hot) =>
  (await q(
    `INSERT INTO public.document_chunks (org_id, property_id, lease_id, source_kind, title, chunk_index, content, content_sha256, embedding, embedding_model)
     VALUES ($1,$2,$3,$4,$5,0,$5,repeat('a',64),$6::extensions.vector,'test') RETURNING id`,
    [org, prop, leaseId, kind, title, vec(hot)]
  ))[0].id;
const cRileyLease = await chunk(orgA, pA, lRiley, 'lease', 'Riley lease', 1);
const cSamLease = await chunk(orgA, pA2, lSam, 'lease', 'Sam lease', 1);
const cRulesA = await chunk(orgA, pA, null, 'building_rules', 'House A rules', 2);
const cRulesA2 = await chunk(orgA, pA2, null, 'building_rules', 'House A2 rules', 2);
const cOrgFaq = await chunk(orgA, null, null, 'faq', 'Org A FAQ', 3);
const cB = await chunk(orgB, pB, lB, 'lease', 'Bea lease', 1);

const ids = (rows) => rows.map((r) => Number(r.id)).sort((x, y) => x - y);
const sorted = (...xs) => xs.map(Number).sort((x, y) => x - y);

await step('all twelve AI tables have RLS enabled and forced', async () => {
  const rows = await q(`SELECT relname FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname = ANY($1) AND relrowsecurity AND relforcerowsecurity`, [
    ['automation_settings', 'contact_consents', 'screening_criteria', 'prescreens', 'showings', 'asset_warranties', 'document_chunks', 'workflow_runs', 'workflow_steps', 'ai_runs', 'human_review_queue', 'communications'],
  ]);
  assert.equal(rows.length, 12);
});

await step('workflow_engine is NOLOGIN, not BYPASSRLS, not superuser', async () => {
  const [r] = await q(`SELECT rolcanlogin, rolbypassrls, rolsuper FROM pg_roles WHERE rolname = 'workflow_engine'`);
  assert.deepEqual(r, { rolcanlogin: false, rolbypassrls: false, rolsuper: false });
});

await step('tenant retrieval: own lease + own property rules + org FAQ only', async () => {
  const rows = await as(aRiley, () => sql.query('SELECT id FROM public.document_chunks'));
  assert.deepEqual(ids(rows), sorted(cRileyLease, cRulesA, cOrgFaq));
  const matched = await as(aRiley, () => sql.query(`SELECT id FROM public.match_document_chunks(?::extensions.vector, null, null, 10, 0)`, [vec(1)]));
  // Sam's lease has the same (perfect-match) embedding but must never come back for Riley.
  assert.deepEqual(ids(matched), sorted(cRileyLease, cRulesA, cOrgFaq));
  assert.ok(!ids(matched).includes(Number(cSamLease)));
});

await step('tenant cannot widen retrieval with parameters', async () => {
  // Asking for Sam's property and lease returns only the org-wide FAQ Riley may read anyway.
  const rows = await as(aRiley, () => sql.query(`SELECT id FROM public.match_document_chunks(?::extensions.vector, ?, ?, 10, -1)`, [vec(1), pA2, lSam]));
  assert.deepEqual(ids(rows), [Number(cOrgFaq)]);
});

await step('non-tenant signed-in user sees no chunks; other org sees none of org A', async () => {
  assert.deepEqual(await as(stranger, () => sql.query('SELECT id FROM public.document_chunks')), []);
  assert.deepEqual(ids(await as(bAdmin, () => sql.query('SELECT id FROM public.document_chunks'))), [Number(cB)]);
  assert.deepEqual(ids(await as(bTenant, () => sql.query('SELECT id FROM public.document_chunks'))), [Number(cB)]);
});

await step('landlord sees chunks of managed properties only; admin sees the whole org', async () => {
  assert.deepEqual(ids(await as(aHost, () => sql.query('SELECT id FROM public.document_chunks'))), sorted(cRileyLease, cRulesA));
  assert.deepEqual(ids(await as(aAdmin, () => sql.query('SELECT id FROM public.document_chunks'))), sorted(cRileyLease, cSamLease, cRulesA, cRulesA2, cOrgFaq));
});

await step('tenants cannot write chunks; landlord cannot write for an unmanaged property', async () => {
  await rejects(as(aRiley, () => sql.run(`INSERT INTO public.document_chunks (org_id, property_id, source_kind, title, chunk_index, content, content_sha256, embedding, embedding_model) VALUES (?, ?, 'faq', 'x', 0, 'x', repeat('a',64), ?::extensions.vector, 't')`, [orgA, pA, vec(0)])));
  await rejects(as(aHost, () => sql.run(`INSERT INTO public.document_chunks (org_id, property_id, source_kind, title, chunk_index, content, content_sha256, embedding, embedding_model) VALUES (?, ?, 'faq', 'x', 0, 'x', repeat('a',64), ?::extensions.vector, 't')`, [orgA, pA2, vec(0)])));
});

let reviewId;
await step('engine files a review item and a workflow run; it cannot delete either', async () => {
  const run = await withEngine(() => sql.one(`INSERT INTO public.workflow_runs (org_id, property_id, workflow, idempotency_key, trigger, input) VALUES (?, ?, 'rent_reminder', ?, 'cron', '{}') RETURNING id`, [orgA, pA, `t-${sfx}`]));
  const review = await withEngine(() =>
    sql.one(`INSERT INTO public.human_review_queue (org_id, property_id, tenant_id, kind, title, channel, draft_subject, draft_body, run_id) VALUES (?, ?, ?, 'formal_notice', 'Formal notice', 'email', 'Notice', 'Body with $1,500.00', ?) RETURNING id`, [orgA, pA, tRiley, run.id])
  );
  reviewId = review.id;
  await rejects(withEngine(() => sql.run('DELETE FROM public.workflow_runs WHERE id = ?', [run.id])));
  await rejects(withEngine(() => sql.run('DELETE FROM public.human_review_queue WHERE id = ?', [reviewId])));
  await rejects(withEngine(() => sql.run(`INSERT INTO public.workflow_runs (org_id, workflow, idempotency_key, trigger, input) VALUES (?, 'rent_reminder', ?, 'cron', '{}')`, [orgA, `t-${sfx}`])), /duplicate key|unique/);
});

await step('engine grants are narrow on existing tables', async () => {
  assert.ok((await withEngine(() => sql.query('SELECT id FROM public.leases WHERE id = ?', [lRiley]))).length === 1);
  await rejects(withEngine(() => sql.run('UPDATE public.leases SET rent_cents = 1 WHERE id = ?', [lRiley])));
  await rejects(withEngine(() => sql.run(`INSERT INTO public.tenants (org_id, first_name, last_name) VALUES (?, 'x', 'y')`, [orgA])));
  await rejects(withEngine(() => sql.query('SELECT * FROM public.audit_log LIMIT 1')));
  const [wo] = await q(`INSERT INTO public.work_orders (org_id, unit_id, tenant_id, title) VALUES ($1,$2,$3,'Leak') RETURNING id`, [orgA, uA, tRiley]);
  await withEngine(() => sql.run(`UPDATE public.work_orders SET priority = 'urgent' WHERE id = ?`, [wo.id]));
  await rejects(withEngine(() => sql.run(`UPDATE public.work_orders SET title = 'changed' WHERE id = ?`, [wo.id])));
});

await step('managers decide reviews: only decision fields, only while pending', async () => {
  await rejects(as(aAdmin, () => sql.run(`UPDATE public.human_review_queue SET draft_body = 'tampered' WHERE id = ?`, [reviewId])));
  await rejects(as(aAdmin, () => sql.run(`UPDATE public.human_review_queue SET kind = 'post_call' WHERE id = ?`, [reviewId])));
  const n = await as(aAdmin, () => sql.run(`UPDATE public.human_review_queue SET status = 'approved', final_body = 'Edited body' WHERE id = ? AND status = 'pending'`, [reviewId]));
  assert.equal(n.rowCount ?? n, 1);
  const [row] = await q('SELECT status, decided_by, decided_at FROM public.human_review_queue WHERE id = $1', [reviewId]);
  assert.equal(row.status, 'approved');
  assert.equal(row.decided_by, aAdmin.sub);
  assert.ok(row.decided_at);
  await rejects(as(aAdmin, () => sql.run(`UPDATE public.human_review_queue SET status = 'rejected' WHERE id = ?`, [reviewId])));
});

await step('review queue is invisible to tenants, strangers and other orgs', async () => {
  for (const who of [aRiley, stranger, bAdmin]) {
    assert.deepEqual(await as(who, () => sql.query('SELECT id FROM public.human_review_queue')), []);
    assert.deepEqual(await as(who, () => sql.query('SELECT id FROM public.workflow_runs')), []);
  }
  const updated = await as(bAdmin, () => sql.run(`UPDATE public.human_review_queue SET status = 'rejected' WHERE id = ?`, [reviewId]));
  assert.equal(updated.rowCount ?? updated, 0);
});

await step('tenant can escalate an FAQ question for themselves only', async () => {
  await as(aRiley, () => sql.run(`INSERT INTO public.human_review_queue (org_id, property_id, tenant_id, kind, title, channel, requested_by) VALUES (?, ?, ?, 'faq_escalation', 'Question', 'in_app', ?)`, [orgA, pA, tRiley, aRiley.sub]));
  await rejects(as(aRiley, () => sql.run(`INSERT INTO public.human_review_queue (org_id, tenant_id, kind, title, channel, requested_by) VALUES (?, ?, 'faq_escalation', 'Question', 'in_app', ?)`, [orgA, tSam, aRiley.sub])));
  await rejects(as(aRiley, () => sql.run(`INSERT INTO public.human_review_queue (org_id, tenant_id, kind, title, channel, requested_by) VALUES (?, ?, 'formal_notice', 'Notice', 'email', ?)`, [orgA, tRiley, aRiley.sub])));
});

await step('consent: tenants manage only their own row', async () => {
  await as(aRiley, () => sql.run(`INSERT INTO public.contact_consents (tenant_id, org_id, sms_consent_at, sms_consent_source) VALUES (?, ?, now(), 'test')`, [tRiley, orgA]));
  await rejects(as(aRiley, () => sql.run(`INSERT INTO public.contact_consents (tenant_id, org_id, sms_consent_at) VALUES (?, ?, now())`, [tSam, orgA])));
  assert.equal((await as(aSam, () => sql.query('SELECT tenant_id FROM public.contact_consents'))).length, 0);
  assert.equal((await as(aAdmin, () => sql.query('SELECT tenant_id FROM public.contact_consents'))).length, 1);
  assert.equal((await as(bAdmin, () => sql.query('SELECT tenant_id FROM public.contact_consents'))).length, 0);
});

await step('communications: tenant reads only own delivered messages; engine cannot delete', async () => {
  await withEngine(() =>
    sql.run(
      `INSERT INTO public.communications (org_id, property_id, tenant_id, recipient_kind, channel, purpose, body, status) VALUES
       (?, ?, ?, 'tenant', 'email', 'rent_friendly', 'sent one', 'sent'),
       (?, ?, ?, 'tenant', 'sms', 'rent_friendly', 'blocked one', 'blocked_no_consent'),
       (?, ?, ?, 'tenant', 'email', 'rent_friendly', 'sam', 'sent')`,
      [orgA, pA, tRiley, orgA, pA, tRiley, orgA, pA2, tSam]
    )
  );
  const mine = await as(aRiley, () => sql.query('SELECT body FROM public.communications'));
  assert.deepEqual(mine.map((r) => r.body), ['sent one']);
  assert.equal((await as(aHost, () => sql.query('SELECT id FROM public.communications'))).length, 2, 'landlord sees managed property only');
  assert.equal((await as(bAdmin, () => sql.query('SELECT id FROM public.communications'))).length, 0);
  await rejects(withEngine(() => sql.run('DELETE FROM public.communications')));
});

await step('ai_runs: users log their own calls (no run id); only managers read', async () => {
  await as(aRiley, () => sql.run(`INSERT INTO public.ai_runs (org_id, workflow, purpose, provider, model, input_sha256, status) VALUES (?, 'lease_qa', 'answer', 'none', 'none', repeat('b',64), 'ok')`, [orgA]));
  await rejects(as(aRiley, () => sql.run(`INSERT INTO public.ai_runs (org_id, workflow, purpose, provider, model, input_sha256, status) VALUES (?, 'lease_qa', 'answer', 'none', 'none', repeat('b',64), 'ok')`, [orgB])));
  assert.deepEqual(await as(aRiley, () => sql.query('SELECT id FROM public.ai_runs')), []);
  assert.equal((await as(aAdmin, () => sql.query('SELECT id FROM public.ai_runs'))).length >= 1, true);
});

await step('cross-org references are refused even for the engine', async () => {
  await rejects(
    withEngine(() => sql.run(`INSERT INTO public.communications (org_id, property_id, tenant_id, recipient_kind, channel, purpose, status) VALUES (?, ?, ?, 'tenant', 'email', 'x', 'queued')`, [orgA, pB, tB])),
    /organization|org|violates|denied/i
  );
});

await step('published screening criteria are public; anon cannot see prescreens', async () => {
  await q(`INSERT INTO public.screening_criteria (org_id, property_id) VALUES ($1, $2)`, [orgA, pA]);
  assert.equal((await withUser(null, () => sql.query('SELECT property_id FROM public.screening_criteria WHERE property_id = ?', [pA]))).length, 1);
  await rejects(withUser(null, () => sql.query('SELECT id FROM public.prescreens')));
});

// ---- Engine end-to-end (no AI provider, no Twilio/Resend: rules, templates and the communications log) ----
const { dispatchDbEvent } = await import('@/lib/workflows/dispatch');
const { runNow, scheduleDailyRent } = await import('@/lib/workflows/index');

await step('engine: "I smell gas" ticket -> emergency override, PM alerted, tenant told to call 911', async () => {
  await q(`UPDATE public.tenants SET phone = '314-555-0100', email = 'riley@example.test' WHERE id = $1`, [tRiley]);
  await q(`INSERT INTO public.automation_settings (org_id, pm_alert_email) VALUES ($1, 'pm@example.test')
           ON CONFLICT (org_id) DO UPDATE SET pm_alert_email = excluded.pm_alert_email`, [orgA]);
  await q(`INSERT INTO public.vendors (org_id, name, phone, on_call) VALUES ($1, 'Night Plumber', '314-555-0199', true)`, [orgA]);
  const [wo] = await q(`INSERT INTO public.work_orders (org_id, unit_id, tenant_id, title, description) VALUES ($1,$2,$3,'Stove','I smell gas near the stove') RETURNING id, org_id`, [orgA, uA, tRiley]);
  const runIds = await dispatchDbEvent({ type: 'INSERT', table: 'work_orders', record: wo });
  assert.equal(runIds.length, 1);
  assert.deepEqual(await dispatchDbEvent({ type: 'INSERT', table: 'work_orders', record: wo }), [], 'webhook retry is a no-op');
  await runNow(runIds[0]);
  const [run] = await q('SELECT status, output FROM public.workflow_runs WHERE id = $1', [runIds[0]]);
  assert.equal(run.status, 'succeeded', JSON.stringify(run));
  const [after] = await q('SELECT priority FROM public.work_orders WHERE id = $1', [wo.id]);
  assert.equal(after.priority, 'urgent');
  const comms = await q('SELECT recipient_kind, channel, status, body FROM public.communications WHERE run_id = $1 ORDER BY id', [runIds[0]]);
  assert.ok(comms.some((c) => c.recipient_kind === 'tenant' && c.channel === 'in_app' && /911/.test(c.body)), JSON.stringify(comms));
  assert.ok(comms.some((c) => c.recipient_kind === 'tenant' && c.channel === 'sms' && c.status === 'not_configured'), 'SMS consent ok, Twilio not configured');
  assert.ok(comms.some((c) => c.recipient_kind === 'manager' && c.channel === 'email'));
  assert.ok(comms.some((c) => c.recipient_kind === 'contractor' && c.channel === 'sms'));
  const [ai] = await q('SELECT safety_override, status FROM public.ai_runs WHERE run_id = $1', [runIds[0]]);
  assert.equal(ai.safety_override, true);
});

await step('engine: rent day 5 -> formal notice from the lease late fee waits for landlord approval', async () => {
  const now = new Date('2026-11-30T16:00:00Z'); // 10:00 AM America/Chicago
  await q(`INSERT INTO public.rent_charges (org_id, lease_id, period, due_date, amount_cents) VALUES ($1, $2, '2026-11', '2026-11-25', 150000)`, [orgA, lRiley]);
  await q(`UPDATE public.automation_settings SET last_rent_run_on = null WHERE org_id = $1`, [orgA]);
  const started = await scheduleDailyRent(withEngine, now);
  assert.ok(started.map(String).includes(String(orgA)));
  assert.deepEqual((await scheduleDailyRent(withEngine, now)).map(String).filter((o) => o === String(orgA)), [], 'once per local day');
  for (let i = 0; i < 10; i += 1) {
    const [due] = await q(`SELECT id FROM public.workflow_runs WHERE org_id = $1 AND workflow = 'rent_reminder' AND status = 'queued' LIMIT 1`, [orgA]);
    if (!due) break;
    await runNow(due.id);
  }
  const [review] = await q(`SELECT kind, status, draft_body FROM public.human_review_queue WHERE org_id = $1 AND kind = 'formal_notice' AND status = 'pending' ORDER BY id DESC LIMIT 1`, [orgA]);
  assert.ok(review, 'formal notice queued for approval');
  assert.match(review.draft_body, /\$75\.00/, 'late fee comes from the lease');
  assert.match(review.draft_body, /\$1,?500\.00/);
  const held = await q(`SELECT status FROM public.communications WHERE org_id = $1 AND purpose = 'rent_formal'`, [orgA]);
  assert.ok(held.length && held.every((c) => c.status === 'awaiting_approval'), JSON.stringify(held));
});

await step('engine: landlord edits + approves the notice -> review_send logs it and marks the item sent', async () => {
  const { start } = await import('@/lib/workflows/engine');
  const [review] = await q(`SELECT id, property_id FROM public.human_review_queue WHERE org_id = $1 AND kind = 'formal_notice' AND status = 'pending' ORDER BY id DESC LIMIT 1`, [orgA]);
  await as(aHost, () => sql.one(`UPDATE public.human_review_queue SET status = 'approved', final_body = ? WHERE id = ? AND status = 'pending' RETURNING id`, ['Edited notice: $1,500.00 is past due; lease late fee $75.00. Pay at https://example.test/renter', review.id]));
  const run = await start({ workflow: 'review_send', orgId: orgA, propertyId: review.property_id, trigger: 'manual', key: `review:${review.id}`, subjectTable: 'human_review_queue', subjectId: review.id, input: { review_id: review.id } });
  assert.equal(run.status ?? (await q('SELECT status FROM public.workflow_runs WHERE id = $1', [run.id]))[0].status, 'succeeded');
  const [after] = await q('SELECT status FROM public.human_review_queue WHERE id = $1', [review.id]);
  assert.equal(after.status, 'sent');
  const sent = await q(`SELECT channel, status, body FROM public.communications WHERE review_id = $1 AND status <> 'awaiting_approval' ORDER BY id`, [review.id]);
  assert.ok(sent.some((c) => c.channel === 'email' && /Edited notice/.test(c.body)), JSON.stringify(sent));
});

console.log(`\n${passed} AI workflow RLS and engine checks passed`);
await direct.end();
process.exit(0);
