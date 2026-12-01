import { queryLayer, featureAttributes, featurePoint } from './arcgis.js';
import { cached } from '../cache.js';
import { HALF_MILE_METERS, distanceMeters } from '../http.js';

const SOURCE = {
  name: 'BTS National Transportation Atlas Database, Railroad Grade Crossings (derived from the FRA inventory)',
  url: 'https://services.arcgis.com/xOi1kZaI0eWDREZv/arcgis/rest/services/NTAD_Railroad_Grade_Crossings/FeatureServer/0',
};

export async function lookupGradeCrossings(lat, lng) {
  if (lat == null || lng == null) return { available: false, reason: 'Coordinates are required.', source: SOURCE, features: [] };
  const key = [Number(lat).toFixed(4), Number(lng).toFixed(4)];
  return cached('fra-crossings', key, 7 * 24 * 3600, async () => {
    const result = await queryLayer(SOURCE.url, { lng, lat, radiusMeters: HALF_MILE_METERS, outFields: '*' });
    if (!result.ok) {
      return { available: false, reason: result.error, source: { ...SOURCE, as_of: new Date().toISOString().slice(0, 10) }, features: [] };
    }
    const features = result.features.map((feature) => {
      const attrs = featureAttributes(feature);
      const point = featurePoint(feature);
      return {
        id: attrs.CrossingID ?? attrs.CROSSING ?? attrs.OBJECTID ?? null,
        street: attrs.Street ?? attrs.STREET ?? attrs.Roadway ?? null,
        railroad: attrs.Railroad ?? attrs.RAILROAD ?? attrs.RailCo ?? null,
        position: attrs.PosXing ?? attrs.POSITION ?? null,
        meters: point ? distanceMeters(lng, lat, point.lng, point.lat) : null,
        coordinates: point,
        attributes_kept: ['id', 'street', 'railroad'],
      };
    });
    return {
      available: true,
      features,
      count: features.length,
      source: { ...SOURCE, as_of: new Date().toISOString().slice(0, 10) },
      method: 'Public NTAD grade-crossing points intersecting a half-mile envelope, then filtered by great-circle distance. The official FRA GCIS API is not called unless FRA_GCIS_TOKEN is added later.',
    };
  }, { sourceUrl: SOURCE.url, sourceName: SOURCE.name });
}
