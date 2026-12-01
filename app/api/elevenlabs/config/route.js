import { NextResponse } from 'next/server';
import { isElevenLabsConfigured } from '@/lib/server/elevenlabs';

export const dynamic = 'force-dynamic';

export function GET() {
  // The launcher is always enabled. `live` means a signed-in user can start an ElevenLabs conversation
  // (requires the server-only API key). The agent id has a public fallback and is never required here.
  return NextResponse.json({
    enabled: true,
    live: isElevenLabsConfigured(),
    publicFaq: true,
    name: 'Timeless Carat Properties Assistant',
  });
}
