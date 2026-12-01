import { queryLayer, featureAttributes, featurePoint } from './arcgis.js';
import { cached } from '../cache.js';
import { HALF_MILE_METERS, distanceMeters } from '../http.js';

const SOURCE = {
  name: 'EPA ECHO Facilities (all facilities, layer 0)',
  url: 'https://echogeo.epa.gov/arcgis/rest/services/ECHO/Facilities/MapServer/0',
  docs: 'https://echo.epa.gov/tools/web-services',
};

export async function lookupEchoFacilities(lat, lng) {
  if (lat == null || lng == null) return { available: false, reason: 'Coordinates are required.', source: SOURCE, features: [] };
  const key = [Number(lat).toFixed(4), Number(lng).toFixed(4)];
  return cached('epa-echo', key, 7 * 24 * 3600, async () => {
    const result = await queryLayer(SOURCE.url, { lng, lat, radiusMeters: HALF_MILE_METERS, outFields: '*' });
    if (!result.ok) {
      return { available: false, reason: result.error, source: { ...SOURCE, as_of: new Date().toISOString().slice(0, 10) }, features: [] };
    }
    const features = result.features.map((feature) => {
      const attrs = featureAttributes(feature);
      const point = featurePoint(feature);
      return {
        name: attrs.FAC_NAME ?? attrs.CWPName ?? attrs.Name ?? null,
        registry_id: attrs.REGISTRY_ID ?? attrs.RegistryID ?? null,
        street: attrs.FAC_STREET ?? attrs.Street ?? null,
        city: attrs.FAC_CITY ?? attrs.City ?? null,
        programs: attrs.FAC_ACTIVE_FLAG ?? attrs.AIR_FLAG ?? null,
        meters: point ? distanceMeters(lng, lat, point.lng, point.lat) : null,
        coordinates: point,
      };
    });
    return {
      available: true,
      features,
      count: features.length,
      source: { ...SOURCE, as_of: new Date().toISOString().slice(0, 10) },
      method: 'EPA ECHO facilities within a half mile. This is a list of regulated facilities (an odor/emissions proxy), not a measured odor or a guarantee that a facility can be smelled from the property.',
    };
  }, { sourceUrl: SOURCE.url, sourceName: SOURCE.name });
}
