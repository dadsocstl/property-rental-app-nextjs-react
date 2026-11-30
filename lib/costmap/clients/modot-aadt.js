import { queryLayer, featureAttributes } from './arcgis.js';
import { cached } from '../cache.js';
import { HALF_MILE_METERS } from '../http.js';

const BASE = 'https://mapping.modot.org/arcgis/rest/services/BusinessInt/TrafficInfoSegAADT/MapServer';
const SOURCE = {
  name: 'MoDOT TrafficInfoSegAADT',
  url: BASE,
};
// Layers 1–4 are directional AADT (North, South, East, West) on the official service.
const LAYERS = [1, 2, 3, 4];

export async function lookupAadt(lat, lng) {
  if (lat == null || lng == null) return { available: false, reason: 'Coordinates are required.', source: SOURCE, features: [] };
  const key = [Number(lat).toFixed(4), Number(lng).toFixed(4)];
  return cached('modot-aadt', key, 7 * 24 * 3600, async () => {
    const pages = await Promise.all(
      LAYERS.map((id) =>
        queryLayer(`${BASE}/${id}`, {
          lng, lat, radiusMeters: HALF_MILE_METERS,
          outFields: 'AADT,AADT_YEAR,TRAVELWAY_NAME,DIRECTION',
        })
      )
    );
    const failed = pages.filter((p) => !p.ok);
    if (failed.length === pages.length) {
      return { available: false, reason: failed[0]?.error || 'MoDOT AADT service did not respond.', source: { ...SOURCE, as_of: new Date().toISOString().slice(0, 10) }, features: [] };
    }
    const features = pages.flatMap((page, index) =>
      (page.features ?? []).map((feature) => {
        const attrs = featureAttributes(feature);
        return {
          travelway: attrs.TRAVELWAY_NAME ?? null,
          direction: attrs.DIRECTION ?? ['N', 'S', 'E', 'W'][index] ?? null,
          aadt: attrs.AADT != null ? Number(attrs.AADT) : null,
          aadt_year: attrs.AADT_YEAR ?? null,
          geometry: feature.geometry ?? null,
        };
      })
    ).filter((row) => row.aadt != null);
    return {
      available: true,
      features,
      count: features.length,
      source: { ...SOURCE, as_of: new Date().toISOString().slice(0, 10) },
      method: 'MoDOT AADT segments intersecting a half-mile envelope. These are state travelways, not neighborhood cut-through counts.',
      partial: failed.length > 0,
    };
  }, { sourceUrl: SOURCE.url, sourceName: SOURCE.name });
}
