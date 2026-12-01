import { queryLayer, featureAttributes, featurePoint } from './arcgis.js';
import { cached } from '../cache.js';
import { HALF_MILE_METERS, distanceMeters } from '../http.js';

const SOURCE = {
  name: 'FAA Aeronautical Information Services, US Airports feature service',
  url: 'https://services6.arcgis.com/ssFJjBXIUyZDrSYZ/arcgis/rest/services/US_Airport/FeatureServer/0',
};

// Search a bit beyond half a mile so a nearby airport is not missed, then report distance.
const SEARCH_METERS = 8_000;

export async function lookupAirports(lat, lng) {
  if (lat == null || lng == null) return { available: false, reason: 'Coordinates are required.', source: SOURCE, features: [] };
  const key = [Number(lat).toFixed(4), Number(lng).toFixed(4)];
  return cached('faa-airports', key, 7 * 24 * 3600, async () => {
    const result = await queryLayer(SOURCE.url, {
      lng, lat, radiusMeters: SEARCH_METERS,
      outFields: 'IDENT,NAME,ICAO_ID,OPERSTATUS,SERVICECITY,STATE,ELEVATION',
    });
    if (!result.ok) {
      return { available: false, reason: result.error, source: { ...SOURCE, as_of: new Date().toISOString().slice(0, 10) }, features: [] };
    }
    const features = result.features.map((feature) => {
      const attrs = featureAttributes(feature);
      const point = featurePoint(feature);
      const meters = point ? distanceMeters(lng, lat, point.lng, point.lat) : null;
      return {
        id: attrs.IDENT ?? attrs.ICAO_ID ?? attrs.NAME,
        name: attrs.NAME ?? null,
        ident: attrs.IDENT ?? null,
        icao: attrs.ICAO_ID ?? null,
        status: attrs.OPERSTATUS ?? null,
        meters,
        within_half_mile: meters != null && meters <= HALF_MILE_METERS,
        coordinates: point,
      };
    }).sort((a, b) => (a.meters ?? 1e12) - (b.meters ?? 1e12));
    return {
      available: true,
      features,
      nearest: features[0] ?? null,
      within_half_mile: features.filter((f) => f.within_half_mile),
      source: { ...SOURCE, as_of: new Date().toISOString().slice(0, 10) },
      method: 'FAA US Airports points. This is airport location, not a published instrument-approach flight-path polygon. Aviation noise, when shown, comes from the BTS National Transportation Noise Map.',
    };
  }, { sourceUrl: SOURCE.url, sourceName: SOURCE.name });
}
