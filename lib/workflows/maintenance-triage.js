import 'server-only';
import { generateJson, recordAiRun } from '@/lib/ai/provider';
import { applySafetyOverride, detectHazards } from '@/lib/ai/safety';
import { sql } from '@/lib/server/pg';
import { PermanentError, defineWorkflow } from '@/lib/workflows/engine';
import { loadSettings, normalizePhone, sendMessage } from '@/lib/workflows/notify';

// Maintenance triage and contractor dispatch.
//   trigger: work_orders INSERT database webhook (app form, assistant tool, photo intake), Twilio SMS, ElevenLabs
//            post-call webhook; idempotency key "wo:<id>" so every path converges on one run per ticket.
//   steps:   context -> safety -> classify -> route
// The life-safety override (gas, CO, fire, sparking, flooding) is deterministic and always wins.

export const CATEGORIES = ['plumbing', 'electrical', 'hvac', 'appliance', 'structural', 'pest', 'locksmith', 'gas', 'fire_safety', 'water_leak', 'other'];
export const URGENCIES = ['emergency', 'high', 'routine', 'low'];

export const TRIAGE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['category', 'urgency', 'diy_fixable', 'diy_steps', 'summary', 'confidence'],
  properties: {
    category: { type: 'string', enum: CATEGORIES },
    urgency: { type: 'string', enum: URGENCIES },
    diy_fixable: { type: 'boolean' },
    diy_steps: { type: 'array', maxItems: 5, items: { type: 'string', minLength: 3, maxLength: 240 } },
    summary: { type: 'string', minLength: 3, maxLength: 300 },
    confidence: { type: 'number', minimum: 0, maximum: 1 },
  },
};

const SYSTEM = `You triage residential maintenance requests for a property manager.
Classify the request. Urgency: "emergency" = risk to life, safety or severe property damage now (gas, CO, fire,
sparking, flooding, no heat in freezing weather, sewage backup, break-in/door that will not lock);
"high" = essential service out (no hot water, toilet unusable, fridge dead, AC out in extreme heat);
"routine" = repair needed within days; "low" = cosmetic. Mark diy_fixable true ONLY for simple, safe tasks
a tenant can do without tools or risk (reset a GFCI or tripped breaker, replace an HVAC filter, plunge a
toilet, relight nothing). Never suggest DIY for gas, electrical panels, ladders over 6 ft, or anything wet
near electricity. diy_steps: at most 5 short steps, empty when not diy_fixable. Do not mention people,
protected characteristics, or blame. confidence: 0-1 for the classification.`;

// Category -> vendor/contractor trade used for dispatch.
const TRADE = {
  plumbing: ['plumbing', 'plumber'], water_leak: ['plumbing', 'plumber'], electrical: ['electrical', 'electrician'],
  hvac: ['hvac', 'hvac'], gas: ['plumbing', 'plumber'], appliance: ['general', 'handyman'], structural: ['carpentry', 'general'],
  pest: ['general', 'general'], locksmith: ['general', 'handyman'], fire_safety: ['electrical', 'electrician'], other: ['general', 'general'],
};
const RESPONSE_WINDOW = { emergency: 'within 2 hours', high: 'within 24 hours', routine: 'within 3 business days', low: 'within 7 days' };
const PRIORITY = { emergency: 'urgent', high: 'high', routine: 'normal', low: 'low' };
const PRIORITY_RANK = { low: 0, normal: 1, high: 2, urgent: 3 };

