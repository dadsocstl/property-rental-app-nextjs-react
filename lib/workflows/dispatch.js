import 'server-only';
import { enqueue } from '@/lib/workflows/engine';
import '@/lib/workflows/index';

/**
 * Maps a verified Supabase database webhook event to workflow runs. Returns the ids of newly created runs
 * (the caller runs them after responding). Idempotency keys make webhook retries harmless.
 */
export async function dispatchDbEvent(event) {
  const { table, type, record = {} } = event ?? {};
  if (!record.org_id) return [];
  const created = [];
  if (table === 'work_orders' && type === 'INSERT' && record.id) {
    const q = await enqueue({
      workflow: 'maintenance_triage', orgId: record.org_id, trigger: 'db_webhook', key: `wo:${record.id}`,
      subjectTable: 'work_orders', subjectId: record.id, input: { work_order_id: record.id, source: 'app' },
    });
    if (q.created) created.push(q.id);
  }
  if (table === 'payments' && type === 'INSERT' && record.id) {
    const q = await enqueue({
      workflow: 'payment_received', orgId: record.org_id, trigger: 'db_webhook', key: `payment:${record.id}`,
      subjectTable: 'payments', subjectId: record.id, input: { payment_id: record.id },
    });
    if (q.created) created.push(q.id);
  }
  return created;
}
