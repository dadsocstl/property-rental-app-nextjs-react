import { NextResponse } from 'next/server';
import { DEMO_DATA } from '@/lib/dev';
import { jsonError } from '@/lib/payment-input';
import { canMintToolTokens, mintToolToken } from '@/lib/server/assistant-token';
import { conversationToken, isElevenLabsConfigured, signedUrl } from '@/lib/server/elevenlabs';
import { sql, withUser } from '@/lib/server/pg';
import { isDemoClaims } from '@/lib/server/demo';
import { rateLimit, requireCaller } from '@/lib/server/route-guard';

export const dynamic = 'force-dynamic';

/**
 * Starts a conversation with the site assistant, for signed-in users only. The ElevenLabs credential
 * (signed URL for text, conversation token for voice/WebRTC) is single-use and expires in minutes. The
 * response also carries the dynamic variables the agent receives: who the user is, their organization and
 * role, and a signed tool token that the agent's server tools present so their queries run as this user.
 */
export async function POST(request) {
  if (!isElevenLabsConfigured()) return jsonError('The assistant is not set up yet', 503);
  // In-browser sample data (DEMO_DATA) has no real Supabase user for RLS-scoped tools.
  // Live demo personas (Demo Landlord / Demo Tenant / Demo Contractor) use real auth and are allowed.
  if (DEMO_DATA) return jsonError('Sign in to a live or demo account to use the assistant', 401);
  const { caller, response } = await requireCaller(request);
  if (response) return response;
  const limited = await rateLimit(`elevenlabs:${caller.userId}`, { max: 12, windowSeconds: 600 });
  if (limited) return limited;

  const body = await request.json().catch(() => null);
  try {
    const context = await withUser(
      caller.claims,
      () =>
        sql.one(
          `SELECT p.username, COALESCE((SELECT private.org_role()), 'user') AS role, o.id AS org_id, o.name AS org_name
           FROM public.profiles p LEFT JOIN public.organizations o ON o.id = (SELECT private.current_org_id())
           WHERE p.id = auth.uid()`
        ),
      { orgId: caller.orgId }
    );
    const dynamicVariables = {
      user_name: String(context?.username ?? 'there').slice(0, 60),
      user_role: context?.role ?? 'user',
      org_name: context?.org_name ?? 'Timeless Carat Properties',
      is_demo: isDemoClaims(caller.claims) ? 'true' : 'false',
      tool_token: canMintToolTokens() ? mintToolToken({ sub: caller.userId, email: caller.email, org: context?.org_id }) : '',
    };
    const credential = body?.mode === 'voice' ? { conversationToken: await conversationToken() } : { signedUrl: await signedUrl() };
    return NextResponse.json({ ...credential, dynamicVariables, userId: caller.userId }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('Assistant session failed', error);
    return jsonError('The assistant is unavailable right now', 502);
  }
}
