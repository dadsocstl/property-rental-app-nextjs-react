// Database access used by the business modules in lib/core.
//
// The same SQL runs on two engines:
//   * demo mode (NEXT_PUBLIC_DEMO_DATA): SQLite in the browser (lib/sqlite.js), seeded with sample data;
//   * live: Supabase Postgres, on the server only (lib/server/pg.js registers itself here). Every query runs
//     as the signed-in user's database role, so Row Level Security applies to all of it.
// Keep SQL in lib/core to the common dialect: `?` placeholders, RETURNING, ON CONFLICT, TRUE/FALSE, lower().

const SERVER_DRIVER = Symbol.for('timeless-carat.db-driver');

export function registerServerDriver(driver) {
  globalThis[SERVER_DRIVER] = driver;
}

let browserDriver = null;

function driver() {
  if (typeof window === 'undefined') {
    const server = globalThis[SERVER_DRIVER];
    if (!server) throw new Error('No server database driver is registered');
    return server;
  }
  browserDriver ??= import('@/lib/sqlite');
  return browserDriver;
}

export async function query(sql, params = []) {
  return (await driver()).query(sql, params);
}

export async function queryOne(sql, params = []) {
  return (await driver()).queryOne(sql, params);
}

/** `work` receives `{ run, get }`: run returns the number of rows changed, get returns the first row or null. */
export async function transaction(work) {
  return (await driver()).transaction(work);
}

/** The signed-in user's profile row (id, email, username, image, role), or null. */
export async function currentUser() {
  return (await driver()).currentUser();
}

/** Runs `work` with server privileges (service role) inside the current transaction. Server code only. */
export async function elevated(work) {
  return (await driver()).elevated(work);
}
