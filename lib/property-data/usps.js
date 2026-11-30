import 'server-only';

import { expiresAtFor, notConfigured, providerConfig, rateLimited } from '@/lib/property-data/config.js';
import { requestJson } from '@/lib/property-data/http.js';
import { reserveCall } from '@/lib/property-data/usage.js';

const TOKEN_URL = 'https://apis.usps.com/oauth2/v3/token';
const ADDRESS_URL = 'https://apis.usps.com/addresses/v3/address';

let cachedToken = { value: '', expiresAt: 0 };

async function accessToken(cfg) {
  if (cachedToken.value && Date.now() < cachedToken.expiresAt - 30_000) return { ok: true, token: cachedToken.value };
  const result = await requestJson(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      grant_type: 'client_credentials',
    }),
  });
  if (!result.ok || !result.json?.access_token) {
    return { ok: false, error: result.error || 'USPS could not issue an access token' };
  }
  const expiresIn = Number(result.json.expires_in) || 3600;
  cachedToken = { value: result.json.access_token, expiresAt: Date.now() + expiresIn * 1000 };
  return { ok: true, token: cachedToken.value };
}

/**
 * Standardize a US address with the USPS Addresses API v3 (OAuth client credentials).
 * Returns { status, address, raw } or a not_configured / error / rate_limited state.
 */
export async function standardizeAddress({ street, secondary, city, state, zipcode } = {}) {
  const cfg = providerConfig().usps;
  if (!cfg.configured) return notConfigured('usps', 'USPS address standardization');
  if (!street || !state || !(city || zipcode)) {
    return { status: 'invalid', provider: 'usps', message: 'A street address and a state, plus a city or ZIP Code, are required.' };
  }
  if (!(await reserveCall('usps', cfg.monthlyLimit))) return rateLimited('usps');

  const token = await accessToken(cfg);
  if (!token.ok) return { status: 'error', provider: 'usps', message: token.error };

  const params = new URLSearchParams();
  params.set('streetAddress', street);
  if (secondary) params.set('secondaryAddress', secondary);
  if (city) params.set('city', city);
  params.set('state', String(state).slice(0, 2).toUpperCase());
  if (zipcode) params.set('ZIPCode', String(zipcode).replace(/\D/g, '').slice(0, 5));

  const result = await requestJson(`${ADDRESS_URL}?${params}`, {
    headers: { Accept: 'application/json', Authorization: `Bearer ${token.token}` },
  });
  if (!result.ok || !result.json?.address) {
    return {
      status: 'error',
      provider: 'usps',
      message: result.json?.error?.message || result.error || 'USPS could not standardize this address.',
    };
  }

  const raw = result.json;
  const addr = raw.address ?? {};
  return {
    status: 'ok',
    provider: 'usps',
    isSample: false,
    expiresAt: expiresAtFor('usps'),
    address: {
      street: addr.streetAddress || street,
      secondary: addr.secondaryAddress || secondary || '',
      city: addr.city || city || '',
      state: addr.state || state || '',
      zipcode: addr.ZIPCode || zipcode || '',
      zipPlus4: addr.ZIPPlus4 || '',
    },
    raw,
  };
}
