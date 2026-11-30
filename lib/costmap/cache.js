import 'server-only';
import { withService, sql } from '@/lib/server/pg';

function keyOf(source, parts) {
  return `${source}:${parts.filter((p) => p != null && p !== '').join(':')}`;
}

export function cacheKey(source, parts) {
  return keyOf(source, Array.isArray(parts) ? parts : [parts]);
}

export async function readCache(source, parts) {
  const cacheKeyValue = cacheKey(source, parts);
  try {
    const row = await withService(() =>
      sql.one(
        'SELECT cache_key, source, payload, source_url, source_name, fetched_at, expires_at, is_sample FROM private.costmap_cache WHERE cache_key = ? AND expires_at > now()',
        [cacheKeyValue]
      )
    );
    return row ?? null;
  } catch {
    return null;
  }
}

export async function writeCache({ source, parts, payload, sourceUrl, sourceName, ttlSeconds, isSample = false }) {
  const cacheKeyValue = cacheKey(source, parts);
  const ttl = Math.max(60, Number(ttlSeconds) || 86_400);
  try {
    await withService(() =>
      sql.run(
        `INSERT INTO private.costmap_cache (cache_key, source, payload, source_url, source_name, fetched_at, expires_at, is_sample)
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
  if (hit) return { ...hit.payload, _cache: { hit: true, fetched_at: hit.fetched_at, expires_at: hit.expires_at, is_sample: hit.is_sample } };
  const payload = await load();
  if (payload && payload.cacheable !== false && payload.available !== false && payload.status !== 'unavailable') {
    await writeCache({ source, parts, payload, sourceUrl, sourceName, ttlSeconds, isSample: Boolean(payload.is_sample) });
  }
  return { ...(payload ?? {}), _cache: { hit: false, fetched_at: new Date().toISOString(), is_sample: Boolean(payload?.is_sample) } };
}
