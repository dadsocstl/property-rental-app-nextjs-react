import 'server-only';

import { expiresAtFor, notConfigured, providerConfig, rateLimited } from '@/lib/property-data/config.js';
import { requestJson } from '@/lib/property-data/http.js';
import { reserveCall } from '@/lib/property-data/usage.js';

const BASE = 'https://api.rentcast.io/v1';

function formatAddress({ street, city, state, zipcode }) {
  return [street, city, state, zipcode].map((part) => String(part ?? '').trim()).filter(Boolean).join(', ');
}

function mapPropertyType(type) {
  const value = String(type ?? '').toLowerCase();
  if (value.includes('condo')) return 'Condo';
  if (value.includes('town')) return 'Townhouse';
  if (value.includes('manufactured') || value.includes('mobile')) return 'Manufactured';
  if (value.includes('multi') || value.includes('apartment')) return 'Multi-Family';
  if (value.includes('house') || value.includes('cabin') || value.includes('cottage')) return 'Single Family';
  return undefined;
}

async function rentcastGet(path, params, cfg) {
  if (!(await reserveCall('rentcast', cfg.monthlyLimit))) return { limited: true };
  const url = new URL(`${BASE}${path}`);
  for (const [key, value] of Object.entries(params)) {
    if (value != null && value !== '') url.searchParams.set(key, String(value));
  }
  const result = await requestJson(url, {
    headers: { Accept: 'application/json', 'X-Api-Key': cfg.apiKey },
  });
  return result;
}

/** Public-record facts for one address: beds, baths, living area, tax history, coordinates. */
export async function fetchPropertyRecord(address, { propertyType } = {}) {
  const cfg = providerConfig().rentcast;
  if (!cfg.configured) return notConfigured('rentcast_property', 'RentCast property data');
  const formatted = formatAddress(address);
  if (!formatted) return { status: 'invalid', provider: 'rentcast_property', message: 'An address is required.' };

  const result = await rentcastGet('/properties', { address: formatted, limit: 1 }, cfg);
  if (result.limited) return rateLimited('rentcast_property');
  if (!result.ok) {
    return { status: 'error', provider: 'rentcast_property', message: result.json?.message || result.error || 'RentCast property lookup failed.' };
  }

  const record = Array.isArray(result.json) ? result.json[0] : result.json;
  if (!record) {
    return { status: 'not_found', provider: 'rentcast_property', message: 'RentCast has no public-record match for this address.', raw: result.json };
  }

  const taxYears = Object.keys(record.taxAssessments ?? {}).sort();
  const latestTaxYear = taxYears.at(-1) ?? null;
  const tax = latestTaxYear ? record.taxAssessments[latestTaxYear] : null;
  const taxPaidYears = Object.keys(record.propertyTaxes ?? {}).sort();
  const latestTaxPaidYear = taxPaidYears.at(-1) ?? null;
  const taxPaid = latestTaxPaidYear ? record.propertyTaxes[latestTaxPaidYear] : null;

  return {
    status: 'ok',
    provider: 'rentcast_property',
    isSample: false,
    expiresAt: expiresAtFor('rentcast_property'),
    facts: {
      beds: record.bedrooms ?? null,
      baths: record.bathrooms ?? null,
      squareFeet: record.squareFootage ?? record.livingArea ?? null,
      lotSize: record.lotSize ?? null,
      yearBuilt: record.yearBuilt ?? null,
      propertyType: record.propertyType ?? propertyType ?? null,
      latitude: record.latitude ?? null,
      longitude: record.longitude ?? null,
      taxAssessment: tax
        ? { year: latestTaxYear, value: tax.value ?? tax.total ?? null, land: tax.land ?? null, improvements: tax.improvements ?? null }
        : null,
      propertyTax: taxPaid ? { year: latestTaxPaidYear, total: taxPaid.total ?? taxPaid.value ?? null } : null,
    },
    raw: record,
  };
}

/** Long-term rent estimate and comps. Call once per unit add or lease renewal; otherwise use the cache. */
export async function fetchRentEstimate(address, { beds, baths, squareFeet, propertyType, force = false } = {}) {
  const cfg = providerConfig().rentcast;
  if (!cfg.configured) return notConfigured('rentcast_rent', 'RentCast rent estimate');
  const formatted = formatAddress(address);
  if (!formatted) return { status: 'invalid', provider: 'rentcast_rent', message: 'An address is required.' };

  const params = {
    address: formatted,
    propertyType: mapPropertyType(propertyType),
    bedrooms: beds,
    bathrooms: baths,
    squareFootage: squareFeet,
    compCount: 8,
  };

  const result = await rentcastGet('/avm/rent/long-term', params, cfg);
  if (result.limited) return rateLimited('rentcast_rent');
  if (!result.ok || result.json == null) {
    return { status: 'error', provider: 'rentcast_rent', message: result.json?.message || result.error || 'RentCast rent estimate failed.' };
  }

  const raw = result.json;
  const comps = Array.isArray(raw.comparables) ? raw.comparables : [];
  return {
    status: 'ok',
    provider: 'rentcast_rent',
    isSample: false,
    expiresAt: expiresAtFor('rentcast_rent'),
    estimate: {
      rent: raw.rent ?? null,
      rentLow: raw.rentRangeLow ?? null,
      rentHigh: raw.rentRangeHigh ?? null,
      currency: 'USD',
      comps: comps.slice(0, 8).map((comp) => ({
        address: [comp.addressLine1 || comp.formattedAddress, comp.city, comp.state, comp.zipCode]
          .filter(Boolean)
          .join(', '),
        rent: comp.price ?? comp.rent ?? null,
        beds: comp.bedrooms ?? null,
        baths: comp.bathrooms ?? null,
        squareFeet: comp.squareFootage ?? null,
        distance: comp.distance ?? null,
        correlation: comp.correlation ?? null,
        listedDate: comp.listedDate ?? comp.lastSeenDate ?? null,
      })),
    },
    raw,
    refreshed: Boolean(force),
  };
}