/** Rule-based fallback when no model is configured or the model output never validates. */
export function fallbackClassification(text) {
  const t = String(text ?? '').toLowerCase();
  const pick = (re) => re.test(t);
  const category = pick(/leak|drip|clog|toilet|sink|drain|faucet|pipe|water heater|shower/) ? 'plumbing'
    : pick(/outlet|breaker|light|switch|power|gfci/) ? 'electrical'
    : pick(/heat|furnace|\bac\b|air condition|thermostat|hvac/) ? 'hvac'
    : pick(/fridge|refrigerator|dishwasher|washer|dryer|oven|stove|microwave|disposal/) ? 'appliance'
    : pick(/roach|mice|mouse|rat|bug|ant|termite|bed ?bug/) ? 'pest'
    : pick(/lock|key|door won'?t/) ? 'locksmith'
    : 'other';
  const urgency = pick(/no heat|no water|no power|sewage|won'?t lock|broken window|toilet .*(overflow|unusable)/) ? 'high' : 'routine';
  return { category, urgency, diy_fixable: false, diy_steps: [], summary: String(text ?? '').slice(0, 280) || 'Maintenance request', confidence: 0.4 };
}

async function loadContext(workOrderId) {
  const wo = await sql.one(
    `SELECT w.id, w.org_id, w.unit_id, w.tenant_id, w.vendor_id, w.title, w.description, w.priority, w.status,
            u.name AS unit_name, u.property_id, p.name AS property_name, p.owner AS property_owner,
            t.first_name, t.email AS tenant_email, t.phone AS tenant_phone, t.user_id AS tenant_user_id
     FROM public.work_orders w
     LEFT JOIN public.units u ON u.id = w.unit_id
     LEFT JOIN public.properties p ON p.id = u.property_id
     LEFT JOIN public.tenants t ON t.id = w.tenant_id
     WHERE w.id = ?`,
    [workOrderId]
  );
  if (!wo) return null;
  const lease = wo.tenant_id
    ? await sql.one(
        `SELECT id, start_date, end_date, status FROM public.leases WHERE tenant_id = ? AND unit_id = ? ORDER BY start_date DESC LIMIT 1`,
        [wo.tenant_id, wo.unit_id]
      )
    : null;
  const warranties = wo.property_id
    ? await sql.query(
        `SELECT category, item, provider, provider_phone, expires_on FROM public.asset_warranties
         WHERE property_id = ? AND (unit_id IS NULL OR unit_id = ?) AND (expires_on IS NULL OR expires_on >= CURRENT_DATE)
         ORDER BY expires_on NULLS LAST LIMIT 10`,
        [wo.property_id, wo.unit_id]
      )
    : [];
  return { wo, lease, warranties };
}

/** On-call dispatch: escrow contractors (when that schema is installed) first, then vendors. Parameterized. */
async function pickOnCall(orgId, category) {
  const [trade, vendorCategory] = TRADE[category] ?? TRADE.other;
  const hasContractors = (await sql.one("SELECT to_regclass('public.contractors') IS NOT NULL AS ok"))?.ok;
  if (hasContractors) {
    const hasColumn = (await sql.one(
      "SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'contractors' AND column_name = 'on_call') AS ok"
    ))?.ok;
    if (hasColumn) {
      const c = await sql.one(
        `SELECT id, company_name AS name, phone, email, trade FROM public.contractors
         WHERE org_id = ? AND on_call AND status = 'active' AND (coi_expires_on IS NULL OR coi_expires_on >= CURRENT_DATE)
           AND trade IN (?, 'general')
         ORDER BY (trade = ?) DESC, on_call_rank, id LIMIT 1`,
        [orgId, trade, trade]
      );
      if (c) return { kind: 'contractor', ...c };
    }
  }
  const v = await sql.one(
    `SELECT id, name, phone, email, category FROM public.vendors
     WHERE org_id = ? AND on_call AND category IN (?, 'handyman', 'general')
     ORDER BY (category = ?) DESC, on_call_rank, id LIMIT 1`,
    [orgId, vendorCategory, vendorCategory]
  );
  return v ? { kind: 'vendor', ...v } : null;
}

async function managersOf(orgId, propertyId) {
  return sql.query(
    `SELECT m.user_id FROM public.memberships m
     LEFT JOIN public.properties p ON p.id = ?
     WHERE m.org_id = ? AND (m.role = 'admin' OR (m.role = 'landlord' AND (p.owner = m.user_id OR p.id = ANY (m.property_ids))))`,
    [propertyId, orgId]
  );
}

async function addEvent(workOrderId, kind, body, internal) {
  await sql.run(
    `INSERT INTO public.work_order_events (work_order_id, author_role, author_name, kind, body, internal) VALUES (?, 'system', 'Automation', ?, ?, ?)`,
    [workOrderId, kind, body.slice(0, 5000), internal]
  );
}

export const maintenanceTriage = defineWorkflow({
  name: 'maintenance_triage',
  steps: [
    {
      name: 'context',
      async run(ctx) {
        const loaded = await ctx.db(() => loadContext(ctx.input.work_order_id));
        if (!loaded) throw new PermanentError(`Work order ${ctx.input.work_order_id} not found`);
        if (loaded.wo.org_id !== ctx.orgId) throw new PermanentError('Work order belongs to another organization');
        const settings = await ctx.db(() => loadSettings(ctx.orgId));
        return {
          work_order_id: loaded.wo.id,
          title: loaded.wo.title,
          description: loaded.wo.description,
          priority: loaded.wo.priority,
          status: loaded.wo.status,
          unit_id: loaded.wo.unit_id,
          unit: loaded.wo.unit_name,
          property_id: loaded.wo.property_id,
          property: loaded.wo.property_name,
          tenant_id: loaded.wo.tenant_id,
          tenant_user_id: loaded.wo.tenant_user_id,
          tenant_first_name: loaded.wo.first_name,
          lease: loaded.lease ? { id: loaded.lease.id, status: loaded.lease.status, end_date: loaded.lease.end_date } : null,
          warranties: loaded.warranties,
          gas_utility_phone: settings.gas_utility_phone,
        };
      },
    },
    {
      name: 'safety',
      async run(ctx) {
        const c = ctx.results.context;
        const text = [c.title, c.description, ctx.input.transcript].filter(Boolean).join('\n');
        return detectHazards(text, { gasUtilityPhone: c.gas_utility_phone });
      },
    },
    {
      name: 'classify',
      async run(ctx) {
        const c = ctx.results.context;
        const safety = ctx.results.safety;
        if (ctx.input.followup) {
          return { category: ctx.input.previous_category ?? 'other', urgency: 'high', diy_fixable: false, diy_steps: [], summary: 'Tenant reports the problem persists after the DIY steps', confidence: 1, source: 'followup' };
        }
        const images = (ctx.ephemeral.images ?? []).slice(0, 3);
        const prompt = [
          `Ticket title: ${c.title}`,
          c.description ? `Description: ${c.description}` : null,
          ctx.input.transcript ? `Tenant's own words (${ctx.input.source ?? 'message'}):\n${String(ctx.input.transcript).slice(0, 4000)}` : null,
          c.warranties?.length ? `Active warranties at this property: ${c.warranties.map((w) => `${w.category}: ${w.item}`).join('; ')}` : null,
          images.length ? `${images.length} photo(s) attached.` : null,
        ].filter(Boolean).join('\n');
        const ai = await generateJson({ system: SYSTEM, prompt, images, schema: TRIAGE_SCHEMA });
        let classification = ai.ok ? ai.value : fallbackClassification(`${c.title} ${c.description ?? ''} ${ctx.input.transcript ?? ''}`);
        // Re-check the model's own summary too: if it describes a hazard, the override applies.
        const secondLook = detectHazards(classification.summary);
        const effectiveSafety = safety.emergency ? safety : secondLook;
        classification = applySafetyOverride(classification, effectiveSafety);
        await ctx.db(() =>
          recordAiRun(sql.run, {
            orgId: ctx.orgId, runId: ctx.runId, propertyId: c.property_id, workflow: 'maintenance_triage', purpose: images.length ? 'vision_triage' : 'triage',
            meta: ai.meta, output: classification, confidence: classification.confidence, safetyOverride: classification.safety_override,
            status: classification.safety_override ? 'override' : ai.ok ? 'ok' : 'fallback',
          })
        );
        return { ...classification, model_ok: ai.ok, photos: images.length };
      },
    },
    {
      name: 'route',
      async run(ctx) {
        const c = ctx.results.context;
        const k = ctx.results.classify;
        const safety = ctx.results.safety;
        const woId = c.work_order_id;
        const settings = await ctx.db(() => loadSettings(ctx.orgId));
        const base = { orgId: ctx.orgId, propertyId: c.property_id, tenantId: c.tenant_id, runId: ctx.runId };
        const tenantContact = await ctx.db(() => sql.one('SELECT email, phone FROM public.tenants WHERE id = ?', [c.tenant_id ?? 0]));
        const tenantPhone = normalizePhone(tenantContact?.phone);
        const link = '/renter';

        const newPriority = PRIORITY[k.urgency] ?? 'normal';
        const priority = PRIORITY_RANK[newPriority] > PRIORITY_RANK[c.priority] ? newPriority : c.priority;

        if (k.urgency === 'emergency') {
          const instructions = safety.instructions?.length ? safety.instructions : ['If anyone is in danger, call 911 now.'];
          const tenantText = `EMERGENCY - ${instructions.join(' ')} We have alerted your property manager and an on-call contractor about ticket #${woId}.`;
          const onCall = await ctx.db(async () => {
            const picked = await pickOnCall(ctx.orgId, k.category);
            await sql.run(
              `UPDATE public.work_orders SET priority = 'urgent', vendor_id = COALESCE(?::bigint, vendor_id),
                 status = CASE WHEN ?::bigint IS NOT NULL AND status = 'open' THEN 'assigned' ELSE status END WHERE id = ?`,
              [picked?.kind === 'vendor' ? picked.id : null, picked?.id ?? null, woId]
            );
            await addEvent(woId, 'emergency', tenantText, false);
            await addEvent(woId, 'triage', `AI triage: ${k.category}/${k.urgency}${k.safety_override ? ' (safety override)' : ''}. ${k.summary}${picked ? ` On-call ${picked.kind}: ${picked.name}.` : ' No on-call contractor configured.'}`, true);
            return picked;
          });
          await sendMessage(ctx.db, { ...base, recipientKind: 'tenant', channel: 'in_app', userId: c.tenant_user_id, subject: 'Emergency: safety first', body: tenantText, purpose: 'maintenance_emergency', urgent: true, link, dedupeKey: `wf:${ctx.runId}:tenant` });
          await sendMessage(ctx.db, { ...base, recipientKind: 'tenant', channel: 'sms', to: tenantPhone, body: tenantText, purpose: 'maintenance_emergency', urgent: true });
          const managers = await ctx.db(() => managersOf(ctx.orgId, c.property_id));
          const pmText = `EMERGENCY ticket #${woId} at ${c.property ?? 'property'} ${c.unit ?? ''}: ${k.summary} (${k.category}${k.safety_override ? ', safety override' : ''}). ${onCall ? `On-call ${onCall.kind} ${onCall.name}${onCall.phone ? ` ${onCall.phone}` : ''} selected.` : 'NO on-call contractor configured - dispatch manually.'}`;
          for (const m of managers) {
            await sendMessage(ctx.db, { ...base, tenantId: null, recipientKind: 'manager', channel: 'in_app', userId: m.user_id, subject: `Emergency ticket #${woId}`, body: pmText, purpose: 'maintenance_emergency', urgent: true, link: '/admin/maintenance', dedupeKey: `wf:${ctx.runId}:pm:${m.user_id}` });
          }
          if (settings.pm_alert_phone) await sendMessage(ctx.db, { ...base, tenantId: null, recipientKind: 'manager', channel: 'sms', to: settings.pm_alert_phone, body: pmText, purpose: 'maintenance_emergency', urgent: true });
          if (settings.pm_alert_email) await sendMessage(ctx.db, { ...base, tenantId: null, recipientKind: 'manager', channel: 'email', to: settings.pm_alert_email, subject: `EMERGENCY ticket #${woId}`, body: pmText, purpose: 'maintenance_emergency', urgent: true });
          if (settings.teams_alerts) await sendMessage(ctx.db, { ...base, tenantId: null, recipientKind: 'manager', channel: 'teams', subject: `Emergency ticket #${woId}`, body: pmText, purpose: 'maintenance_emergency', urgent: true });
          if (settings.voice_alerts_enabled && settings.pm_alert_phone) await sendMessage(ctx.db, { ...base, tenantId: null, recipientKind: 'manager', channel: 'voice', to: settings.pm_alert_phone, body: pmText, purpose: 'maintenance_emergency', urgent: true });
          if (onCall?.phone) {
            await sendMessage(ctx.db, { ...base, tenantId: null, recipientKind: 'contractor', channel: 'sms', to: normalizePhone(onCall.phone), body: `Emergency dispatch request: ${c.property ?? ''} ${c.unit ?? ''} - ${k.summary}. Ticket #${woId}. Please confirm with the property manager.`, purpose: 'dispatch', urgent: true });
          }
          return { route: 'emergency', on_call: onCall ? { kind: onCall.kind, id: onCall.id, name: onCall.name } : null, priority: 'urgent' };
        }

        if (k.diy_fixable && k.diy_steps?.length && k.confidence >= 0.7) {
          const steps = k.diy_steps.map((s, i) => `${i + 1}. ${s}`).join('\n');
          const body = `Thanks, ${c.tenant_first_name ?? 'there'}. This one may be a quick fix you can try safely:\n${steps}\n\nStill broken? Tap "Still broken" on ticket #${woId} (or reply to this message) and we will send a technician.`;
          await ctx.db(async () => {
            await sql.run('UPDATE public.work_orders SET priority = ? WHERE id = ?', [priority, woId]);
            await addEvent(woId, 'diy_steps', body, false);
            await addEvent(woId, 'triage', `AI triage: ${k.category}/${k.urgency}, DIY suggested (confidence ${k.confidence}).`, true);
          });
          await sendMessage(ctx.db, { ...base, recipientKind: 'tenant', channel: 'in_app', userId: c.tenant_user_id, subject: `Try this first: ticket #${woId}`, body, purpose: 'maintenance_diy', link, dedupeKey: `wf:${ctx.runId}:diy` });
          await sendMessage(ctx.db, { ...base, recipientKind: 'tenant', channel: 'sms', to: tenantPhone, body: body.slice(0, 600), purpose: 'maintenance_diy' });
          return { route: 'diy', priority };
        }

        const window = RESPONSE_WINDOW[k.urgency] ?? RESPONSE_WINDOW.routine;
        const warranty = (c.warranties ?? []).find((w) => w.category === k.category || (k.category === 'water_leak' && w.category === 'plumbing'));
        const ack = `We received ticket #${woId} (${k.category.replace('_', ' ')}). Expected response: ${window}. We will message you when a technician is scheduled.`;
        await ctx.db(async () => {
          await sql.run('UPDATE public.work_orders SET priority = ? WHERE id = ?', [priority, woId]);
          await addEvent(woId, 'acknowledged', ack, false);
          await addEvent(woId, 'triage', `AI triage: ${k.category}/${k.urgency} (confidence ${k.confidence}). ${k.summary}${warranty ? ` Warranty: ${warranty.item} with ${warranty.provider ?? 'provider'} ${warranty.provider_phone ?? ''}.` : ''}`, true);
          if (k.confidence < 0.6) {
            await sql.run(
              `INSERT INTO public.human_review_queue (org_id, property_id, tenant_id, kind, priority, title, reason, channel, subject_table, subject_id, context, run_id)
               VALUES (?, ?, ?, 'maintenance_review', ?, ?, ?, 'none', 'work_orders', ?, ?::jsonb, ?)`,
              [ctx.orgId, c.property_id, c.tenant_id, priority, `Check triage of ticket #${woId}`.slice(0, 200), `Low confidence (${k.confidence})`, String(woId),
                JSON.stringify({ classification: k }), ctx.runId]
            );
          }
        });
        await sendMessage(ctx.db, { ...base, recipientKind: 'tenant', channel: 'in_app', userId: c.tenant_user_id, subject: `Ticket #${woId} received`, body: ack, purpose: 'maintenance_ack', link, dedupeKey: `wf:${ctx.runId}:ack` });
        return { route: 'routine', response_window: window, priority, warranty: warranty?.item ?? null, needs_review: k.confidence < 0.6 };
      },
    },
  ],
  summarize: (r) => ({ ...(r.route ?? {}), category: r.classify?.category, urgency: r.classify?.urgency, safety_override: r.classify?.safety_override ?? false }),
});
