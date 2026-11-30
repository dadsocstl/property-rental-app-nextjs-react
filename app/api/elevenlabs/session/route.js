import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/payment-input';
import { conversationToken, isElevenLabsConfigured, signedUrl } from '@/lib/server/elevenlabs';
import { clientIp, rateLimit } from '@/lib/server/route-guard';

export const dynamic = 'force-dynamic';

/**
 * Starts a conversation with the site assistant. Visitors do not need an account, so sessions are rate
 * limited per IP address. Each response is a single-use credential that expires in minutes.
 */
export async function POST(request) {
  if (!isElevenLabsConfigured()) return jsonError('The assistant is not set up yet', 503);
  const limited = await rateLimit(`elevenlabs:${clientIp(request)}`, { max: 12, windowSeconds: 600 });
  if (limited) return limited;

  const body = await request.json().catch(() => null);
  try {
    if (body?.mode === 'voice') return NextResponse.json({ conversationToken: await conversationToken() }, { headers: { 'Cache-Control': 'no-store' } });
    return NextResponse.json({ signedUrl: await signedUrl() }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return jsonError(error.message, 502);
  }
}
