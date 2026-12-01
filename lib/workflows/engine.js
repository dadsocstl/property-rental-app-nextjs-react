import 'server-only';
import { sql, withEngine } from '@/lib/server/pg';

// Durable workflow engine on Postgres (public.workflow_runs / workflow_steps).
//
// * enqueue() is idempotent on (workflow, idempotency_key): the same event delivered twice (database webhook
//   retries, a cron firing twice, a double-clicked button) creates one run.
// * A run executes its steps in order. Each finished step's output is stored, so when a run is retried it
//   resumes after the last successful step and side effects are not repeated.
// * Failures retry with exponential backoff (30 s, 1 min, 2 min, ...) up to max_attempts; PermanentError
//   fails the run at once. A run stuck in "running" for 10 minutes (crashed instance) is picked up again.
// * Runs are executed right after the triggering request (next/server after()) and by the scheduler tick
//   (/api/automation/cron: pg_cron every 5 minutes, Vercel cron daily) which drains anything left over.
// Model calls and HTTP sends happen OUTSIDE database transactions; ctx.db() opens short engine transactions.

export class PermanentError extends Error {
  constructor(message) {
    super(message);
    this.permanent = true;
  }
}

const STUCK_AFTER = '10 minutes';
const registry = new Map();

/** steps: [{ name, run: async (ctx) => output }]. A step may return { stop: true, ... } to end the run early. */
export function defineWorkflow(definition) {
  registry.set(definition.name, definition);
  return definition;
}

export const workflowNames = () => [...registry.keys()];

const clip = (value, max = 30000) => {
  if (value === undefined) return null;
  const text = JSON.stringify(value);
  return text.length <= max ? text : JSON.stringify({ truncated: true });
};

export async function enqueue({ workflow, orgId, propertyId = null, trigger, key, subjectTable = null, subjectId = null, input = {}, maxAttempts = 5, delaySeconds = 0 }) {
  if (!orgId) throw new Error('enqueue: orgId is required');
  return withEngine(async () => {
    const row = await sql.one(
      `INSERT INTO public.workflow_runs (org_id, property_id, workflow, trigger, idempotency_key, subject_table, subject_id, input,
         max_attempts, next_attempt_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?, now() + make_interval(secs => ?))
       ON CONFLICT (workflow, idempotency_key) DO NOTHING
       RETURNING id`,
      [orgId, propertyId, workflow, trigger, String(key).slice(0, 200), subjectTable, subjectId == null ? null : String(subjectId),
        clip(input, 16000), maxAttempts, delaySeconds]
    );
    if (row) return { id: row.id, created: true };
    const existing = await sql.one('SELECT id, status FROM public.workflow_runs WHERE workflow = ? AND idempotency_key = ?', [workflow, String(key).slice(0, 200)]);
    return { id: existing?.id ?? null, created: false, status: existing?.status };
  });
}

const CLAIM_COLUMNS = 'id, org_id, property_id, workflow, trigger, idempotency_key, subject_table, subject_id, input, attempts, max_attempts';

async function claim(runId) {
  return withEngine(() =>
    runId
      ? sql.one(
          `UPDATE public.workflow_runs SET status = 'running', locked_at = now(), attempts = attempts + 1
           WHERE id = ? AND (status = 'queued' OR (status = 'running' AND locked_at < now() - interval '${STUCK_AFTER}'))
           RETURNING ${CLAIM_COLUMNS}`,
          [runId]
        )
      : sql.one(
          `UPDATE public.workflow_runs SET status = 'running', locked_at = now(), attempts = attempts + 1
           WHERE id = (
             SELECT id FROM public.workflow_runs
             WHERE (status = 'queued' AND next_attempt_at <= now())
                OR (status = 'running' AND locked_at < now() - interval '${STUCK_AFTER}')
             ORDER BY next_attempt_at LIMIT 1 FOR UPDATE SKIP LOCKED)
           RETURNING ${CLAIM_COLUMNS}`
        )
  );
}

