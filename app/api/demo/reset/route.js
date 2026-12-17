import { NextResponse } from 'next/server';
import { demoOrgId, isDemoClaims, resetDemoData } from '@/lib/server/demo';
import { jsonError } from '@/lib/payment-input';
import { isPlatformAdminEmail } from '@/lib/server/admin-emails';
import { preferredOrgId } from '@/lib/server/org';
import { sql, withUser } from '@/lib/server/pg';
import { requireCaller } from '@/lib/server/route-guard';

export const dynamic = 'force-dynamic';

/** Restores the sample demo organization. Demo users, the demo org admin, and platform admins may run it. */
export async function POST(request) {
  const { caller, response } = await requireCaller(request);
  if (response) return response;

  let allowed = isDemoClaims(caller.claims) || (await isPlatformAdminEmail(caller.email));
  if (!allowed) {
    const demoId = await demoOrgId();
    const role = await withUser(
      caller.claims,
      () => sql.one('SELECT private.org_role() AS role, private.current_org_id() AS org_id'),
      { orgId: (await preferredOrgId()) || demoId }
    );
    allowed = role?.role === 'admin' && demoId && role.org_id === demoId;
  }
  if (!allowed) return jsonError('Only a demo user or an administrator of the demo organization can reset the sample data', 403);

  try {
    const row = await resetDemoData();
    return NextResponse.json({ ok: true, result: row?.result ?? row, message: 'The demo data has been restored.' });
  } catch (error) {
    console.error('Demo reset failed', error?.message);
    return jsonError('Could not reset the demo. Please try again.', 503);
  }
}
