import 'server-only';
import { detectHazards } from '@/lib/ai/safety';
import { sql } from '@/lib/server/pg';
import { PermanentError, defineWorkflow, enqueue, runNow, start } from '@/lib/workflows/engine';
import { normalizePhone, sendMessage } from '@/lib/workflows/notify';

// Conversation follow-ups: ElevenLabs post-call analysis, inbound SMS (Twilio) and sending approved review
// items. All three converge on the same tickets / review queue the in-app flows use.

const URGENCY_PRIORITY = { emergency: 'urgent', high: 'high', routine: 'normal', low: 'low' };

async function fileWorkOrder(db, { orgId, tenantId, unitId, title, description, priority }) {
  return db(async () => {
    const recent = await sql.one(
      `SELECT id FROM public.work_orders WHERE tenant_id = ? AND created_at > now() - interval '2 hours'
         AND status IN ('open', 'assigned', 'in_progress') ORDER BY created_at DESC LIMIT 1`,
      [tenantId]
    );
    if (recent) return { id: recent.id, existing: true };
    const row = await sql.one(
      `INSERT INTO public.work_orders (org_id, unit_id, tenant_id, title, description, priority, status) VALUES (?, ?, ?, ?, ?, ?, 'open') RETURNING id`,
      [orgId, unitId, tenantId, String(title).slice(0, 120) || 'Maintenance request', String(description ?? '').slice(0, 2000) || null, priority]
    );
    await sql.run(
      `INSERT INTO public.work_order_events (work_order_id, author_role, author_name, kind, body, internal) VALUES (?, 'system', 'Automation', 'created', ?, false)`,
      [row.id, 'Ticket created from your message to the assistant']
    );
    return { id: row.id, existing: false };
  });
}

async function tenantContext(orgId, userId) {
  return sql.one(
    `SELECT t.id AS tenant_id, t.user_id, l.unit_id, u.property_id FROM public.tenants t
     JOIN public.leases l ON l.tenant_id = t.id AND l.status = 'active' JOIN public.units u ON u.id = l.unit_id
     WHERE t.org_id = ? AND t.user_id = ? ORDER BY l.start_date DESC LIMIT 1`,
    [orgId, userId]
  );
}

defineWorkflow({
  name: 'post_call',
  steps: [
    {
      name: 'resolve',
      async run(ctx) {
        const t = await ctx.db(() => tenantContext(ctx.orgId, ctx.input.user_id));
        return t ?? { tenant_id: null };
      },
    },
    {
      name: 'act',
      async run(ctx) {
        const d = ctx.input.data ?? {};
        const t = ctx.results.resolve;
        const safety = detectHazards(`${d.summary ?? ''}\n${ctx.input.tenant_text ?? ''}`);
        const actions = [];
        if (t.tenant_id && (d.intent === 'maintenance' || safety.emergency) && !d.ticket_created) {
          const wo = await fileWorkOrder(ctx.db, {
            orgId: ctx.orgId, tenantId: t.tenant_id, unitId: t.unit_id,
            title: d.summary || (safety.emergency ? safety.hazards[0].label : 'Maintenance request from a call'),
            description: `From an assistant conversation (${ctx.input.conversation_id}). ${d.summary ?? ''}`,
            priority: safety.emergency ? 'urgent' : URGENCY_PRIORITY[d.urgency] ?? 'normal',
          });
          actions.push({ work_order_id: wo.id, existing: wo.existing });
          if (!wo.existing) {
            await start({
              workflow: 'maintenance_triage', orgId: ctx.orgId, propertyId: t.property_id, trigger: 'post_call', key: `wo:${wo.id}`,
              subjectTable: 'work_orders', subjectId: wo.id,
              input: { work_order_id: wo.id, source: 'voice', transcript: String(ctx.input.tenant_text ?? '').slice(0, 4000) },
            });
          }
        }
        const unresolved = ctx.input.evaluation?.issue_resolved === 'failure';
        if (d.frustrated === true || unresolved) {
          await ctx.db(() =>
            sql.run(
              `INSERT INTO public.human_review_queue (org_id, property_id, tenant_id, kind, priority, title, reason, channel, draft_subject, draft_body,
                 subject_table, subject_id, context, run_id)
               VALUES (?, ?, ?, 'post_call', ?, ?, ?, 'in_app', 'Following up on your call', ?, 'conversations', ?, ?::jsonb, ?)`,
              [ctx.orgId, t.property_id ?? null, t.tenant_id, d.frustrated ? 'high' : 'normal',
                `Follow up: assistant conversation ${String(ctx.input.conversation_id).slice(0, 60)}`,
                d.frustrated ? 'The caller sounded frustrated' : 'The assistant did not resolve the request',
                `Hi, this is your property manager following up on your conversation with our assistant about: ${d.summary ?? 'your request'}. How can we help?`,
                String(ctx.input.conversation_id).slice(0, 80), JSON.stringify({ summary: ctx.input.transcript_summary ?? d.summary ?? null, data: d }), ctx.runId]
            )
          );
          actions.push({ review: 'post_call' });
        }
        return { actions, safety_override: safety.emergency };
      },
    },
  ],
  summarize: (r) => r.act,
});

