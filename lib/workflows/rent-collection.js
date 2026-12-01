import 'server-only';
import { generateJson, recordAiRun } from '@/lib/ai/provider';
import { sql } from '@/lib/server/pg';
import { absoluteUrl } from '@/lib/site';
import { PermanentError, defineWorkflow, enqueue, runNow } from '@/lib/workflows/engine';
import { loadSettings, normalizePhone, sendMessage } from '@/lib/workflows/notify';
import { daysBetween, localParts } from '@/lib/workflows/time';
import { DRAFT_SCHEMA, checkDraft, fallbackDraft, stageFor } from '@/lib/workflows/rent-drafts';

// Rent collection and delinquency.
//   rent_collection (one run per organization per local day, 9:00 AM in the org's time zone) reads the ledger
//   with parameterized SQL and enqueues one rent_reminder per charge and stage (idempotent).
//   rent_reminder: recheck balance -> draft (model, validated; facts only from the lease/ledger) -> deliver.
//   Friendly reminders (default days 1 and 3) go out by email/SMS/in-app with a pay link. Formal notices
//   (default days 5 and 10) cite the late fee FROM THE LEASE RECORD and wait in the landlord review queue
//   unless the organization turned on automation_settings.formal_notice_auto_send.
//   payment_received (payments INSERT webhook): supersedes pending notices for that charge.

const cents = (value) => `$${(Number(value ?? 0) / 100).toFixed(2)}`;

async function openCharges(orgId, localDate) {
  return sql.query(
    `SELECT c.id AS charge_id, c.period, c.due_date, c.amount_cents, COALESCE(paid.total, 0) AS paid_cents,
            c.amount_cents - COALESCE(paid.total, 0) AS balance_cents, l.id AS lease_id, l.late_fee_cents, l.rent_cents,
            u.property_id, t.id AS tenant_id
     FROM public.rent_charges c
     JOIN public.leases l ON l.id = c.lease_id AND l.status = 'active'
     JOIN public.units u ON u.id = l.unit_id
     JOIN public.tenants t ON t.id = l.tenant_id
     LEFT JOIN LATERAL (SELECT SUM(p.amount_cents) AS total FROM public.payments p WHERE p.charge_id = c.id) paid ON true
     WHERE c.org_id = ? AND NOT c.waived AND c.due_date < ?::date
       AND c.amount_cents - COALESCE(paid.total, 0) > 0
       AND NOT EXISTS (SELECT 1 FROM public.payment_attempts a WHERE a.charge_id = c.id AND a.status IN ('pending', 'processing')
                       AND a.created_at > now() - interval '10 days')
     ORDER BY c.due_date
     LIMIT 2000`,
    [orgId, localDate]
  );
}

async function chargeFacts(chargeId) {
  return sql.one(
    `SELECT c.id AS charge_id, c.org_id, c.period, c.due_date, c.amount_cents, c.waived,
            c.amount_cents - COALESCE((SELECT SUM(p.amount_cents) FROM public.payments p WHERE p.charge_id = c.id), 0) AS balance_cents,
            l.id AS lease_id, l.late_fee_cents, l.rent_cents, l.due_day, u.name AS unit_name, u.property_id, pr.name AS property_name,
            t.id AS tenant_id, t.first_name, t.email, t.phone, t.user_id, o.name AS org_name
     FROM public.rent_charges c
     JOIN public.leases l ON l.id = c.lease_id
     JOIN public.units u ON u.id = l.unit_id
     JOIN public.properties pr ON pr.id = u.property_id
     JOIN public.tenants t ON t.id = l.tenant_id
     JOIN public.organizations o ON o.id = c.org_id
     WHERE c.id = ?`,
    [chargeId]
  );
}

defineWorkflow({
  name: 'rent_collection',
  steps: [
    {
      name: 'ledger',
      async run(ctx) {
        const { settings, charges } = await ctx.db(async () => {
          const s = await loadSettings(ctx.orgId);
          return { settings: s, charges: await openCharges(ctx.orgId, ctx.input.local_date) };
        });
        const plan = [];
        for (const charge of charges) {
          const daysLate = daysBetween(charge.due_date, ctx.input.local_date);
          const stage = stageFor(daysLate, settings);
          if (stage) plan.push({ charge_id: charge.charge_id, property_id: charge.property_id, days_late: daysLate, stage });
        }
        return { open_charges: charges.length, reminders: plan.length, plan: plan.slice(0, 500) };
      },
    },
    {
      name: 'enqueue',
      async run(ctx) {
        let created = 0;
        for (const item of ctx.results.ledger.plan ?? []) {
          const q = await enqueue({
            workflow: 'rent_reminder', orgId: ctx.orgId, propertyId: item.property_id, trigger: 'cron',
            key: `charge:${item.charge_id}:day:${item.days_late}`, subjectTable: 'rent_charges', subjectId: item.charge_id,
            input: { charge_id: item.charge_id, days_late: item.days_late, stage: item.stage, local_date: ctx.input.local_date },
          });
          if (q.created) created += 1;
        }
        return { enqueued: created };
      },
    },
  ],
  summarize: (r) => ({ open_charges: r.ledger?.open_charges, reminders: r.ledger?.reminders, enqueued: r.enqueue?.enqueued }),
});

