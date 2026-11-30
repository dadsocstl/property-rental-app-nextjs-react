import { NextResponse } from 'next/server';
import { verifyToolToken } from '@/lib/server/assistant-token';
import { TOOLS, runTool } from '@/lib/server/assistant-tools';
import { publicErrorMessage } from '@/lib/server/errors';
import { isDatabaseConfigured, isDeniedError, logDenied, withUser } from '@/lib/server/pg';
import { rateLimit } from '@/lib/server/route-guard';

export const dynamic = 'force-dynamic';

const json = (body, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

/**
 * Server tools for the ElevenLabs agent ("webhook" tools). ElevenLabs calls these during a conversation with
 * `Authorization: Bearer {{tool_token}}`; the token was minted for the signed-in user when the conversation
 * started. Queries run as that user (RLS + ABAC), every call is written to the audit log, and requests
 * without a valid token are refused (and the refusal is logged when the user is known).
 */
export async function POST(request, { params }) {
  const { tool } = await params;
  if (!Object.hasOwn(TOOLS, tool)) return json({ error: 'Unknown tool' }, 404);
  if (!isDatabaseConfigured()) return json({ error: 'The database is not connected' }, 503);

  const token = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  const identity = verifyToolToken(token);
  if (!identity) return json({ error: 'This conversation is not signed in. Ask the user to sign in and start again.' }, 401);

  const limited = await rateLimit(`assistant-tool:${identity.sub}`, { max: 60, windowSeconds: 300 });
  if (limited) return limited;

  const args = await request.json().catch(() => ({}));
  const claims = { sub: identity.sub, email: identity.email, role: 'authenticated' };
  try {
    const result = await withUser(claims, () => runTool(tool, args && typeof args === 'object' ? args : {}), { orgId: identity.org });
    return json(result ?? {});
  } catch (error) {
    if (isDeniedError(error)) await logDenied(claims, `assistant:${tool}`, error);
    return json({ error: publicErrorMessage(error) }, isDeniedError(error) ? 403 : 400);
  }
}
