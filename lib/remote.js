// Shown when a live deployment has no DATABASE_URL; components/RequireSession.jsx renders it as a setup notice.
export const DATABASE_NOT_CONNECTED = 'The database is not connected yet.';

// Client-side half of lib/server/action.js: unwraps `{ data } | { error }` from a Server Action.
export async function unwrap(promise) {
  const result = await promise;
  if (result?.error) throw new Error(result.error);
  return result?.data;
}
