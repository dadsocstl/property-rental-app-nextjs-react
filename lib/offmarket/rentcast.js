import 'server-only';

// Optional RentCast long-term rent estimate, cached in private.rent_estimate_cache.
// This module is self-contained (it does not import the in-flight property-data worktree).
// When RENTCAST_API_KEY is unset, callers should fall back to a user-entered rent.

import { elevated } from '@/lib/db';
import { query, queryOne } from '@/lib/db';
import { providerConfig, rateLimited } from '@/lib/property-data/config.js';
import { reserveCall } from '@/lib/property-data/usage.js';

const BASE = 'https://api.rentcast.io/v1';
const TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const PROVIDER = 'rentcast';

export function isRentCastConfigured() {
  return Boolean((process.env.RENTCAST_API_KEY ?? '').trim());
}

export function formatAddress({ street, city, state, zipcode } = {}) {
  return [street, city, state, zipcode].map((part) => String(part ?? '').trim()).filter(Boolean).join(', ');
}

function addressKey(address) {
  return formatAddress(address).toLowerCase().replace(/\s+/g, ' ').slice(0, 300);
}

function dollarsToCents(value) {
  if (value == null || value === '') return null;
  const num = Number(value);
  if (!Number.isFinite(num)) return null;
  return Math.round(num * 100);
}

export async function getCachedRentEstimate(address) {
  const key = addressKey(address);
  if (!key) return null;
  try {
    return await elevated(() =>
      queryOne(
        `SELECT address_key, provider, monthly_rent_cents, rent_low_cents, rent_high_cents, payload, fetched_at, expires_at, is_sample
         FROM private.rent_estimate_cache WHERE address_key = ? AND expires_at > now()`,
        [key]
      )
    );
  } catch {
    return null;
  }
}

async function storeCache(key, estimate, raw) {
  const expires = new Date(Date.now() + TTL_MS).toISOString();
  await elevated(() =>
    query(
      `INSERT INTO private.rent_estimate_cache
        (address_key, provider, monthly_rent_cents, rent_low_cents, rent_high_cents, payload, fetched_at, expires_at, is_sample)
       VALUES (?, ?, ?, ?, ?, ?::jsonb, now(), ?, false)
       ON CONFLICT (address_key) DO UPDATE SET
         provider = excluded.provider,
         monthly_rent_cents = excluded.monthly_rent_cents,
         rent_low_cents = excluded.rent_low_cents,
         rent_high_cents = excluded.rent_high_cents,
         payload = excluded.payload,
         fetched_at = now(),
         expires_at = excluded.expires_at`,
      [key, PROVIDER, estimate.rentCents, estimate.rentLowCents, estimate.rentHighCents, JSON.stringify(raw ?? {}), expires]
    )
  );
}

/** Fetch a long-term rent estimate, using the cache when it is still valid. Never invents a number. */
export async function fetchRentEstimate(address, { beds, baths, squareFeet, propertyType, force = false } = {}) {
  const cfg = providerConfig().rentcast;
  const formatted = formatAddress(address);
  if (!formatted) {
    return { status: 'invalid', provider: PROVIDER, message: 'An address is required.', estimate: null };
  }
  if (!force) {
    const cached = await getCachedRentEstimate(address);
    if (cached) {
      return {
        status: 'ok',
        provider: cached.provider,
        cached: true,
        isSample: Boolean(cached.is_sample),
        fetchedAt: cached.fetched_at,
        expiresAt: cached.expires_at,
        estimate: {
          rentCents: cached.monthly_rent_cents,
          rentLowCents: cached.rent_low_cents,
          rentHighCents: cached.rent_high_cents,
        },
        source: 'Cached RentCast long-term rent estimate. This is an estimate, not an appraisal or a guarantee of rent.',
      };
    }
  }
  if (!cfg.configured) {
    return {
      status: 'not_configured',
      provider: PROVIDER,
      message: 'RentCast is not configured (RENTCAST_API_KEY is not set). Enter a monthly rent yourself.',
      estimate: null,
    };
  }

  const url = new URL(`${BASE}/avm/rent/long-term`);
  url.searchParams.set('address', formatted);
  if (beds != null) url.searchParams.set('bedrooms', String(beds));
  if (baths != null) url.searchParams.set('bathrooms', String(baths));
  if (squareFeet != null) url.searchParams.set('squareFootage', String(squareFeet));
  if (propertyType) url.searchParams.set('propertyType', String(propertyType));

  if (!(await reserveCall(PROVIDER, cfg.monthlyLimit))) return rateLimited(PROVIDER);

  const res = await fetch(url, {
    headers: { Accept: 'application/json', 'X-Api-Key': cfg.apiKey },
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    return {
      status: 'error',
      provider: PROVIDER,
      message: json?.message || `RentCast request failed (${res.status}).`,
      estimate: null,
    };
  }
  const rentCents = dollarsToCents(json?.rent);
  if (rentCents == null) {
    return { status: 'not_found', provider: PROVIDER, message: 'RentCast returned no rent estimate for this address.', estimate: null, raw: json };
  }
  const estimate = {
    rentCents,
    rentLowCents: dollarsToCents(json?.rentRangeLow),
    rentHighCents: dollarsToCents(json?.rentRangeHigh),
  };
  try {
    await storeCache(addressKey(address), estimate, json);
  } catch {
    // Cache is optional; the fresh estimate is still returned.
  }
  return {
    status: 'ok',
    provider: PROVIDER,
    cached: false,
    isSample: false,
    fetchedAt: new Date().toISOString(),
    estimate,
    source: 'RentCast long-term rent estimate (https://developers.rentcast.io). This is an estimate, not an appraisal or a guarantee of rent.',
  };
}