async function execute(run, { ephemeral = {} } = {}) {
  const definition = registry.get(run.workflow);
  if (!definition) {
    await finish(run, 'failed', null, `Unknown workflow ${run.workflow}`);
    return { status: 'failed' };
  }
  const done = await withEngine(() =>
    sql.query("SELECT name, output FROM public.workflow_steps WHERE run_id = ? AND status IN ('succeeded', 'skipped')", [run.id])
  );
  const results = Object.fromEntries(done.map((s) => [s.name, s.output]));
  const ctx = {
    run,
    runId: run.id,
    orgId: run.org_id,
    propertyId: run.property_id,
    input: run.input ?? {},
    results,
    ephemeral,
    db: (work) => withEngine(work),
  };
  for (const step of definition.steps) {
    if (Object.hasOwn(results, step.name)) {
      if (results[step.name]?.stop) break;
      continue;
    }
    await withEngine(() =>
      sql.run(
        `INSERT INTO public.workflow_steps (run_id, org_id, name, status, attempt) VALUES (?, ?, ?, 'running', ?)
         ON CONFLICT (run_id, name) DO UPDATE SET status = 'running', attempt = excluded.attempt, started_at = now(), error = NULL`,
        [run.id, run.org_id, step.name, run.attempts]
      )
    );
    let output;
    try {
      output = (await step.run(ctx)) ?? {};
    } catch (error) {
      const message = String(error?.message ?? error).slice(0, 1900);
      await withEngine(() =>
        sql.run("UPDATE public.workflow_steps SET status = 'failed', error = ?, finished_at = now() WHERE run_id = ? AND name = ?", [message, run.id, step.name])
      );
      const permanent = Boolean(error?.permanent) || run.attempts >= run.max_attempts;
      if (permanent) {
        await finish(run, 'failed', null, `${step.name}: ${message}`);
        return { status: 'failed', error: message };
      }
      await withEngine(() =>
        sql.run(
          `UPDATE public.workflow_runs SET status = 'queued', locked_at = NULL, error = ?,
             next_attempt_at = now() + make_interval(secs => ?) WHERE id = ?`,
          [`${step.name}: ${message}`, Math.min(30 * 2 ** (run.attempts - 1), 3600), run.id]
        )
      );
      return { status: 'retrying', error: message };
    }
    results[step.name] = output;
    await withEngine(() =>
      sql.run("UPDATE public.workflow_steps SET status = 'succeeded', output = ?::jsonb, finished_at = now() WHERE run_id = ? AND name = ?", [
        clip(output),
        run.id,
        step.name,
      ])
    );
    if (output?.stop) break;
  }
  const summary = definition.summarize ? definition.summarize(results) : results[definition.steps.at(-1).name] ?? null;
  await finish(run, 'succeeded', summary, null);
  return { status: 'succeeded', output: summary, results };
}

async function finish(run, status, output, error) {
  await withEngine(() =>
    sql.run(
      `UPDATE public.workflow_runs SET status = ?, output = ?::jsonb, error = ?, locked_at = NULL, finished_at = now() WHERE id = ?`,
      [status, clip(output, 16000), error, run.id]
    )
  );
}

/** Claims and runs one specific run now (no-op if another worker has it or it already finished). */
export async function runNow(runId, options) {
  if (!runId) return null;
  const run = await claim(runId);
  if (!run) return null;
  return execute(run, options);
}

/** enqueue + runNow, the common path for event handlers. */
export async function start(spec, options) {
  const queued = await enqueue(spec);
  if (!queued.created) return { ...queued, skipped: true };
  return { ...queued, ...(await runNow(queued.id, options)) };
}

/** Runs due runs until `limit` or `budgetMs` is reached. Returns counts by status. */
export async function drain({ limit = 20, budgetMs = 45000 } = {}) {
  const started = Date.now();
  const counts = { succeeded: 0, failed: 0, retrying: 0 };
  for (let i = 0; i < limit && Date.now() - started < budgetMs; i += 1) {
    const run = await claim(null);
    if (!run) break;
    try {
      const { status } = await execute(run);
      counts[status] = (counts[status] ?? 0) + 1;
    } catch (error) {
      console.error('workflow drain failed', run.workflow, run.id, error);
      counts.failed += 1;
    }
  }
  return counts;
}
