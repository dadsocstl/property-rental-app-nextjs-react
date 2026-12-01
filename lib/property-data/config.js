import 'server-only';

// Server-side availability of third-party property-data APIs. A missing key turns that service off;
// the UI shows "not configured" and no request is made. Never invent a response to stand in for a live call
// except in demo mode, which uses clearly labeled sample payloads (is_sample).

function present(name) {
  return (process.env[name] ?? '').trim();
}

function limit(name, fallback) {
  const value = Number(present(name));
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

/** Current key status and monthly caps for each paid or registered API. */
export function providerConfig() {
  const rentcastKey = present('RENTCAST_API_KEY');
  const hudToken = present('HUD_USER_TOKEN') || present('HUD_API_TOKEN');
  const walkKey = present('WALKSCORE_API_KEY');
  const uspsId = present('USPS_CLIENT_ID');
  const uspsSecret = present('USPS_CLIENT_SECRET');
  return {
    rentcast: { configured: Boolean(rentcastKey), apiKey: rentcastKey, monthlyLimit: limit('RENTCAST_MONTHLY_LIMIT', 40) },
    hud: { configured: Boolean(hudToken), token: hudToken, monthlyLimit: limit('HUD_MONTHLY_LIMIT', 500) },
    walkscore: { configured: Boolean(walkKey), apiKey: walkKey, monthlyLimit: limit('WALKSCORE_MONTHLY_LIMIT', 200) },
    usps: {
      configured: Boolean(uspsId && uspsSecret),
      clientId: uspsId,
      clientSecret: uspsSecret,
      monthlyLimit: limit('USPS_MONTHLY_LIMIT', 200),
    },
  };
}

export function notConfigured(provider, feature) {
  return { status: 'not_configured', provider, message: `${feature} is not configured.` };
}

export function rateLimited(provider) {
  return {
    status: 'rate_limited',
    provider,
    message: 'The monthly call limit for this service has been reached. Cached data will be used when available.',
  };
}

function clean(value) {
  return String(value ?? '')
    .trim()
    .toUpperCase()
    .replace(/[.,#]/g, ' ')
    .replace(/\s+/g, ' ');
}

export function zipCacheKey(zipcode) {
  const zip = String(zipcode ?? '').replace(/\D/g, '').slice(0, 5);
  return zip.length === 5 ? `zip:${zip}` : '';
}

export function addressCacheKey({ street = '', secondary = '', city = '', state = '', zipcode = '' } = {}) {
  const parts = [clean(street), clean(secondary), clean(city), clean(state), String(zipcode ?? '').replace(/\D/g, '').slice(0, 5)].filter(Boolean);
  return parts.join('|');
}

export function coordCacheKey(lat, lon) {
  const latitude = Number(lat);
  const longitude = Number(lon);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return '';
  return `${latitude.toFixed(5)},${longitude.toFixed(5)}`;
}

const TTL_DAYS = {
  usps: 180,
  rentcast_property: 180,
  rentcast_rent: 60,
  hud_fmr: 365,
  hud_il: 365,
  hud_crosswalk: 365,
  walkscore: 180,
};

export function expiresAtFor(provider) {
  const days = TTL_DAYS[provider] ?? 90;
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
}
