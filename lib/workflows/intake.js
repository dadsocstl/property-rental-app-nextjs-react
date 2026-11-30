import 'server-only';
import { after } from 'next/server';
import { detectHazards } from '@/lib/ai/safety';
import * as renter from '@/lib/core/renter';
import { sql } from '@/lib/server/pg';
import { enqueue, runNow } from '@/lib/workflows/engine';
import '@/lib/workflows/index';

/**
 * Files a maintenance ticket for the signed-in tenant (call inside withUser) and schedules triage to run as
 * soon as the request finishes. The life-safety check runs synchronously so the caller can tell the tenant
 * right away to call 911 / the gas utility. `images` ([{ mimeType, base64 }]) go to the vision model in memory
 * only (photos themselves are stored in the private maintenance-photos bucket by the caller).
 */
export async function fileTenantMaintenance({ title, description, priority = 'normal', source = 'app', images = [] }) {
  const text = `${title ?? ''}\n${description ?? ''}`;
  const safety = detectHazards(text);
  await renter.submitRenterWorkOrder({
    title: String(title ?? '').slice(0, 120),
    description: String(description ?? '').slice(0, 2000),
    priority: safety.emergency ? 'urgent' : ['low', 'normal', 'high', 'urgent'].includes(priority) ? priority : 'normal',
  });
  const wo = await sql.one(
    `SELECT w.id, w.org_id, u.property_id FROM public.work_orders w LEFT JOIN public.units u ON u.id = w.unit_id
     WHERE w.tenant_id IN (SELECT private.my_tenant_ids()) ORDER BY w.id DESC LIMIT 1`
  );
  // Enqueued before this transaction commits (no foreign key), so the work_orders webhook that arrives after
  // commit finds the same idempotency key and does not start a second, photo-less run.
  const queued = await enqueue({
    workflow: 'maintenance_triage', orgId: wo.org_id, propertyId: wo.property_id, trigger: source === 'app' ? 'app' : 'agent_tool',
    key: `wo:${wo.id}`, subjectTable: 'work_orders', subjectId: wo.id, delaySeconds: 120,
    input: { work_order_id: wo.id, source, transcript: description ? String(description).slice(0, 4000) : null },
  });
  after(async () => {
    try {
      await runNow(queued.id, { ephemeral: { images } });
    } catch (error) {
      console.error('maintenance triage failed to start', error);
    }
  });
  return { workOrderId: wo.id, orgId: wo.org_id, safety };
}
