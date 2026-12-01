import 'server-only';
import { sql, withEngine } from '@/lib/server/pg';
import { absoluteUrl } from '@/lib/site';
import { defineWorkflow, start } from '@/lib/workflows/engine';
import { loadSettings } from '@/lib/workflows/notify';
import { localParts } from '@/lib/workflows/time';
import { REASON_TEXT, evaluatePrescreen, parsePrescreenAnswers } from '@/lib/workflows/prescreen-rules';

// Applicant prescreen and showing scheduler. Entry points: the ElevenLabs agent tools (prescreen, tour_slots,
// book_tour), the /prescreen page and website inquiries (/api/automation/inquiry). The decision is a
// deterministic rule evaluation (no model), recorded in public.prescreens with the criteria snapshot so every
// decision can be audited and reproduced.

const dollars = (c) => `$${(Number(c ?? 0) / 100).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;

async function unitForPrescreen(unitId) {
  // Runs as the caller: the units policy exposes vacant units on published listings to anyone.
  return sql.one(
    `SELECT u.id, u.org_id, u.property_id, u.name, u.bedrooms, u.market_rent_cents, u.status, p.name AS property_name
     FROM public.units u JOIN public.properties p ON p.id = u.property_id
     WHERE u.id = ? AND p.listing_status = 'published'`,
    [unitId]
  );
}

defineWorkflow({
  name: 'applicant_prescreen',
  steps: [
    {
      name: 'record',
      async run(ctx) {
        const i = ctx.input;
        return ctx.db(async () => {
          const prescreen = await sql.one(
            `INSERT INTO public.prescreens (org_id, property_id, unit_id, profile_id, source, answers, criteria_snapshot, result, reasons)
             VALUES (?, ?, ?, ?, ?, ?::jsonb, ?::jsonb, ?, ?::text[]) RETURNING id`,
            [ctx.orgId, i.property_id, i.unit_id, i.profile_id, i.source,
              JSON.stringify({ move_in_date: i.answers.move_in_date, monthly_income_cents: i.answers.monthly_income_cents, pets: i.answers.pets, occupants: i.answers.occupants, assistance_cents: i.answers.assistance_cents }),
              JSON.stringify(i.criteria), i.evaluation.result, i.evaluation.reasons]
          );
          let leadId = null;
          if (i.email) {
            const lead = await sql.one('SELECT id FROM public.crm_leads WHERE org_id = ? AND lower(email) = lower(?) ORDER BY created_at DESC LIMIT 1', [ctx.orgId, i.email]);
            if (lead) {
              leadId = lead.id;
              await sql.run(`UPDATE public.crm_leads SET stage = CASE WHEN stage IN ('new', 'contacted') THEN 'contacted' ELSE stage END, last_contacted_at = now() WHERE id = ?`, [lead.id]);
            } else {
              const [first, ...rest] = String(i.name || 'Prospect').split(' ');
              leadId = (await sql.one(
                `INSERT INTO public.crm_leads (org_id, first_name, last_name, email, source, stage, unit_id, desired_move_in, last_contacted_at)
                 VALUES (?, ?, ?, ?, ?, 'contacted', ?, ?::date, now()) RETURNING id`,
                [ctx.orgId, first.slice(0, 100) || 'Prospect', (rest.join(' ') || '-').slice(0, 100), i.email, `prescreen_${i.source}`, i.unit_id, i.answers.move_in_date]
              )).id;
            }
            await sql.run(`INSERT INTO public.crm_activities (lead_id, kind, body) VALUES (?, 'prescreen', ?)`, [
              leadId, `Prescreen ${i.evaluation.result}${i.evaluation.reasons.length ? `: ${i.evaluation.reasons.join(', ')}` : ''} (prescreen #${prescreen.id})`,
            ]);
            await sql.run('UPDATE public.prescreens SET lead_id = ? WHERE id = ?', [leadId, prescreen.id]);
          }
          return { prescreen_id: prescreen.id, lead_id: leadId };
        });
      },
    },
    {
      name: 'respond',
      async run(ctx) {
        const i = ctx.input;
        const { prescreen_id: prescreenId } = ctx.results.record;
        if (i.evaluation.result === 'qualified') {
          return { result: 'qualified', prescreen_id: prescreenId, tour_link: absoluteUrl(`/prescreen?unit=${i.unit_id}&prescreen=${prescreenId}`) };
        }
        // Alternatives: other available units in the same organization that these same answers qualify for,
        // under each unit's own published criteria.
        const alternatives = await ctx.db(async () => {
          const settings = await loadSettings(ctx.orgId);
          const rows = await sql.query(
            `SELECT u.id, u.name, u.bedrooms, u.market_rent_cents, p.id AS property_id, p.name AS property_name, to_jsonb(sc) AS criteria
             FROM public.units u JOIN public.properties p ON p.id = u.property_id
             LEFT JOIN public.screening_criteria sc ON sc.property_id = p.id
             WHERE u.org_id = ? AND u.status = 'vacant' AND p.listing_status = 'published' AND u.id <> ?
             ORDER BY u.market_rent_cents LIMIT 50`,
            [ctx.orgId, i.unit_id]
          );
          return rows
            .filter((u) => evaluatePrescreen({ criteria: u.criteria, unit: u, answers: i.answers, countAllLawfulIncome: settings.count_all_lawful_income, today: i.today }).result === 'qualified')
            .slice(0, 3)
            .map((u) => ({ unit_id: u.id, unit: u.name, property: u.property_name, bedrooms: u.bedrooms, rent: dollars(u.market_rent_cents), link: absoluteUrl(`/properties/${u.property_id}`) }));
        });
        return { result: 'not_qualified', prescreen_id: prescreenId, alternatives };
      },
    },
  ],
  summarize: (r) => r.respond,
});

