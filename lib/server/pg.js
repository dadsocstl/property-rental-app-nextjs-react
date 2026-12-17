import 'server-only';
import { AsyncLocalStorage } from 'node:async_hooks';
import pg from 'pg';
import { registerServerDriver } from '@/lib/db';

// Server-side Postgres access to the Supabase database.
//
// Each request runs in one transaction that first adopts the caller's identity the same way Supabase's Data
// API does: `role` is set to `authenticated` (or `anon`) and `request.jwt.claims` to the verified JWT claims,
// so auth.uid() works and every Row Level Security policy applies. Only code that has verified the caller
// (lib/server/action.js, the API routes) can open one of these.

const { types } = pg;
types.setTypeParser(20, (value) => Number(value)); // int8: counts and identity ids are well inside 2^53
types.setTypeParser(1700, (value) => Number(value)); // numeric: nightly/weekly/monthly rates
types.setTypeParser(1082, (value) => value); // date: keep 'YYYY-MM-DD' strings, as the app compares them
const toIso = (value) => new Date(value.replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00')).toISOString();
types.setTypeParser(1184, toIso); // timestamptz
types.setTypeParser(1114, (value) => toIso(`${value}+00`)); // timestamp

const POOL = Symbol.for('timeless-carat.pg-pool');

export function isDatabaseConfigured() {
  return Boolean(process.env.DATABASE_URL);
}

/** Lightweight liveness probe for /api/health (never returns row data or secrets). */
export async function pingDatabase() {
  if (!isDatabaseConfigured()) return false;
  await pool().query('SELECT 1');
  return true;
}

/** Checks public.platform_admins via private.is_platform_admin(email) without needing an active RLS transaction. */
export async function queryPlatformAdmin(email) {
  if (!isDatabaseConfigured()) return false;
  const normalized = String(email ?? '').trim().toLowerCase();
  if (!normalized) return false;
  const { rows } = await pool().query('SELECT private.is_platform_admin($1) AS ok', [normalized]);
  return Boolean(rows[0]?.ok);
}

function sslOptions() {
  if (process.env.DATABASE_SSL === 'disable') return false;
  // Supabase signs its database certificates with its own CA. Provide it (Project Settings → Database →
  // SSL configuration → download certificate) as DATABASE_SSL_CA to verify the server; otherwise the
  // connection is still encrypted but the certificate is not checked.
  if (process.env.DATABASE_SSL_CA) return { ca: process.env.DATABASE_SSL_CA.replace(/\\n/g, '\n') };
  return { rejectUnauthorized: false };
}

function pool() {
  if (!globalThis[POOL]) {
    if (!process.env.DATABASE_URL) throw new Error('The database is not configured (DATABASE_URL is missing).');
    const url = new URL(process.env.DATABASE_URL);
    url.searchParams.delete('sslmode');
    globalThis[POOL] = new pg.Pool({
      connectionString: url.toString(),
      ssl: sslOptions(),
      // Serverless functions each hold a few connections; Supabase's transaction pooler (port 6543) multiplexes them.
      max: Number(process.env.DATABASE_POOL_MAX) || 3,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 10_000,
    });
  }
  return globalThis[POOL];
}

/** `?` placeholders (the dialect shared with the demo SQLite database) become `$1..$n`. */
export function toPositional(sql) {
  let index = 0;
  let out = '';
  let quoted = false;
  for (const char of sql) {
    if (char === "'") quoted = !quoted;
    out += !quoted && char === '?' ? `$${++index}` : char;
  }
  return out;
}

const context = new AsyncLocalStorage();

function store() {
  const current = context.getStore();
  if (!current) throw new Error('Database access outside a request context');
  return current;
}

// lib/core sometimes issues several queries at once (Promise.all). One transaction means one connection, so
// they are queued here rather than handed to the driver concurrently.
// Field-encrypted PII (supabase/migrations/*_force_rls_auditor_pii.sql) arrives as 'pgp:t:…' / 'pgp:j:…'
// strings; they are decrypted here, in the same transaction, only for rows RLS already returned.
const ENCRYPTED = /^pgp:[tj]:/;

async function decryptRows(client, result) {
  const found = [];
  for (const row of result.rows ?? []) {
    for (const [key, value] of Object.entries(row)) {
      if (typeof value === 'string' && ENCRYPTED.test(value)) found.push([row, key, value]);
    }
  }
  if (!found.length) return result;
  const { rows } = await client.query('SELECT private.decrypt_pii($1::text[]) AS v', [found.map(([, , value]) => value)]);
  found.forEach(([row, key, value], index) => {
    const plain = rows[0].v[index];
    row[key] = value.startsWith('pgp:j:') ? JSON.parse(plain) : plain;
  });
  return result;
}

function exec(sql, params = []) {
  const current = store();
  const next = current.queue.then(async () => decryptRows(current.client, await current.client.query(toPositional(sql), params)));
  current.queue = next.catch(() => {});
  return next;
}

const driver = {
  async query(sql, params) {
    return (await exec(sql, params)).rows;
  },
  async queryOne(sql, params) {
    return (await exec(sql, params)).rows[0] ?? null;
  },
  async transaction(work) {
    // Every request already runs inside one transaction, so the work simply joins it.
    return work({
      run: async (sql, params) => (await exec(sql, params)).rowCount ?? 0,
      get: async (sql, params) => (await exec(sql, params)).rows[0] ?? null,
    });
  },
  async currentUser() {
    const { claims } = store();
    if (!claims?.sub) return null;
    // role is the caller's membership role in the current organization (admin | landlord | tenant), else 'user'.
    return (
      await exec(
        `SELECT p.id, p.email, p.username, p.image, p.created_at, p.updated_at,
                COALESCE((SELECT private.org_role()), 'user') AS role,
                o.id AS org_id, o.name AS org_name,
                COALESCE((SELECT private.is_demo_user()), false) AS is_demo
         FROM public.profiles p
         LEFT JOIN public.organizations o ON o.id = (SELECT private.current_org_id())
         WHERE p.id = auth.uid()`
      )
    ).rows[0] ?? null;
  },
  async elevated(work) {
    const current = store();
    await exec("SELECT set_config('role', 'service_role', true)");
    try {
      return await work();
    } finally {
      await exec("SELECT set_config('role', ?, true)", [current.role]);
    }
  },
};

registerServerDriver(driver);

// Picks the organization this request works in from the caller's own memberships (RLS lets a user read only
// their own membership rows): the preferred one if they belong to it, else admin roles first, then oldest.
const SELECT_ORG = `SELECT set_config('app.org_id', COALESCE((
    SELECT m.org_id::text FROM public.memberships m
    WHERE m.user_id = auth.uid()
    ORDER BY (m.org_id::text = $1) DESC, (m.role = 'admin') DESC, (m.role = 'landlord') DESC, m.created_at
    LIMIT 1), ''), true) AS org_id`;

async function inTransaction(role, claims, work, { orgId } = {}) {
  const client = await pool().connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `SELECT set_config('request.jwt.claims', $1, true), set_config('request.jwt.claim.sub', $2, true),
              set_config('role', $3, true), set_config('app.org_id', '', true),
              set_config('statement_timeout', $4, true), set_config('idle_in_transaction_session_timeout', '30s', true)`,
      [JSON.stringify(claims ?? { role }), claims?.sub ?? '', role, role === 'service_role' || role === 'workflow_engine' ? '15s' : role === 'anon' ? '3s' : '8s']
    );
    if (claims?.sub) await client.query(SELECT_ORG, [orgId ?? '']);
    const result = await context.run({ client, claims, role, orgId, queue: Promise.resolve() }, work);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

/** Runs `work` as the user the verified `claims` describe (anon when null), with RLS enforced. */
export function withUser(claims, work, options) {
  return inTransaction(claims?.sub ? 'authenticated' : 'anon', claims?.sub ? claims : null, work, options);
}

/** Re-picks the current organization (after memberships changed inside this request). Returns its id or null. */
export async function refreshOrg(preferred) {
  const current = store();
  const row = (await exec(SELECT_ORG.replace('$1', '?'), [preferred ?? current.orgId ?? ''])).rows[0];
  return row?.org_id || null;
}

/** Runs `work` with the service role (bypasses RLS). Only for server flows such as Stripe webhooks. */
export function withService(work) {
  return inTransaction('service_role', null, work);
}

/**
 * Runs `work` as the workflow engine's service account (role workflow_engine: no BYPASSRLS, only the grants and
 * policies in supabase/migrations/*_ai_workflows.sql). Used by lib/workflows for cross-user automation.
 */
export function withEngine(work) {
  return inTransaction('workflow_engine', null, work);
}

/**
 * Records a refused request (RLS / permission error) in the audit log. Runs in its own transaction because
 * the failed one has been rolled back. Never throws.
 */
export async function logDenied(claims, resource, error) {
  if (!claims?.sub || !isDatabaseConfigured()) return;
  try {
    await withService(() =>
      exec('SELECT private.log_denied(?, NULL, ?, ?::jsonb)', [
        claims.sub,
        resource,
        JSON.stringify({ code: error?.code ?? null, message: String(error?.message ?? '').slice(0, 200) }),
      ])
    );
  } catch (failure) {
    console.error('Could not record denied access', failure);
  }
}

export const isDeniedError = (error) =>
  error?.code === '42501' || /row-level security|permission denied/i.test(String(error?.message ?? ''));

/** Direct SQL for server flows already inside withUser/withService. */
export const sql = {
  query: (text, params) => driver.query(text, params),
  one: (text, params) => driver.queryOne(text, params),
  run: async (text, params) => (await exec(text, params)).rowCount ?? 0,
};