defineWorkflow({
  name: 'sms_inbound',
  steps: [
    {
      name: 'act',
      async run(ctx) {
        const i = ctx.input;
        const t = await ctx.db(() => sql.one(
          `SELECT t.id AS tenant_id, l.unit_id, u.property_id FROM public.tenants t
           JOIN public.leases l ON l.tenant_id = t.id AND l.status = 'active' JOIN public.units u ON u.id = l.unit_id
           WHERE t.id = ?`, [i.tenant_id]
        ));
        await ctx.db(() => sql.run(
          `INSERT INTO public.communications (org_id, property_id, tenant_id, recipient_kind, to_masked, direction, channel, purpose, body, status, provider, provider_message_id, run_id)
           VALUES (?, ?, ?, 'tenant', ?, 'inbound', 'sms', 'sms_inbound', ?, 'received', 'twilio', ?, ?)`,
          [ctx.orgId, t?.property_id ?? null, i.tenant_id, i.from_masked, String(i.body).slice(0, 5000), i.message_sid, ctx.runId]
        ));
        if (!t) return { stop: true, note: 'no active lease' };
        const safety = detectHazards(i.body);
        const wo = await fileWorkOrder(ctx.db, {
          orgId: ctx.orgId, tenantId: t.tenant_id, unitId: t.unit_id, title: String(i.body).split(/[.!?\n]/)[0].slice(0, 120),
          description: `By text message: ${i.body}`, priority: safety.emergency ? 'urgent' : 'normal',
        });
        const q = await enqueue({
          workflow: 'maintenance_triage', orgId: ctx.orgId, propertyId: t.property_id, trigger: 'sms', key: wo.existing ? `wo:${wo.id}:sms:${i.message_sid}` : `wo:${wo.id}`,
          subjectTable: 'work_orders', subjectId: wo.id, input: { work_order_id: wo.id, source: 'sms', transcript: String(i.body).slice(0, 4000) },
        });
        if (q.created) await runNow(q.id);
        return { work_order_id: wo.id, existing: wo.existing };
      },
    },
  ],
  summarize: (r) => r.act,
});

defineWorkflow({
  name: 'review_send',
  steps: [
    {
      name: 'send',
      async run(ctx) {
        const r = await ctx.db(() => sql.one(
          `SELECT q.*, t.email, t.phone, t.user_id FROM public.human_review_queue q LEFT JOIN public.tenants t ON t.id = q.tenant_id WHERE q.id = ?`,
          [ctx.input.review_id]
        ));
        if (!r || r.org_id !== ctx.orgId) throw new PermanentError('Review item not found');
        if (r.status !== 'approved') return { skipped: `status is ${r.status}` };
        const subject = r.final_subject || r.draft_subject || 'Message from your property manager';
        const body = r.final_body || r.draft_body;
        const base = { orgId: ctx.orgId, propertyId: r.property_id, tenantId: r.tenant_id, runId: ctx.runId, reviewId: r.id, recipientKind: 'tenant', purpose: r.kind === 'formal_notice' ? 'rent_formal' : r.kind };
        const sent = [];
        if (r.channel !== 'none' && body) {
          if (r.channel === 'email') sent.push((await sendMessage(ctx.db, { ...base, channel: 'email', to: r.email, subject, body })).status);
          if (r.channel === 'sms') sent.push((await sendMessage(ctx.db, { ...base, channel: 'sms', to: normalizePhone(r.phone), body })).status);
          sent.push((await sendMessage(ctx.db, { ...base, channel: 'in_app', userId: r.user_id, subject, body: body.slice(0, 2000), link: '/renter', dedupeKey: `review:${r.id}` })).status);
          if (r.kind === 'formal_notice' && r.context?.sms_body && !r.final_body) {
            sent.push((await sendMessage(ctx.db, { ...base, channel: 'sms', to: normalizePhone(r.phone), body: r.context.sms_body })).status);
          }
        }
        await ctx.db(async () => {
          await sql.run("UPDATE public.human_review_queue SET status = 'sent' WHERE id = ?", [r.id]);
          await sql.run("UPDATE public.communications SET status = 'cancelled' WHERE review_id = ? AND status = 'awaiting_approval'", [r.id]);
        });
        return { sent };
      },
    },
  ],
  summarize: (r) => r.send,
});
