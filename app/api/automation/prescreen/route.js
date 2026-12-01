import { DEMO_DATA } from '@/lib/dev';
import { publicErrorMessage } from '@/lib/server/errors';
import { isDatabaseConfigured, sql, withUser } from '@/lib/server/pg';
import { preferredOrgId } from '@/lib/server/org';
import { rateLimit } from '@/lib/server/route-guard';
import { getVerifiedClaims } from '@/lib/supabase/server';
import { json } from '@/lib/workflows/http';
import { bookTour, runPrescreen, tourSlots } from '@/lib/workflows/applicant-prescreen';

export const dynamic = 'force-dynamic';

// /prescreen page backend.
//   GET ?property=<uuid>        available units + published criteria (public)
//   GET ?prescreen=<id>         open tour slots for the caller's qualifying prescreen
//   POST { unit_id, ...answers } run the prescreen (signed in)
//   PUT  { prescreen_id, showing_id } book a tour

async function caller() {
  if (DEMO_DATA || !isDatabaseConfigured()) return { error: json({ error: 'Prescreening runs on the live site' }, 503) };
  const claims = await getVerifiedClaims();
  return { claims };
}

export async function GET(request) {
  const { claims, error } = await caller();
  if (error) return error;
  const url = new URL(request.url);
  try {
    if (url.searchParams.get('prescreen')) {
      if (!claims) return json({ error: 'Sign in first' }, 401);
      return json(await withUser(claims, () => tourSlots(Number(url.searchParams.get('prescreen'))), { orgId: await preferredOrgId() }));
    }
    const propertyId = url.searchParams.get('property');
    const unitId = Number(url.searchParams.get('unit')) || null;
    const data = await withUser(claims, async () => {
      const units = await sql.query(
        `SELECT u.id, u.name, u.bedrooms, u.bathrooms, u.market_rent_cents, u.property_id, p.name AS property_name
         FROM public.units u JOIN public.properties p ON p.id = u.property_id
         WHERE p.listing_status = 'published' AND u.status = 'vacant' AND (u.property_id = ?::uuid OR u.id = ?::bigint)
         ORDER BY u.name LIMIT 50`,
        [propertyId, unitId]
      );
      const pid = propertyId ?? units[0]?.property_id ?? null;
      const criteria = pid
        ? await sql.one(
            `SELECT min_income_to_rent, occupants_per_bedroom, extra_occupants, pet_policy, max_pets, max_move_in_days, notes
             FROM public.screening_criteria WHERE property_id = ?::uuid`,
            [pid]
          )
        : null;
      return { units, criteria };
    });
    return json({ ...data, signed_in: Boolean(claims) });
  } catch (failure) {
    return json({ error: publicErrorMessage(failure) }, 400);
  }
}

export async function POST(request) {
  const { claims, error } = await caller();
  if (error) return error;
  if (!claims) return json({ error: 'Sign in to prescreen' }, 401);
  const limited = await rateLimit(`prescreen:${claims.sub}`, { max: 10, windowSeconds: 3600 });
  if (limited) return limited;
  const body = await request.json().catch(() => ({}));
  try {
    const result = await withUser(
      claims,
      async () => {
        const me = await sql.one('SELECT username, email FROM public.profiles WHERE id = auth.uid()');
        return runPrescreen(body, { profileId: claims.sub, email: me?.email ?? claims.email, name: me?.username, source: 'web' });
      },
      { orgId: await preferredOrgId() }
    );
    return json(result);
  } catch (failure) {
    return json({ error: publicErrorMessage(failure) }, 400);
  }
}

export async function PUT(request) {
  const { claims, error } = await caller();
  if (error) return error;
  if (!claims) return json({ error: 'Sign in first' }, 401);
  const body = await request.json().catch(() => ({}));
  try {
    const result = await withUser(
      claims,
      async () => {
        const me = await sql.one('SELECT username FROM public.profiles WHERE id = auth.uid()');
        return bookTour(Number(body.prescreen_id), Number(body.showing_id), { profileId: claims.sub, name: me?.username });
      },
      { orgId: await preferredOrgId() }
    );
    return json(result);
  } catch (failure) {
    return json({ error: publicErrorMessage(failure) }, 400);
  }
}