defineWorkflow({
  name: 'rent_reminder',
  steps: [
    {
      name: 'recheck',
      async run(ctx) {
        const facts = await ctx.db(() => chargeFacts(ctx.input.charge_id));
        if (!facts || facts.org_id !== ctx.orgId) throw new PermanentError('Charge not found');
        if (facts.waived || facts.balance_cents <= 0) return { stop: true, skipped: 'paid or waived' };
        return {
          charge_id: facts.charge_id, lease_id: facts.lease_id, tenant_id: facts.tenant_id, user_id: facts.user_id,
          property_id: facts.property_id, first_name: facts.first_name, period: facts.period, due_date: facts.due_date,
          balance_cents: facts.balance_cents, rent_cents: facts.rent_cents, late_fee_cents: facts.late_fee_cents,
          property_name: facts.property_name, unit_name: facts.unit_name, org_name: facts.org_name,
        };
      },
    },
    {
      name: 'draft',
      async run(ctx) {
        const f = ctx.results.recheck;
        const stage = ctx.input.stage;
        const facts = {
          stage, days_late: ctx.input.days_late, first_name: f.first_name, period: f.period, due_date: f.due_date,
          balance: cents(f.balance_cents), late_fee: f.late_fee_cents > 0 ? cents(f.late_fee_cents) : null,
          property: f.property_name, unit: f.unit_name, org_name: f.org_name, pay_link: absoluteUrl('/renter'),
        };
        const system = `You write rent reminders for a property manager. Use ONLY the facts provided; never invent amounts,
dates, fees, laws or consequences. Tone: ${stage === 'formal' ? 'formal, factual and respectful (a written notice of an overdue balance)' : 'friendly and brief'}.
Follow fair debt collection practice: no threats, no harassment, no false urgency, no mention of arrest, police,
credit reporting, lawsuits or eviction, no discussion of the debt with anyone but the tenant. ${
          stage === 'formal'
            ? facts.late_fee ? `State that the lease provides for a late fee of ${facts.late_fee}.` : 'Do not mention any late fee.'
            : 'Do not mention late fees.'
        } Include the pay link. Offer to talk if they are having trouble paying. sms_body max 300 characters.`;
        const ai = await generateJson({ system, prompt: JSON.stringify(facts), schema: DRAFT_SCHEMA, maxTokens: 700, temperature: 0.3 });
        let draft = ai.ok ? ai.value : null;
        let problems = draft ? checkDraft(draft, { stage, balanceCents: f.balance_cents, lateFeeCents: f.late_fee_cents, rentCents: f.rent_cents, payLink: facts.pay_link }) : ['no model draft'];
        let source = 'model';
        if (problems.length) {
          draft = fallbackDraft(facts);
          source = 'template';
        }
        await ctx.db(() =>
          recordAiRun(sql.run, {
            orgId: ctx.orgId, runId: ctx.runId, propertyId: f.property_id, workflow: 'rent_reminder', purpose: `draft_${stage}`,
            meta: ai.meta, output: { source, problems }, confidence: source === 'model' ? 0.9 : null, status: ai.ok && source === 'model' ? 'ok' : 'fallback',
          })
        );
        problems = source === 'template' ? problems : [];
        return { ...draft, source, rejected_model_draft: problems };
      },
    },
    {
      name: 'deliver',
      async run(ctx) {
        const f = ctx.results.recheck;
        const d = ctx.results.draft;
        const stage = ctx.input.stage;
        const settings = await ctx.db(() => loadSettings(ctx.orgId));
        const contact = await ctx.db(() => sql.one('SELECT email, phone FROM public.tenants WHERE id = ?', [f.tenant_id]));
        const base = { orgId: ctx.orgId, propertyId: f.property_id, tenantId: f.tenant_id, runId: ctx.runId, recipientKind: 'tenant', purpose: `rent_${stage}` };
        if (stage === 'formal' && !settings.formal_notice_auto_send) {
          const review = await ctx.db(async () => {
            // A newer notice for the same charge replaces an older one still waiting.
            await sql.run(
              `UPDATE public.human_review_queue SET status = 'superseded' WHERE org_id = ? AND kind = 'formal_notice' AND status = 'pending'
                 AND subject_table = 'rent_charges' AND subject_id = ?`,
              [ctx.orgId, String(f.charge_id)]
            );
            const row = await sql.one(
              `INSERT INTO public.human_review_queue (org_id, property_id, tenant_id, kind, priority, title, reason, channel, draft_subject,
                 draft_body, subject_table, subject_id, context, run_id)
               VALUES (?, ?, ?, 'formal_notice', 'high', ?, ?, 'email', ?, ?, 'rent_charges', ?, ?::jsonb, ?) RETURNING id`,
              [ctx.orgId, f.property_id, f.tenant_id, `Formal notice: ${f.first_name ?? 'tenant'}, ${f.property_name} ${f.unit_name} (${cents(f.balance_cents)})`.slice(0, 200),
                `Rent for ${f.period} is ${ctx.input.days_late} days past due. Formal notices need approval (auto-send is off).`,
                d.subject, d.email_body, String(f.charge_id),
                JSON.stringify({ sms_body: d.sms_body, balance_cents: f.balance_cents, late_fee_cents: f.late_fee_cents, days_late: ctx.input.days_late, source: d.source }),
                ctx.runId]
            );
            await sql.run(
              `INSERT INTO public.communications (org_id, property_id, tenant_id, recipient_kind, channel, purpose, subject, body, status, review_id, run_id)
               VALUES (?, ?, ?, 'tenant', 'email', 'rent_formal', ?, ?, 'awaiting_approval', ?, ?)`,
              [ctx.orgId, f.property_id, f.tenant_id, d.subject, d.email_body, row.id, ctx.runId]
            );
            return row;
          });
          return { queued_for_review: review.id };
        }
        const results = [];
        results.push(await sendMessage(ctx.db, { ...base, channel: 'email', to: contact?.email, subject: d.subject, body: d.email_body }));
        results.push(await sendMessage(ctx.db, { ...base, channel: 'sms', to: normalizePhone(contact?.phone), body: d.sms_body }));
        results.push(await sendMessage(ctx.db, { ...base, channel: 'in_app', userId: f.user_id, subject: d.subject, body: d.sms_body, link: '/renter', dedupeKey: `wf:${ctx.runId}:inapp` }));
        return { sent: results.map((r) => r.status) };
      },
    },
  ],
  summarize: (r) => r.deliver ?? r.recheck,
});

