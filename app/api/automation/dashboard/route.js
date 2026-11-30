import { aiConfig, isAiConfigured, isEmbeddingConfigured } from '@/lib/ai/provider';
import { sql, withUser } from '@/lib/server/pg';
import { json, requireRole } from '@/lib/workflows/http';
import { channelsConfigured } from '@/lib/workflows/notify';

export const dynamic = 'force-dynamic';

/** Automation dashboard data for admins and landlords. Every query runs as the caller under RLS. */
export async function GET() {
  const { caller, response } = await requireRole('manager');
  if (response) return response;
  const data = await withUser(
    caller.claims,
    async () => {
      const [settings, runs, stats, reviews, aiRuns, comms, showings, properties, corpus] = await Promise.all([
        sql.one('SELECT * FROM public.automation_settings WHERE org_id = private.current_org_id()'),
        sql.query(
          `SELECT id, workflow, trigger, status, attempts, subject_table, subject_id, error, output, created_at, finished_at
           FROM public.workflow_runs ORDER BY created_at DESC LIMIT 40`
        ),
        sql.query(
          `SELECT workflow, status, count(*)::int AS n FROM public.workflow_runs WHERE created_at > now() - interval '7 days'
           GROUP BY workflow, status ORDER BY workflow`
        ),
        sql.query(
          `SELECT q.id, q.kind, q.priority, q.title, q.reason, q.channel, q.draft_subject, q.draft_body, q.context, q.created_at,
                  q.subject_table, q.subject_id, t.first_name, t.last_name
           FROM public.human_review_queue q LEFT JOIN public.tenants t ON t.id = q.tenant_id
           WHERE q.status = 'pending' ORDER BY CASE q.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 ELSE 2 END, q.created_at LIMIT 50`
        ),
        sql.query(
          `SELECT id, workflow, purpose, provider, model, status, confidence, safety_override, latency_ms, cost_usd, created_at
           FROM public.ai_runs ORDER BY created_at DESC LIMIT 40`
        ),
        sql.query(
          `SELECT id, recipient_kind, to_masked, direction, channel, purpose, subject, status, error, created_at
           FROM public.communications ORDER BY created_at DESC LIMIT 40`
        ),
        sql.query(
          `SELECT s.id, s.property_id, p.name AS property_name, s.unit_id, s.starts_at, s.ends_at, s.status, s.booked_name
           FROM public.showings s JOIN public.properties p ON p.id = s.property_id
           WHERE s.starts_at > now() - interval '1 day' ORDER BY s.starts_at LIMIT 60`
        ),
        sql.query('SELECT id, name FROM public.properties WHERE id IN (SELECT private.managed_property_ids()) ORDER BY name LIMIT 200'),
        sql.query(
          `SELECT title, source_kind, property_id, lease_id, count(*)::int AS chunks, max(created_at) AS indexed_at
           FROM public.document_chunks GROUP BY title, source_kind, property_id, lease_id ORDER BY max(created_at) DESC LIMIT 50`
        ),
      ]);
      return { settings, runs, stats, reviews, aiRuns, comms, showings, properties, corpus };
    },
    { orgId: caller.orgId }
  );
  const ai = aiConfig();
  return json({
    role: caller.role,
    ...data,
    configured: {
      ai: isAiConfigured(), ai_provider: ai.provider, ai_model: isAiConfigured() ? ai.model : null, embeddings: isEmbeddingConfigured(),
      ...channelsConfigured(),
      elevenlabs_agent: Boolean(process.env.ELEVENLABS_API_KEY && process.env.ELEVENLABS_AGENT_ID),
      elevenlabs_webhook: Boolean(process.env.ELEVENLABS_WEBHOOK_SECRET),
      twilio_inbound: Boolean(process.env.TWILIO_WEBHOOK_URL && process.env.TWILIO_AUTH_TOKEN),
      vercel_cron: Boolean(process.env.CRON_SECRET),
      database_webhooks: Boolean(process.env.SUPABASE_WEBHOOK_SECRET),
    },
  });
}
