import 'server-only';
import { after } from 'next/server';
import { answerLeaseQuestion } from '@/lib/workflows/lease-qa';
import { bookTour, runPrescreen, tourSlots } from '@/lib/workflows/applicant-prescreen';
import { fileTenantMaintenance } from '@/lib/workflows/intake';
import { sql, withEngine } from '@/lib/server/pg';
import { enqueue, runNow } from '@/lib/workflows/engine';
import { currentUser } from '@/lib/db';

// ElevenLabs agent server tools for the AI workflows. Merged into lib/server/assistant-tools.js TOOLS, so each
// runs through /api/assistant/tools/<name> as the signed-in user (tool token -> withUser -> RLS) and is logged
// in audit_log as assistant:<name>.

export const WORKFLOW_TOOLS = {
  async triage_maintenance({ title, description } = {}) {
    const { workOrderId, safety } = await fileTenantMaintenance({ title, description, source: 'assistant' });
    if (safety.emergency) {
      return {
        ticket_id: workOrderId,
        emergency: true,
        say_first: safety.instructions.join(' '),
        next: 'Your property manager and the on-call contractor are being alerted now.',
      };
    }
    return {
      ticket_id: workOrderId,
      emergency: false,
      next: 'The ticket is filed. You will get a message shortly with either a quick fix to try or the expected response time.',
    };
  },

  async still_broken({ ticket_id } = {}) {
    const id = Number(ticket_id);
    const wo = await sql.one(
      `SELECT w.id, w.org_id, u.property_id FROM public.work_orders w LEFT JOIN public.units u ON u.id = w.unit_id
       WHERE w.id = ? AND w.tenant_id IN (SELECT private.my_tenant_ids())`,
      [id]
    );
    if (!wo) return { ok: false, message: 'I could not find that ticket on your account.' };
    await sql.run(
      `INSERT INTO public.work_order_events (work_order_id, author_role, author_name, kind, body, internal)
       VALUES (?, 'renter', 'Tenant', 'still_broken', 'The suggested fix did not work.', false)`,
      [id]
    );
    const previous = await withEngine(() =>
      sql.one(
        `SELECT output->>'category' AS category FROM public.workflow_runs
         WHERE workflow = 'maintenance_triage' AND org_id = ? AND subject_id = ? ORDER BY created_at DESC LIMIT 1`,
        [wo.org_id, String(id)]
      )
    );
    const q = await enqueue({
      workflow: 'maintenance_triage', orgId: wo.org_id, propertyId: wo.property_id, trigger: 'agent_tool', key: `wo:${id}:followup`,
      subjectTable: 'work_orders', subjectId: id, input: { work_order_id: id, followup: true, previous_category: previous?.category ?? null },
    });
    if (q.created) {
      after(() => runNow(q.id).catch((error) => console.error('follow-up triage failed', error)));
    }
    return { ok: true, message: 'Thanks for trying. A technician will be scheduled; you will get the expected response time shortly.' };
  },

  async lease_question({ question } = {}) {
    const user = await currentUser();
    return answerLeaseQuestion(question, { userId: user?.id });
  },

  async prescreen(args = {}) {
    const user = await currentUser();
    if (!user) return { error: 'Sign in first' };
    return runPrescreen(args, { profileId: user.id, email: user.email, name: user.username, source: 'chat' });
  },

  async tour_slots({ prescreen_id } = {}) {
    return tourSlots(Number(prescreen_id));
  },

  async book_tour({ prescreen_id, showing_id } = {}) {
    const user = await currentUser();
    return bookTour(Number(prescreen_id), Number(showing_id), { profileId: user?.id, name: user?.username });
  },
};
