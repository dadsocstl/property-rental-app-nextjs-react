import 'server-only';

import { DEMO_DATA } from '@/lib/dev';
import { currentUser, queryOne } from '@/lib/db';
import { addressCacheKey, coordCacheKey, expiresAtFor, providerConfig, zipCacheKey } from '@/lib/property-data/config.js';
import { attachCacheToProperty, readOrgCache, readOrgCacheForProperty, readSharedCache, writeCache } from '@/lib/property-data/cache.js';
import { fetchFairMarketRents, fetchIncomeLimits, lookupZipEntities } from '@/lib/property-data/hud.js';
import { fetchPropertyRecord, fetchRentEstimate } from '@/lib/property-data/rentcast.js';
import { SAMPLE_DISCLAIMER, sampleLookup } from '@/lib/property-data/samples.js';
import { standardizeAddress } from '@/lib/property-data/usps.js';
import { fetchWalkScores } from '@/lib/property-data/walkscore.js';

async function demoOrg() {
  if (DEMO_DATA) return true;
  try {
    const row = await queryOne('SELECT private.is_demo_org() AS is_demo');
    return Boolean(row?.is_demo);
  } catch {
    return false;
  }
}

async function cachedOrFetch(provider, cacheKey, fetcher, { allowExpired = false, force = false } = {}) {
  if (!force) {
    const orgHit = await readOrgCache(provider, cacheKey);
    if (orgHit && (orgHit.fresh || allowExpired)) {
      return { ...unwrapCached(provider, orgHit), fromCache: true };
    }
    const shared = await readSharedCache(provider, cacheKey);
    if (shared && (shared.fresh || allowExpired)) {
      return { ...unwrapCached(provider, shared), fromCache: true };
    }
  }
  const fresh = await fetcher();
  if (fresh?.status === 'ok' && !fresh.isSample) {
    await writeCache({
      provider,
      cacheKey,
      payload: fresh.raw ?? fresh,
      expiresAt: fresh.expiresAt || expiresAtFor(provider),
      isSample: false,
    });
  }
  return { ...fresh, fromCache: false };
}

function unwrapCached(provider, row) {
  const raw = row.payload ?? {};
  if (raw.sample || row.is_sample) {
    return { status: 'ok', provider, isSample: true, disclaimer: SAMPLE_DISCLAIMER, raw, fromCache: true };
  }
  return { status: 'ok', provider, isSample: false, raw, fromCache: true, cachedRow: row };
}

function addressFromUsps(result, fallback) {
  if (result?.status === 'ok' && result.address) return { ...fallback, ...result.address };
  if (result?.raw?.address) {
    const addr = result.raw.address;
    return {
      street: addr.streetAddress || fallback.street,
      secondary: addr.secondaryAddress || fallback.secondary || '',
      city: addr.city || fallback.city,
      state: addr.state || fallback.state,
      zipcode: addr.ZIPCode || fallback.zipcode,
      zipPlus4: addr.ZIPPlus4 || '',
    };
  }
  return fallback;
}

function factsFromCached(result, live) {
  if (live?.facts) return live.facts;
  const raw = result?.raw ?? {};
  if (raw.facts) return raw.facts;
  return {
    beds: raw.bedrooms ?? null,
    baths: raw.bathrooms ?? null,
    squareFeet: raw.squareFootage ?? raw.livingArea ?? null,
    lotSize: raw.lotSize ?? null,
    yearBuilt: raw.yearBuilt ?? null,
    propertyType: raw.propertyType ?? null,
    latitude: raw.latitude ?? null,
    longitude: raw.longitude ?? null,
    taxAssessment: null,
    propertyTax: null,
  };
}

function estimateFromCached(result, live) {
  if (live?.estimate) return live.estimate;
  const raw = result?.raw ?? {};
  if (raw.estimate) return raw.estimate;
  const comps = Array.isArray(raw.comparables) ? raw.comparables : [];
  return {
    rent: raw.rent ?? null,
    rentLow: raw.rentRangeLow ?? null,
    rentHigh: raw.rentRangeHigh ?? null,
    currency: 'USD',
    comps: comps.slice(0, 8).map((comp) => ({
      address: [comp.addressLine1 || comp.formattedAddress, comp.city, comp.state, comp.zipCode].filter(Boolean).join(', '),
      rent: comp.price ?? comp.rent ?? null,
      beds: comp.bedrooms ?? null,
      baths: comp.bathrooms ?? null,
      squareFeet: comp.squareFootage ?? null,
      distance: comp.distance ?? null,
      correlation: comp.correlation ?? null,
      listedDate: comp.listedDate ?? comp.lastSeenDate ?? null,
    })),
  };
}

/**
 * Look up a property while a landlord is adding it (or a unit). Uses cache first so RentCast is
 * never billed twice for the same address. forceRefresh is reserved for lease-renewal scans.
 */