/**
 * Runs a prescreen for the signed-in caller (inside withUser). `source` is chat | voice | web.
 * Returns a speakable/renderable result.
 */
export async function runPrescreen(rawArgs, { profileId, email, name, source }) {
  const unitId = Number(rawArgs?.unit_id);
  if (!Number.isInteger(unitId) || unitId <= 0) throw new Error('Which home? A unit id is required');
  const answers = parsePrescreenAnswers(rawArgs);
  const unit = await unitForPrescreen(unitId);
  if (!unit) throw new Error('That home is not open for applications');
  if (unit.status !== 'vacant') return { result: 'unavailable', message: 'That home is no longer available.' };
  const criteria = await sql.one(
    `SELECT min_income_to_rent, occupants_per_bedroom, extra_occupants, pet_policy, max_pets, max_move_in_days
     FROM public.screening_criteria WHERE property_id = ?`,
    [unit.property_id]
  );
  const settings = await withEngine(() => loadSettings(unit.org_id));
  const today = localParts(new Date(), settings.timezone).date;
  const evaluation = evaluatePrescreen({ criteria, unit, answers, countAllLawfulIncome: settings.count_all_lawful_income, today });
  const snapshot = { ...(criteria ?? {}), defaults_used: !criteria, rent_cents: unit.market_rent_cents, bedrooms: unit.bedrooms, count_all_lawful_income: settings.count_all_lawful_income };
  const run = await start({
    workflow: 'applicant_prescreen', orgId: unit.org_id, propertyId: unit.property_id, trigger: source === 'web' ? 'app' : 'agent_tool',
    key: `prescreen:${profileId}:${unitId}:${Date.now()}`, subjectTable: 'units', subjectId: unitId,
    input: { unit_id: unitId, property_id: unit.property_id, profile_id: profileId, email, name, source, answers, criteria: snapshot, evaluation, today },
  });
  const out = run.output ?? {};
  if (evaluation.result === 'qualified') {
    return {
      result: 'qualified',
      prescreen_id: out.prescreen_id,
      home: `${unit.property_name}, ${unit.name}`,
      message: 'Good news: based on the published criteria you can book a tour. Applications still include identity and income verification.',
      tour_link: out.tour_link,
    };
  }
  return {
    result: 'not_qualified',
    prescreen_id: out.prescreen_id,
    message: `Thank you for your interest. Based on the published criteria for this home, ${evaluation.reasons.map((r) => REASON_TEXT[r] ?? r).join('; ')}. You are welcome to apply anyway; every application is reviewed against the same written criteria.`,
    other_homes: out.alternatives ?? [],
  };
}

/** Open tour slots for a qualified prescreen the caller owns (caller's RLS confirms ownership). */
export async function tourSlots(prescreenId) {
  const own = await sql.one("SELECT id, org_id, property_id, unit_id, result FROM public.prescreens WHERE id = ? AND profile_id = auth.uid()", [prescreenId]);
  if (!own) throw new Error('Prescreen not found');
  if (own.result !== 'qualified') return { slots: [], message: 'Tours are booked after a qualifying prescreen.' };
  const slots = await withEngine(() =>
    sql.query(
      `SELECT id, starts_at, ends_at FROM public.showings
       WHERE property_id = ? AND (unit_id IS NULL OR unit_id = ?) AND status = 'open' AND starts_at > now() + interval '1 hour'
         AND starts_at < now() + interval '21 days'
       ORDER BY starts_at LIMIT 12`,
      [own.property_id, own.unit_id]
    )
  );
  return { prescreen_id: own.id, slots, message: slots.length ? null : 'No tour times are open yet. The leasing team has been notified and will reach out.' };
}

export async function bookTour(prescreenId, showingId, { profileId, name }) {
  const own = await sql.one("SELECT id, org_id, property_id, unit_id, result FROM public.prescreens WHERE id = ? AND profile_id = auth.uid()", [prescreenId]);
  if (!own || own.result !== 'qualified') throw new Error('Book a tour after a qualifying prescreen');
  const booked = await withEngine(async () => {
    const row = await sql.one(
      `UPDATE public.showings SET status = 'booked', booked_by = ?, booked_name = ?, prescreen_id = ?, booked_at = now()
       WHERE id = ? AND property_id = ? AND (unit_id IS NULL OR unit_id = ?) AND status = 'open' AND starts_at > now()
       RETURNING id, starts_at, ends_at`,
      [profileId, String(name ?? '').slice(0, 120) || null, own.id, showingId, own.property_id, own.unit_id]
    );
    if (!row) return null;
    const managers = await sql.query(
      `SELECT m.user_id FROM public.memberships m JOIN public.properties p ON p.id = ?
       WHERE m.org_id = p.org_id AND (m.role = 'admin' OR (m.role = 'landlord' AND (p.owner = m.user_id OR p.id = ANY (m.property_ids))))`,
      [own.property_id]
    );
    for (const m of managers) {
      await sql.run(
        `INSERT INTO public.notifications (org_id, user_id, kind, title, body, link, dedupe_key) VALUES (?, ?, 'showing', ?, ?, '/admin/automation', ?)
         ON CONFLICT (dedupe_key) DO NOTHING`,
        [own.org_id, m.user_id, 'Tour booked', `A prescreened applicant booked a tour (showing #${row.id}).`, `showing:${row.id}:${m.user_id}`]
      );
    }
    return row;
  });
  if (!booked) throw new Error('That time was just taken. Pick another one.');
  return { booked: true, showing_id: booked.id, starts_at: booked.starts_at, ends_at: booked.ends_at };
}
