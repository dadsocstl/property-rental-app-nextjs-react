// Client-side half of lib/server/action.js: unwraps `{ data } | { error }` from a Server Action.
export async function unwrap(promise) {
  const result = await promise;
  if (result?.error) throw new Error(result.error);
  return result?.data;
}
