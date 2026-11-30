import { publicErrorMessage } from '@/lib/server/errors';
import { sql, withUser } from '@/lib/server/pg';
import { json, requireRole } from '@/lib/workflows/http';

export const dynamic = 'force-dynamic';

/**
 * Managers publish tour slots: { property_id, unit_id?, starts_at (ISO), duration_minutes (15-120), count (1-8,
 * consecutive) } or cancel one: { cancel_id }. Runs as the manager under RLS (managed properties only).
 * A calendar integration can later fill showings.calendar_event_id.
 */
export async function POST(request) {
  const { caller, response } = await requireRole('manager');
  if (response) return response;
  const b = await request.json().catch(() => ({}));
  try {
    if (b.cancel_id) {
      const n = await withUser(caller.claims, () => sql.run("UPDATE public.showings SET status = 'cancelled' WHERE id = ? AND status = 'open'", [Number(b.cancel_id)]), { orgId: caller.orgId });
      return json({ ok: n > 0 });
    }
    const start = new Date(b.starts_at);
    const minutes = Math.min(Math.max(Number(b.duration_minutes) || 30, 15), 120);
    const count = Math.min(Math.max(Number(b.count) || 1, 1), 8);
    if (Number.isNaN(start.getTime()) || start < new Date()) return json({ error: 'Pick a start time in the future' }, 400);
    const created = await withUser(
      caller.claims,
      async () => {
        let n = 0;
        for (let i = 0; i < count; i += 1) {
          const s = new Date(start.getTime() + i * minutes * 60000);
          n += await sql.run(
            `INSERT INTO public.showings (org_id, property_id, unit_id, starts_at, ends_at)
             VALUES (private.current_org_id(), ?::uuid, ?::bigint, ?::timestamptz, ?::timestamptz)`,
            [b.property_id, b.unit_id ? Number(b.unit_id) : null, s.toISOString(), new Date(s.getTime() + minutes * 60000).toISOString()]
          );
        }
        return n;
      },
      { orgId: caller.orgId }
    );
    return json({ ok: true, created });
  } catch (error) {
    return json({ error: publicErrorMessage(error) }, 400);
  }
}
