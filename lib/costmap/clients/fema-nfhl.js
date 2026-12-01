import { fetchJson, qs } from '../http.js';
import { cached } from '../cache.js';

const LAYER = 'https://hazards.fema.gov/arcgis/rest/services/public/NFHL/MapServer/28';
const SOURCE = {
  name: 'FEMA National Flood Hazard Layer (effective), Flood Hazard Zones (layer 28)',
  url: 'https://hazards.fema.gov/arcgis/rest/services/public/NFHL/MapServer',
  docs: 'https://hazards.fema.gov/femaportal/resources/flood_map_svc.htm',
};

export async function lookupFloodZone(lat, lng) {
  if (lat == null || lng == null) {
    return { available: false, reason: 'Coordinates are required for a FEMA flood-zone lookup.', source: SOURCE };
  }
  const key = [Number(lat).toFixed(5), Number(lng).toFixed(5)];
  return cached('fema-nfhl', key, 7 * 24 * 3600, async () => {
    const url = `${LAYER}/query?${qs({
      geometry: `${lng},${lat}`,
      geometryType: 'esriGeometryPoint',
      inSR: 4326,
      spatialRel: 'esriSpatialRelIntersects',
      outFields: 'FLD_ZONE,ZONE_SUBTY,SFHA_TF,STATIC_BFE,V_DATUM,SOURCE_CIT',
      returnGeometry: false,
      f: 'json',
    })}`;
    const res = await fetchJson(url, { timeoutMs: 18_000 });
    if (!res.ok || res.json?.error) {
      return {
        available: false,
        reason: res.json?.error?.message || res.error || `FEMA NFHL returned HTTP ${res.status}.`,
        source: { ...SOURCE, as_of: new Date().toISOString().slice(0, 10) },
        cacheable: res.status >= 500 || res.status === 0,
      };
    }
    const attrs = (res.json?.features ?? []).map((f) => f.attributes || {});
    if (!attrs.length) {
      return {
        available: false,
        reason: 'The National Flood Hazard Layer did not return a flood zone for this point. That can mean the area has no digital effective FIRM, not that there is no flood risk.',
        source: { ...SOURCE, as_of: new Date().toISOString().slice(0, 10) },
      };
    }
    const primary = attrs[0];
    const zone = primary.FLD_ZONE ?? null;
    const sfha = String(primary.SFHA_TF ?? '').toUpperCase() === 'T' || /^(A|AE|AH|AO|AR|A99|V|VE)/.test(String(zone ?? ''));
    return {
      available: true,
      zone,
      zone_subtype: primary.ZONE_SUBTY ?? null,
      in_special_flood_hazard_area: sfha,
      static_bfe: primary.STATIC_BFE ?? null,
      all_zones: attrs,
      source: { ...SOURCE, as_of: new Date().toISOString().slice(0, 10) },
      method: 'Point-in-polygon query of the effective NFHL Flood Hazard Zones layer. Not a flood-insurance quote and not preliminary data.',
    };
  }, { sourceUrl: SOURCE.url, sourceName: SOURCE.name });
}
