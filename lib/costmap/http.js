// Small fetch helper with a timeout. Callers treat a failed or non-OK response as "not available".
const DEFAULT_TIMEOUT_MS = 12_000;
const USER_AGENT = 'TimelessCaratProperties/1.0 (cost-and-neighborhood lookup; +https://timelesscarat.example)';

export async function fetchJson(url, { timeoutMs = DEFAULT_TIMEOUT_MS, headers, signal, ...init } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', onAbort, { once: true });
  }
  try {
    const res = await fetch(url, {
      ...init,
      headers: { Accept: 'application/json', 'User-Agent': USER_AGENT, ...headers },
      signal: controller.signal,
    });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { ok: res.ok, status: res.status, json, text, url };
  } catch (error) {
    return { ok: false, status: 0, json: null, text: '', url, error: error instanceof Error ? error.message : String(error) };
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

export function qs(params) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    search.set(key, String(value));
  }
  return search.toString();
}

/** Half a mile, in meters. Used for "within a half mile" neighborhood queries. */
export const HALF_MILE_METERS = 804.672;

export function envelope(lng, lat, meters = HALF_MILE_METERS) {
  // Approximate degrees at mid-latitudes. Fine for a bounding box that is then filtered by distance.
  const dLat = meters / 111_320;
  const dLng = meters / (111_320 * Math.cos((lat * Math.PI) / 180));
  return { xmin: lng - dLng, ymin: lat - dLat, xmax: lng + dLng, ymax: lat + dLat };
}

export function distanceMeters(lng1, lat1, lng2, lat2) {
  const toRad = (d) => (d * Math.PI) / 180;
  const R = 6_371_000;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}
