import { NextResponse } from 'next/server';
import { lookupPermitActivity } from '@/lib/permits';
import { jsonError } from '@/lib/payment-input';
import { rateLimit } from '@/lib/server/route-guard';

export const dynamic = 'force-dynamic';

/** Public, key-free permit and zoning lookup for a street address. Cached server-side. */
export async function GET(request) {
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || request.headers.get('x-real-ip') || 'anon';
  const limited = await rateLimit(`permits:${ip}`, { max: 30, windowSeconds: 600 });
  if (limited) return limited;

  const url = new URL(request.url);
  const street = url.searchParams.get('street')?.trim() || '';
  const city = url.searchParams.get('city')?.trim() || '';
  const state = url.searchParams.get('state')?.trim() || '';
  const zipcode = url.searchParams.get('zipcode')?.trim() || url.searchParams.get('zip')?.trim() || '';
  const lat = url.searchParams.get('lat');
  const lng = url.searchParams.get('lng');
  const countyFips = url.searchParams.get('countyFips')?.trim() || '';

  if (!street && !city && (lat == null || lng == null)) {
    return jsonError('A street address or coordinates are required.', 400);
  }

  try {
    const result = await lookupPermitActivity({
      street,
      city,
      state,
      zipcode,
      lat: lat == null || lat === '' ? undefined : Number(lat),
      lng: lng == null || lng === '' ? undefined : Number(lng),
      countyFips: countyFips || undefined,
    });
    return NextResponse.json(result, { headers: { 'Cache-Control': 'public, max-age=300' } });
  } catch (error) {
    console.error('Permit lookup failed', error);
    return jsonError('Permit and zoning records are not available right now.', 502);
  }
}
