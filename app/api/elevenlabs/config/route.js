import { NextResponse } from 'next/server';
import { isElevenLabsConfigured } from '@/lib/server/elevenlabs';

export const dynamic = 'force-dynamic';

export function GET() {
  return NextResponse.json({ enabled: isElevenLabsConfigured(), name: 'Timeless Carat Properties Assistant' });
}
