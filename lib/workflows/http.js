import 'server-only';
import { NextResponse } from 'next/server';
import { DEMO_DATA } from '@/lib/dev';
import { isDatabaseConfigured, sql, withUser } from '@/lib/server/pg';
import { preferredOrgId } from '@/lib/server/org';
import { getVerifiedClaims } from '@/lib/supabase/server';

export { verifyElevenLabsSignature, verifyHexHmac } from '@/lib/workflows/signatures';

export const json = (body, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

/**
 * Resolves a signed-in caller and their role in the current organization. `need`: 'any' | 'manager' | 'admin'.
 * Returns { caller } or { response }.
 */
export async function requireRole(need = 'manager') {
  if (DEMO_DATA || !isDatabaseConfigured()) return { response: json({ error: 'Automation runs on the live database only.' }, 503) };
  const claims = await getVerifiedClaims();
  if (!claims) return { response: json({ error: 'Sign in first' }, 401) };
  const orgId = await preferredOrgId();
  const who = await withUser(claims, () => sql.one('SELECT private.org_role() AS role, private.current_org_id() AS org_id'), { orgId });
  const role = who?.role ?? null;
  if (need === 'admin' && role !== 'admin') return { response: json({ error: 'Only administrators can do that' }, 403) };
  if (need === 'manager' && !['admin', 'landlord'].includes(role)) return { response: json({ error: 'Only property managers can do that' }, 403) };
  return { caller: { claims, orgId: who?.org_id ?? orgId, role, userId: claims.sub, email: claims.email } };
}
