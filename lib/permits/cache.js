import 'server-only';

import { withService, sql } from '@/lib/server/pg';

const memory = new Map();

function keyOf(source, parts) {
  return `${source}:${parts.filter((p) => p != null && p !== '').join(':')}`;
}

export function cacheKey(source, parts) {
  return keyOf(source, Array.isArray(parts) ? parts : [parts]);
}

function memoryGet(cacheKeyValue) {
  const row = memory.get(cacheKeyValue);
  if (!row) return null;
  if (row.expiresAt <= Date.now()) {
    memory.delete(cacheKeyValue);
    return null;
  }
  return row;
}

export async function readCache(source, parts) {
  const cacheKeyValue = cacheKey(source, parts);
  const mem = memoryGet(cacheKeyValue);
  if (mem) return { ...mem, store: 'memory' };
  try {
    const row = await withService(() =>
      sql.one(
        'SELECT cache_key, source, payload, source_url, source_name, fetched_at, expires_at, is_sample FROM private.permit_activity_cache WHERE cache_key = ? AND expires_at > now()',
        [cacheKeyValue]
      )
    );
    if (!row) return null;
    memory.set(cacheKeyValue, {
      payload: row.payload,
      fetched_at: row.fetched_at,
      expires_at: row.expires_at,
      is_sample: row.is_sample,
      expiresAt: Date.parse(row.expires_at),
    });
    return { ...row, store: 'db' };
  } catch {
    return null;
  }
}

export async function writeCache({ source, parts, payload, sourceUrl, sourceName, ttlSeconds, isSample = false }) {
  const cacheKeyValue = cacheKey(source, parts);
  const ttl = Math.max(60, Number(ttlSeconds) || 86_400);
  const expiresAt = Date.now() + ttl * 1000;
  const fetchedAt = new Date().toISOString();
  memory.set(cacheKeyValue, {
    payload,
    fetched_at: fetchedAt,
    expires_at: new Date(expiresAt).toISOString(),
    is_sample: isSample,
    expiresAt,
  });
  try {
    await withService(() =>
      sql.run(
        `INSERT INTO private.permit_activity_cache (cache_key, source, payload, source_url, source_name, fetched_at, expires_at, is_sample)
         VALUES (?, ?, ?::jsonb, ?, ?, now(), now() + (? || ' seconds')::interval, ?)
         ON CONFLICT (cache_key) DO UPDATE SET
           payload = excluded.payload,
           source_url = excluded.source_url,
           source_name = excluded.source_name,
           fetched_at = now(),
           expires_at = excluded.expires_at,
           is_sample = excluded.is_sample`,
        [cacheKeyValue, source, JSON.stringify(payload ?? {}), sourceUrl ?? null, sourceName ?? null, String(ttl), isSample]
      )
    );
  } catch {
    // Cache writes must never break a page; the next request will just miss.
  }
  return cacheKeyValue;
}

export async function cached(source, parts, ttlSeconds, load, { sourceUrl, sourceName } = {}) {
  const hit = await readCache(source, parts);
  if (hit) {
    return { ...hit.payload, _cache: { hit: true, fetched_at: hit.fetched_at, expires_at: hit.expires_at, is_sample: hit.is_sample } };
  }
  const payload = await load();
  if (payload && payload.cacheable !== false) {
    await writeCache({ source, parts, payload, sourceUrl, sourceName, ttlSeconds, isSample: Boolean(payload.is_sample) });
  }
  return { ...(payload ?? {}), _cache: { hit: false, fetched_at: new Date().toISOString(), is_sample: Boolean(payload?.is_sample) } };
}
