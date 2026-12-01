import { NextResponse } from 'next/server';
import { DEMO_DATA } from '@/lib/dev';
import { composePropertyCost } from '@/lib/costmap/index.js';
import { fallbackReference } from '@/lib/costmap/reference-fallback.js';
import { sampleCostInputs, isSampleProperty } from '@/lib/costmap/samples.js';
import { layersToGeoJSON } from '@/lib/costmap/layers.js';
import * as core from '@/lib/core/costmap';
import * as data from '@/lib/core/data';
import { isDatabaseConfigured, withUser } from '@/lib/server/pg';
import { getVerifiedClaims } from '@/lib/supabase/server';
import { publicErrorMessage } from '@/lib/server/errors';
import { preferredOrgId } from '@/lib/server/org';

export const dynamic = 'force-dynamic';

function json(body, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

function mortgageFrom(url) {
  const rate = url.searchParams.get('rate');
  const term = url.searchParams.get('term');
  const down = url.searchParams.get('down');
  const close = url.searchParams.get('close');
  return {
    annualRatePercent: rate != null && rate !== '' ? Number(rate) : undefined,
    termYears: term != null && term !== '' ? Number(term) : 30,
    downPaymentCents: down != null && down !== '' ? Math.round(Number(down) * 100) : undefined,
    closingDate: close || undefined,
  };
}

async function loadLive(id, claims, mortgageInput) {
  return withUser(claims, async () => {
    const property = await data.getPropertyById(id);
    if (!property) return { error: 'Property not found', status: 404 };
    const state = property.location?.state;
    const inputs = await core.getCostInputs(property._id);
    const hoaDocs = await core.listHoaDocuments(property._id);
    const ref = await core.referenceBundle({
      state,
      countyFips: inputs?.county_fips,
      countyName: inputs?.county_name,
    });
    const ho3 = ref.insurance.ho3;
    const ho4 = ref.insurance.ho4;
    const composed = await composePropertyCost({
      property,
      inputs,
      rule: ref.rule,
      levy: ref.levy,
      insuranceAverage: ho3 ? { ...ho3, ho4 } : ho4 ? { ...ho4, ho4 } : null,
      electricAverage: ref.electric,
      mortgageInput: {
        ...mortgageInput,
        purchasePriceCents: mortgageInput.purchasePriceCents ?? inputs?.listing_price_cents,
      },
    });
    // Rebuild renter insurance with HO-4 when we have it.
    return {
      property_id: property._id,
      property: { name: property.name, location: property.location, rates: property.rates },
      can_edit: Boolean(claims?.sub),
      levy_context: ref.levyContext,
      hoa_documents: hoaDocs,
      geojson: layersToGeoJSON(composed.layers),
      ...composed,
      insurance: ref.insurance,
      electric: ref.electric,
      rule: ref.rule,
      levy: ref.levy,
    };
  }, { orgId: await preferredOrgId() });
}

export async function GET(request, { params }) {
  const { id } = await params;
  const mortgageInput = mortgageFrom(new URL(request.url));
  try {
    if (isDatabaseConfigured() && !isSampleProperty({ id })) {
      const claims = await getVerifiedClaims();
      const payload = await loadLive(id, claims, mortgageInput);
      if (payload?.error) return json({ error: payload.error }, payload.status ?? 400);
      return json(payload);
    }

    // Demo / sample path: cited fallback figures + labeled sample inputs. No live service calls
    // are required for the page to render; layers are the labeled sample set.
    const state = 'MO';
    const ref = fallbackReference({ state, countyFips: '29510', countyName: 'St. Louis City' });
    const property = {
      id,
      _id: id,
      name: 'Sample listing',
      location: { street: 'Sample listing, Central West End', city: 'St. Louis', state: 'MO', zipcode: '63108' },
      rates: { monthly: 1850 },
      is_sample: true,
    };
    const composed = await composePropertyCost({
      property,
      inputs: sampleCostInputs(),
      rule: ref.rule,
      levy: ref.levy,
      insuranceAverage: { ...ref.insurance.ho3, ho4: ref.insurance.ho4 },
      electricAverage: ref.electric,
      mortgageInput: { ...mortgageInput, purchasePriceCents: sampleCostInputs().listing_price_cents, annualRatePercent: mortgageInput.annualRatePercent ?? 6.5, termYears: mortgageInput.termYears ?? 30, downPaymentCents: mortgageInput.downPaymentCents ?? 6500000 },
      forceSample: true,
    });
    return json({
      property_id: id,
      property: { name: property.name, location: property.location, rates: property.rates },
      can_edit: false,
      levy_context: ref.levyContext,
      hoa_documents: [],
      geojson: layersToGeoJSON(composed.layers),
      ...composed,
      insurance: ref.insurance,
      electric: ref.electric,
      rule: ref.rule,
      levy: ref.levy,
      demo: DEMO_DATA,
    });
  } catch (error) {
    return json({ error: publicErrorMessage(error) }, 400);
  }
}
