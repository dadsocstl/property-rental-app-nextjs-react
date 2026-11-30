import 'server-only';

import { DEMO_DATA } from '@/lib/dev';
import { elevated, query, queryOne, transaction } from '@/lib/db';

const SHARED = DEMO_DATA ? 'property_data_shared_cache' : 'private.property_data_shared_cache';

function parsePayload(value) {
  if (value == null) return null;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function isFresh(row) {
  if (!row) return false;
  if (!row.expires_at) return true;
  return Date.parse(row.expires_at) > Date.now();
}

/** Org-scoped cache row (RLS applies). */
export async function readOrgCache(provider, cacheKey) {
  const row = await queryOne(
    `SELECT id, org_id, property_id, unit_id, provider, cache_key, payload, is_sample, fetched_at, expires_at
     FROM property_data_cache WHERE provider = ? AND cache_key = ?
     ORDER BY fetched_at DESC LIMIT 1`,
    [provider, cacheKey]
  );
  if (!row) return null;
  return { ...row, payload: parsePayload(row.payload), fresh: isFresh(row) };
}

export async function readOrgCacheForProperty(propertyId, provider) {
  const row = await queryOne(
    `SELECT id, org_id, property_id, unit_id, provider, cache_key, payload, is_sample, fetched_at, expires_at
     FROM property_data_cache WHERE property_id = ? AND provider = ?
     ORDER BY fetched_at DESC LIMIT 1`,
    [propertyId, provider]
  );
  if (!row) return null;
  return { ...row, payload: parsePayload(row.payload), fresh: isFresh(row) };
}

export async function readSharedCache(provider, cacheKey) {
  try {
    const row = await elevated(() =>
      queryOne(
        `SELECT provider, cache_key, payload, fetched_at, expires_at FROM ${SHARED} WHERE provider = ? AND cache_key = ?`,
        [provider, cacheKey]
      )
    );
    if (!row) return null;
    return { ...row, payload: parsePayload(row.payload), fresh: isFresh(row), is_sample: false };
  } catch (error) {
    console.warn('[property-data] shared cache read failed', error?.message ?? error);
    return null;
  }
}

/**
 * Persist a live (non-sample) API payload in the shared cache and, when an org context exists,
 * in the org-scoped table. Sample payloads are never written to the shared cache.
 */
export async function writeCache({
  provider,
  cacheKey,
  payload,
  expiresAt,
  propertyId = null,
  unitId = null,
  isSample = false,
  orgId = null,
} = {}) {
  const body = JSON.stringify(payload ?? {});
  const fetchedAt = new Date().toISOString();

  if (!isSample) {
    try {
      await elevated(() =>
        transaction(async ({ run }) => {
          await run(
            `INSERT INTO ${SHARED} (provider, cache_key, payload, fetched_at, expires_at)
             VALUES (?, ?, ?, ?, ?)
             ON CONFLICT (provider, cache_key) DO UPDATE SET
               payload = excluded.payload, fetched_at = excluded.fetched_at, expires_at = excluded.expires_at`,
            [provider, cacheKey, body, fetchedAt, expiresAt]
          );
        })
      );
    } catch (error) {
      console.warn('[property-data] shared cache write failed', error?.message ?? error);
    }
  }

  try {
    await transaction(async ({ run }) => {
      await run(
        `INSERT INTO property_data_cache
           (org_id, property_id, unit_id, provider, cache_key, payload, is_sample, fetched_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (org_id, provider, cache_key) DO UPDATE SET
           property_id = COALESCE(excluded.property_id, property_data_cache.property_id),
           unit_id = COALESCE(excluded.unit_id, property_data_cache.unit_id),
           payload = excluded.payload,
           is_sample = excluded.is_sample,
           fetched_at = excluded.fetched_at,
           expires_at = excluded.expires_at`,
        [orgId, propertyId, unitId, provider, cacheKey, body, isSample ? 1 : 0, fetchedAt, expiresAt]
      );
    });
  } catch (error) {
    // Anon / missing org: the shared cache still holds the live payload for the next org that needs it.
    if (!/No organization|null value|NOT NULL|42501/i.test(String(error?.message ?? ''))) {
      console.warn('[property-data] org cache write failed', error?.message ?? error);
    }
  }
}

/** Attach existing cache rows (by key) to a property after it is created. */
export async function attachCacheToProperty(propertyId, cacheKeys = []) {
  if (!propertyId || !cacheKeys.length) return;
  await transaction(async ({ run }) => {
    for (const { provider, cacheKey } of cacheKeys) {
      if (!provider || !cacheKey) continue;
      await run(
        `UPDATE property_data_cache SET property_id = ? WHERE provider = ? AND cache_key = ? AND property_id IS NULL`,
        [propertyId, provider, cacheKey]
      );
    }
  });
}

export async function listNeighborhoodCache(propertyId) {
  const rows = await query(
    `SELECT provider, cache_key, payload, is_sample, fetched_at, expires_at
     FROM property_data_cache
     WHERE property_id = ? AND provider IN ('walkscore', 'hud_fmr', 'hud_il')
     ORDER BY fetched_at DESC`,
    [propertyId]
  );
  const latest = new Map();
  for (const row of rows) {
    if (latest.has(row.provider)) continue;
    latest.set(row.provider, { ...row, payload: parsePayload(row.payload), fresh: isFresh(row) });
  }
  return {
    walkscore: latest.get('walkscore') ?? null,
    hudFmr: latest.get('hud_fmr') ?? null,
    hudIl: latest.get('hud_il') ?? null,
  };
}
