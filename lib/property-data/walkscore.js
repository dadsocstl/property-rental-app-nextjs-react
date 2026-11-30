import 'server-only';

import { coordCacheKey, expiresAtFor, notConfigured, providerConfig, rateLimited } from '@/lib/property-data/config.js';
import { requestJson } from '@/lib/property-data/http.js';
import { reserveCall } from '@/lib/property-data/usage.js';

const SCORE_URL = 'https://api.walkscore.com/score';

/**
 * Walk, Transit and Bike scores for a location. Requires latitude and longitude (from RentCast or a map geocode).
 * Never invents coordinates or scores.
 */
export async function fetchWalkScores({ street, city, state, zipcode, latitude, longitude } = {}) {
  const cfg = providerConfig().walkscore;
  if (!cfg.configured) return notConfigured('walkscore', 'Walk Score');
  const lat = Number(latitude);
  const lon = Number(longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return {
      status: 'invalid',
      provider: 'walkscore',
      message: 'Walk Score needs a latitude and longitude. Add the property first so tax and public-record data can supply coordinates, or configure geocoding.',
    };
  }

  if (!(await reserveCall('walkscore', cfg.monthlyLimit))) return rateLimited('walkscore');

  const address = [street, city, state, zipcode].map((part) => String(part ?? '').trim()).filter(Boolean).join(', ');
  const url = new URL(SCORE_URL);
  url.searchParams.set('format', 'json');
  url.searchParams.set('lat', String(lat));
  url.searchParams.set('lon', String(lon));
  url.searchParams.set('address', address);
  url.searchParams.set('transit', '1');
  url.searchParams.set('bike', '1');
  url.searchParams.set('wsapikey', cfg.apiKey);

  const result = await requestJson(url);
  if (!result.ok || !result.json) {
    return { status: 'error', provider: 'walkscore', message: result.error || 'Walk Score request failed.' };
  }
  const raw = result.json;
  // Status 1 is a successful score. Other codes mean unavailable / invalid key / etc.
  if (Number(raw.status) !== 1 && raw.walkscore == null) {
    return {
      status: 'unavailable',
      provider: 'walkscore',
      message: 'Walk Score is not available for this location.',
      raw,
      wsLink: raw.ws_link || 'https://www.walkscore.com',
    };
  }

  return {
    status: 'ok',
    provider: 'walkscore',
    isSample: false,
    expiresAt: expiresAtFor('walkscore'),
    coordKey: coordCacheKey(lat, lon),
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
    raw,
  };
}
