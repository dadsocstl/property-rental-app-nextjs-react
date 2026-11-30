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
function exec(sql, params = []) {
  const current = store();
  const next = current.queue.then(() => current.client.query(toPositional(sql), params));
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
    return (
      await exec('SELECT id, email, username, image, role, created_at, updated_at FROM public.profiles WHERE id = auth.uid()')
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

async function inTransaction(role, claims, work) {
  const client = await pool().connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `SELECT set_config('request.jwt.claims', $1, true), set_config('request.jwt.claim.sub', $2, true),
              set_config('role', $3, true)`,
      [JSON.stringify(claims ?? { role }), claims?.sub ?? '', role]
    );
    const result = await context.run({ client, claims, role, queue: Promise.resolve() }, work);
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
export function withUser(claims, work) {
  return inTransaction(claims?.sub ? 'authenticated' : 'anon', claims?.sub ? claims : null, work);
}

/** Runs `work` with the service role (bypasses RLS). Only for server flows such as Stripe webhooks. */
export function withService(work) {
  return inTransaction('service_role', null, work);
}

/** Direct SQL for server flows already inside withUser/withService. */
export const sql = {
  query: (text, params) => driver.query(text, params),
  one: (text, params) => driver.queryOne(text, params),
  run: async (text, params) => (await exec(text, params)).rowCount ?? 0,
};
