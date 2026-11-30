import 'server-only';
import { cookies } from 'next/headers';

export const ORG_COOKIE = 'tcp_org';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The organization the browser asked to work in (a hint only: the database ignores it unless the caller is a
 * member, see SELECT_ORG in lib/server/pg.js and private.current_org_id()).
 */
export async function preferredOrgId() {
  try {
    const value = (await cookies()).get(ORG_COOKIE)?.value;
    return value && UUID.test(value) ? value : null;
  } catch {
    return null;
  }
}
