import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { demoPersona, DEMO_LOGIN_ENABLED, demoOrgId, readDemoPassword, ensureDemoData, isDemoModeEnabled } from '@/lib/server/demo';
import { ORG_COOKIE } from '@/lib/server/org';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { isSupabaseConfigured } from '@/lib/supabase/config';
import { jsonError } from '@/lib/payment-input';
import { rateLimit } from '@/lib/server/route-guard';

export const dynamic = 'force-dynamic';

/**
 * Signs the visitor in as Demo Landlord, Demo Tenant or Demo Contractor. The password stays on the server;
 * the browser only selects a persona and receives a session cookie.
 */
export async function POST(request) {
  if (!DEMO_LOGIN_ENABLED && !isDemoModeEnabled()) return jsonError('The live demo is turned off on this deployment', 404);
  if (!isSupabaseConfigured()) return jsonError('Accounts are not available yet: the site owner still needs to connect Supabase.', 503);

  const limited = await rateLimit('demo-login', { max: 20, windowSeconds: 600 });
  if (limited) return limited;

  const body = await request.json().catch(() => null);
  const profile = demoPersona(body?.persona || body?.role);
  if (!profile) return jsonError('Choose Demo Landlord, Demo Tenant or Demo Contractor', 400);

  try {
    await ensureDemoData();
  } catch (error) {
    console.error('Demo seed failed', error?.message);
    return jsonError('The demo is not ready yet. Please try again in a moment.', 503);
  }

  const password = await readDemoPassword();
  if (!password) return jsonError('The demo password is not configured yet.', 503);

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email: profile.email, password });
  if (error || !data.session) {
    console.error('Demo sign-in failed', error?.message);
    return jsonError('Could not start the demo. Please try again in a moment.', 503);
  }

  const orgId = await demoOrgId();
  if (orgId) {
    (await cookies()).set(ORG_COOKIE, orgId, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure: process.env.NODE_ENV === 'production',
      maxAge: 60 * 60 * 24 * 30,
    });
  }

  return NextResponse.json({ ok: true, persona: profile.id, name: profile.name, redirect: profile.home });
}
