import { fetchJson, qs, envelope, distanceMeters, HALF_MILE_METERS } from './http.js';

export function featureAttributes(feature) {
  return feature?.attributes ?? feature?.properties ?? {};
}

export function featurePoint(feature) {
  const geom = feature?.geometry;
  if (!geom) return null;
  if (geom.x != null && geom.y != null) return { lng: Number(geom.x), lat: Number(geom.y) };
  if (geom.rings) return { lng: geom.rings[0][0][0], lat: geom.rings[0][0][1] };
  if (geom.paths) return { lng: geom.paths[0][0][0], lat: geom.paths[0][0][1] };
  if (Array.isArray(geom.coordinates)) {
    if (geom.type === 'Point' || typeof geom.coordinates[0] === 'number') {
      return { lng: Number(geom.coordinates[0]), lat: Number(geom.coordinates[1]) };
    }
    const first = geom.coordinates.flat(8);
    if (typeof first[0] === 'number') return { lng: first[0], lat: first[1] };
  }
  return null;
}

export async function queryLayer(baseUrl, { lng, lat, radiusMeters = HALF_MILE_METERS, outFields = '*', where = '1=1', extra = {} } = {}) {
  const box = lng != null && lat != null ? envelope(lng, lat, radiusMeters) : null;
  const params = {
    f: 'json',
    where,
    outFields,
    returnGeometry: true,
    outSR: 4326,
    inSR: 4326,
    ...extra,
  };
  if (box) {
    params.geometry = `${box.xmin},${box.ymin},${box.xmax},${box.ymax}`;
    params.geometryType = 'esriGeometryEnvelope';
    params.spatialRel = 'esriSpatialRelIntersects';
  }
  const url = `${baseUrl.replace(/\/$/, '')}/query?${qs(params)}`;
  const res = await fetchJson(url, { timeoutMs: 18_000 });
  if (!res.ok) {
    return { ok: false, status: res.status, error: res.error || `HTTP ${res.status}`, features: [], url };
  }
  if (res.json?.error) {
    return { ok: false, status: res.status, error: res.json.error.message || JSON.stringify(res.json.error), features: [], url };
  }
  const features = res.json?.features ?? [];
  const filtered =
    lng != null && lat != null
      ? features.filter((feature) => {
          const point = featurePoint(feature);
          if (!point) return true;
          return distanceMeters(lng, lat, point.lng, point.lat) <= radiusMeters + 1;
        })
      : features;
  return { ok: true, status: res.status, features: filtered, rawCount: features.length, url, fetched_at: new Date().toISOString() };
}

/** Features that contain an exact coordinate. Used for the zoning district at the property. */
export async function queryPoint(baseUrl, { lng, lat, outFields = '*', extra = {} } = {}) {
  if (lng == null || lat == null) return { ok: false, error: 'Coordinates are required.', features: [], url: baseUrl };
  const params = {
    f: 'json',
    where: '1=1',
    outFields,
    returnGeometry: true,
    outSR: 4326,
    inSR: 4326,
    geometry: `${lng},${lat}`,
    geometryType: 'esriGeometryPoint',
    spatialRel: 'esriSpatialRelIntersects',
    ...extra,
  };
  const url = `${baseUrl.replace(/\/$/, '')}/query?${qs(params)}`;
  const res = await fetchJson(url, { timeoutMs: 18_000 });
  if (!res.ok) {
    return { ok: false, status: res.status, error: res.error || `HTTP ${res.status}`, features: [], url };
  }
  if (res.json?.error) {
    return { ok: false, status: res.status, error: res.json.error.message || JSON.stringify(res.json.error), features: [], url };
  }
  return { ok: true, status: res.status, features: res.json?.features ?? [], url, fetched_at: new Date().toISOString() };
}
