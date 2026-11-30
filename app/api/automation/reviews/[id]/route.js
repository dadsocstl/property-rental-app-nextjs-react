import { after } from 'next/server';
import { publicErrorMessage } from '@/lib/server/errors';
import { isDeniedError, logDenied, sql, withUser } from '@/lib/server/pg';
import { json, requireRole } from '@/lib/workflows/http';
import { enqueue, runNow } from '@/lib/workflows/index';

export const dynamic = 'force-dynamic';

/**
 * Decide a review item: { action: 'approve' | 'reject', subject?, body? }. The update runs as the manager
 * under RLS (and a trigger lets only the decision fields change); approved items are sent by the review_send
 * workflow. Edits are stored as final_subject / final_body next to the AI draft for the record.
 */
export async function POST(request, { params }) {
  const { caller, response } = await requireRole('manager');
  if (response) return response;
  const { id } = await params;
  const reviewId = Number(id);
  const body = await request.json().catch(() => ({}));
  if (!Number.isInteger(reviewId) || !['approve', 'reject'].includes(body?.action)) return json({ error: 'Unknown action' }, 400);
  const finalSubject = body.subject == null ? null : String(body.subject).trim().slice(0, 200) || null;
  const finalBody = body.body == null ? null : String(body.body).trim().slice(0, 5000) || null;
  try {
    const row = await withUser(
      caller.claims,
      () =>
        sql.one(
          `UPDATE public.human_review_queue SET status = ?, final_subject = ?, final_body = ?
           WHERE id = ? AND status = 'pending' RETURNING id, org_id, property_id, status`,
          [body.action === 'approve' ? 'approved' : 'rejected', finalSubject, finalBody, reviewId]
        ),
      { orgId: caller.orgId }
    );
    if (!row) return json({ error: 'That item was already decided or is not yours to decide' }, 404);
    if (row.status === 'approved') {
      const q = await enqueue({
        workflow: 'review_send', orgId: row.org_id, propertyId: row.property_id, trigger: 'manual', key: `review:${row.id}`,
        subjectTable: 'human_review_queue', subjectId: row.id, input: { review_id: row.id },
      });
      if (q.created) after(() => runNow(q.id).catch((error) => console.error('review_send failed', error)));
    }
    return json({ ok: true, status: row.status });
  } catch (error) {
    if (isDeniedError(error)) await logDenied(caller.claims, 'automation:review', error);
    return json({ error: publicErrorMessage(error) }, isDeniedError(error) ? 403 : 400);
  }
}