defineWorkflow({
  name: 'payment_received',
  steps: [
    {
      name: 'supersede',
      async run(ctx) {
        return ctx.db(async () => {
          const pay = await sql.one('SELECT charge_id FROM public.payments WHERE id = ?', [ctx.input.payment_id]);
          if (!pay) return { skipped: 'payment not found' };
          const facts = await chargeFacts(pay.charge_id);
          if (!facts || facts.balance_cents > 0) return { charge_id: pay.charge_id, balance_cents: facts?.balance_cents ?? null, superseded: 0 };
          const n = await sql.run(
            `UPDATE public.human_review_queue SET status = 'superseded' WHERE org_id = ? AND status = 'pending'
               AND subject_table = 'rent_charges' AND subject_id = ?`,
            [ctx.orgId, String(pay.charge_id)]
          );
          await sql.run(
            `UPDATE public.communications SET status = 'cancelled' WHERE org_id = ? AND status IN ('held_quiet_hours', 'awaiting_approval')
               AND purpose LIKE 'rent_%' AND tenant_id = ?`,
            [ctx.orgId, facts.tenant_id]
          );
          await sql.run(
            `UPDATE public.workflow_runs SET status = 'cancelled', finished_at = now() WHERE org_id = ? AND workflow = 'rent_reminder'
               AND status = 'queued' AND subject_id = ?`,
            [ctx.orgId, String(pay.charge_id)]
          );
          return { charge_id: pay.charge_id, superseded: n };
        });
      },
    },
  ],
});

/**
 * Called by the scheduler tick: for every organization whose local time is past 9:00 and that has not run
 * today, starts one rent_collection run (idempotent on org + local date).
 */
export async function scheduleDailyRent(db, now = new Date()) {
  const orgs = await db(() =>
    sql.query(
      `SELECT o.id, COALESCE(s.timezone, 'America/Chicago') AS timezone, s.last_rent_run_on
       FROM public.organizations o LEFT JOIN public.automation_settings s ON s.org_id = o.id
       WHERE EXISTS (SELECT 1 FROM public.leases l WHERE l.org_id = o.id AND l.status = 'active')`
    )
  );
  const started = [];
  for (const org of orgs) {
    const local = localParts(now, org.timezone);
    if (local.hour < 9) continue;
    if (org.last_rent_run_on && String(org.last_rent_run_on).slice(0, 10) >= local.date) continue;
    const q = await enqueue({ workflow: 'rent_collection', orgId: org.id, trigger: 'cron', key: `rent:${org.id}:${local.date}`, input: { local_date: local.date } });
    await db(() =>
      sql.run(
        `INSERT INTO public.automation_settings (org_id, last_rent_run_on) VALUES (?, ?::date)
         ON CONFLICT (org_id) DO UPDATE SET last_rent_run_on = excluded.last_rent_run_on`,
        [org.id, local.date]
      )
    );
    if (q.created) {
      await runNow(q.id);
      started.push(org.id);
    }
  }
  return started;
}
