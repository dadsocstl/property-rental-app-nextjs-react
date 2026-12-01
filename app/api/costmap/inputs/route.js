import { NextResponse } from 'next/server';
import * as core from '@/lib/core/costmap';
import { isDatabaseConfigured, withUser } from '@/lib/server/pg';
import { getVerifiedClaims } from '@/lib/supabase/server';
import { publicErrorMessage } from '@/lib/server/errors';
import { preferredOrgId } from '@/lib/server/org';

export const dynamic = 'force-dynamic';

function json(body, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request) {
  if (!isDatabaseConfigured()) return json({ error: 'The database is not connected' }, 503);
  const claims = await getVerifiedClaims();
  if (!claims) return json({ error: 'You must be signed in to do that' }, 401);
  const body = await request.json().catch(() => null);
  if (!body?.property_id) return json({ error: 'property_id is required' }, 400);
  try {
    const saved = await withUser(claims, () => core.upsertCostInputs(body.property_id, body), { orgId: await preferredOrgId() });
    return json({ data: saved });
  } catch (error) {
    return json({ error: publicErrorMessage(error) }, 400);
  }
}