export async function lookupPropertyData(input = {}, { forceRefresh = false, includeWalkScore = false } = {}) {
  const original = {
    street: String(input.street ?? input.location?.street ?? '').trim(),
    secondary: String(input.secondary ?? '').trim(),
    city: String(input.city ?? input.location?.city ?? '').trim(),
    state: String(input.state ?? input.location?.state ?? '').trim(),
    zipcode: String(input.zipcode ?? input.location?.zipcode ?? '').trim(),
  };
  if (await demoOrg()) {
    // Demo org / in-browser demo: labeled samples only. Never pretend they came from a live API.
    return sampleLookup(original);
  }

  const key = addressCacheKey(original);
  const usps = await cachedOrFetch('usps', key, () => standardizeAddress(original));
  const address = addressFromUsps(usps, original);
  const stdKey = addressCacheKey(address);
  const zipKey = zipCacheKey(address.zipcode);

  const propertyType = input.type || input.propertyType;
  const property = await cachedOrFetch(
    'rentcast_property',
    stdKey || key,
    () => fetchPropertyRecord(address, { propertyType }),
  );
  const facts = factsFromCached(property, property.status === 'ok' && property.facts ? property : null);

  const beds = input.beds ?? facts.beds;
  const baths = input.baths ?? facts.baths;
  const squareFeet = input.square_feet ?? input.squareFeet ?? facts.squareFeet;

  const [rent, fmr, il] = await Promise.all([
    cachedOrFetch(
      'rentcast_rent',
      stdKey || key,
      () => fetchRentEstimate(address, { beds, baths, squareFeet, propertyType, force: forceRefresh }),
      { force: forceRefresh },
    ),
    zipKey
      ? cachedOrFetch('hud_fmr', zipKey, () => fetchFairMarketRents(address.zipcode, { beds }))
      : Promise.resolve({ status: 'invalid', provider: 'hud_fmr', message: 'A ZIP Code is required for HUD Fair Market Rents.' }),
    zipKey
      ? cachedOrFetch('hud_il', zipKey, () => fetchIncomeLimits(address.zipcode))
      : Promise.resolve({ status: 'invalid', provider: 'hud_il', message: 'A ZIP Code is required for HUD income limits.' }),
  ]);

  let walk = { status: 'skipped', provider: 'walkscore', message: 'Walk Score is loaded on the public listing page.' };
  if (includeWalkScore) {
    const lat = facts.latitude ?? input.latitude;
    const lon = facts.longitude ?? input.longitude;
    const coordKey = coordCacheKey(lat, lon) || stdKey;
    walk = await cachedOrFetch('walkscore', coordKey || stdKey, () =>
      fetchWalkScores({ ...address, latitude: lat, longitude: lon })
    );
  }

  const cfg = providerConfig();
  const estimate = rent.status === 'ok' ? estimateFromCached(rent, rent.estimate ? rent : null) : null;

  return {
    status: 'ok',
    isSample: false,
    address,
    facts: property.status === 'ok' ? facts : null,
    tax:
      property.status === 'ok'
        ? { assessment: facts.taxAssessment, propertyTax: facts.propertyTax }
        : null,
    rentEstimate: estimate,
    hud: { fmr, incomeLimits: il },
    walkscore: walk,
    providers: {
      usps: usps.status,
      rentcast_property: property.status,
      rentcast_rent: rent.status,
      hud_fmr: fmr.status,
      hud_il: il.status,
      walkscore: walk.status,
    },
    messages: {
      usps: usps.message,
      rentcast_property: property.message,
      rentcast_rent: rent.message,
      hud_fmr: fmr.message,
      hud_il: il.message,
      walkscore: walk.message,
    },
    configured: {
      usps: cfg.usps.configured,
      rentcast: cfg.rentcast.configured,
      hud: cfg.hud.configured,
      walkscore: cfg.walkscore.configured,
    },
    cacheKeys: [
      { provider: 'usps', cacheKey: key },
      { provider: 'rentcast_property', cacheKey: stdKey || key },
      { provider: 'rentcast_rent', cacheKey: stdKey || key },
      zipKey ? { provider: 'hud_fmr', cacheKey: zipKey } : null,
      zipKey ? { provider: 'hud_il', cacheKey: zipKey } : null,
    ].filter(Boolean),
    fromCache: {
      usps: Boolean(usps.fromCache),
      rentcast_property: Boolean(property.fromCache),
      rentcast_rent: Boolean(rent.fromCache),
      hud_fmr: Boolean(fmr.fromCache),
      hud_il: Boolean(il.fromCache),
    },
  };
}

