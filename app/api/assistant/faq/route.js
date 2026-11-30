import { NextResponse } from 'next/server';
import { answerPublicFaq } from '@/lib/assistant/public-faq';
import { jsonError } from '@/lib/payment-input';
import { rateLimit } from '@/lib/server/route-guard';

export const dynamic = 'force-dynamic';

/** Public FAQ answers. No ElevenLabs key and no account data. */
export async function POST(request) {
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || request.headers.get('x-real-ip') || 'anon';
  const limited = await rateLimit(`assistant-faq:${ip}`, { max: 40, windowSeconds: 600 });
  if (limited) return limited;

  const body = await request.json().catch(() => null);
  const question = typeof body?.question === 'string' ? body.question.slice(0, 500) : '';
  if (!question.trim()) return jsonError('Type a question first.', 400);
  return NextResponse.json(answerPublicFaq(question), { headers: { 'Cache-Control': 'no-store' } });
}