/** After a listing is saved, attach cached rows and (if needed) fetch Walk Score for the public page. */
export async function enrichSavedProperty(propertyId, input = {}) {
  if (!propertyId) return null;
  const lookup = await lookupPropertyData(input, { includeWalkScore: true });
  if (lookup.cacheKeys) await attachCacheToProperty(propertyId, lookup.cacheKeys);
  if (lookup.walkscore?.coordKey) {
    await attachCacheToProperty(propertyId, [{ provider: 'walkscore', cacheKey: lookup.walkscore.coordKey }]);
  }
  return lookup;
}

export async function getNeighborhood(propertyId, location = {}) {
  if (await demoOrg()) {
    const sample = sampleLookup(location);
    return {
      status: 'ok',
      isSample: true,
      disclaimer: SAMPLE_DISCLAIMER,
      walkscore: sample.walkscore,
      hud: sample.hud,
    };
  }

  const cached = propertyId ? await (await import('@/lib/property-data/cache.js')).listNeighborhoodCache(propertyId) : {};
  let walk = cached.walkscore
    ? { status: 'ok', provider: 'walkscore', fromCache: true, raw: cached.walkscore.payload, isSample: Boolean(cached.walkscore.is_sample) }
    : null;
  let fmr = cached.hudFmr
    ? { status: 'ok', provider: 'hud_fmr', fromCache: true, raw: cached.hudFmr.payload, isSample: Boolean(cached.hudFmr.is_sample) }
    : null;
  let il = cached.hudIl
    ? { status: 'ok', provider: 'hud_il', fromCache: true, raw: cached.hudIl.payload, isSample: Boolean(cached.hudIl.is_sample) }
    : null;

  const needsFetch = !walk?.raw || !fmr?.raw;
  if (needsFetch && (location.street || location.zipcode || location.city)) {
    const lookup = await lookupPropertyData(location, { includeWalkScore: true });
    if (propertyId && lookup.cacheKeys) await attachCacheToProperty(propertyId, lookup.cacheKeys);
    return {
      status: 'ok',
      isSample: Boolean(lookup.isSample),
      disclaimer: lookup.disclaimer,
      walkscore: lookup.walkscore,
      hud: lookup.hud,
    };
  }

  return {
    status: 'ok',
    isSample: Boolean(walk?.isSample || fmr?.isSample),
    disclaimer: walk?.isSample || fmr?.isSample ? SAMPLE_DISCLAIMER : undefined,
    walkscore: shapeWalk(walk),
    hud: { fmr: shapeFmr(fmr, location), incomeLimits: shapeIl(il) },
  };
}

function shapeWalk(entry) {
  if (!entry) return { status: 'not_configured', provider: 'walkscore', message: 'Walk Score has not been loaded for this listing yet.' };
  if (entry.scores) return entry;
  const raw = entry.raw ?? {};
  if (raw.sample || entry.isSample) {
    return { ...raw, status: 'ok', isSample: true, disclaimer: SAMPLE_DISCLAIMER, provider: 'walkscore' };
  }
  if (raw.scores) return { status: 'ok', provider: 'walkscore', fromCache: true, ...raw };
  return {
    status: 'ok',
    provider: 'walkscore',
    fromCache: true,
    scores: {
      walk: raw.walkscore ?? null,
      walkDescription: raw.description || '',
      transit: raw.transit?.score ?? null,
      transitDescription: raw.transit?.description || '',
      transitSummary: raw.transit?.summary || '',
      bike: raw.bike?.score ?? null,
      bikeDescription: raw.bike?.description || '',
    },
    branding: {
      logoUrl: raw.logo_url || 'https://cdn.walk.sc/images/api-logo.png',
      moreInfoIcon: raw.more_info_icon || '',
      moreInfoLink: raw.more_info_link || 'https://www.walkscore.com/how-it-works/',
      wsLink: raw.ws_link || 'https://www.walkscore.com',
    },
  };
}

function shapeFmr(entry, location = {}) {
  if (!entry) return { status: 'not_configured', provider: 'hud_fmr' };
  if (entry.rents) return entry;
  const raw = entry.raw ?? {};
  if (raw.sample || entry.isSample) return { ...raw, status: 'ok', isSample: true, disclaimer: SAMPLE_DISCLAIMER, provider: 'hud_fmr' };
  if (raw.rents) return { status: 'ok', provider: 'hud_fmr', fromCache: true, ...raw };
  return { status: 'ok', provider: 'hud_fmr', fromCache: true, raw };
}

function shapeIl(entry) {
  if (!entry) return { status: 'not_configured', provider: 'hud_il' };
  const raw = entry.raw ?? entry;
  if (raw.sample || entry.isSample) return { ...raw, status: 'ok', isSample: true, disclaimer: SAMPLE_DISCLAIMER, provider: 'hud_il' };
  return { status: 'ok', provider: 'hud_il', fromCache: true, ...(raw.medianIncome != null ? raw : { raw }) };
}

export { currentUser };
