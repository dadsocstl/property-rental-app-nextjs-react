import { fetchJson, qs } from '../http.js';
import { cached } from '../cache.js';

const LAYER = 'https://services.arcgis.com/XG15cJAlne2vxtgt/arcgis/rest/services/National_Risk_Index_Census_Tracts/FeatureServer/0';
const SOURCE = {
  name: 'FEMA National Risk Index, census tract layer (December 2025 v1.20 or the version returned by the service)',
  url: 'https://www.fema.gov/about/openfema/data-sets/national-risk-index-data',
  service: LAYER,
};

// Field names follow the NRI data dictionary: risk ratings and expected annual loss where present.
const FIELDS = [
  'TRACTFIPS', 'NRI_VER', 'RISK_RATNG',
  'HAIL_RISKR', 'HAIL_EALR',
  'SWND_RISKR', 'SWND_EALR', 'SWND_AFREQ',
  'WFIR_RISKR', 'WFIR_EALR',
  'TRND_RISKR', 'TRND_EALR',
  'HRCN_RISKR', 'ISTM_RISKR',
].join(',');

function pick(attrs, ratingKey, ealKey, label) {
  const rating = attrs[ratingKey];
  const eal = attrs[ealKey];
  if (rating == null && eal == null) return { label, available: false, reason: 'This tract record did not include that hazard field.' };
  return { label, available: true, rating: rating ?? null, expected_annual_loss_rating: eal ?? null };
}

export async function lookupNationalRiskIndex(tractGeoid) {
  if (!tractGeoid) {
    return { available: false, reason: 'A census tract GEOID is required for a National Risk Index lookup.', source: SOURCE };
  }
  const tract = String(tractGeoid).replace(/\D/g, '');
  return cached('fema-nri', [tract], 30 * 24 * 3600, async () => {
    const url = `${LAYER}/query?${qs({
      where: `TRACTFIPS='${tract}'`,
      outFields: FIELDS,
      returnGeometry: false,
      f: 'json',
    })}`;
    const res = await fetchJson(url, { timeoutMs: 18_000 });
    if (!res.ok || res.json?.error) {
      return {
        available: false,
        reason: res.json?.error?.message || res.error || `National Risk Index service returned HTTP ${res.status}.`,
        source: { ...SOURCE, as_of: new Date().toISOString().slice(0, 10) },
      };
    }
    const attrs = res.json?.features?.[0]?.attributes;
    if (!attrs) {
      return {
        available: false,
        reason: `No National Risk Index census-tract record was returned for GEOID ${tract}.`,
        source: { ...SOURCE, as_of: new Date().toISOString().slice(0, 10) },
      };
    }
    return {
      available: true,
      tract: attrs.TRACTFIPS ?? tract,
      nri_version: attrs.NRI_VER ?? null,
      overall_risk_rating: attrs.RISK_RATNG ?? null,
      ratings: {
        hail: pick(attrs, 'HAIL_RISKR', 'HAIL_EALR', 'Hail'),
        wind: pick(attrs, 'SWND_RISKR', 'SWND_EALR', 'Strong wind'),
        wildfire: pick(attrs, 'WFIR_RISKR', 'WFIR_EALR', 'Wildfire'),
        tornado: pick(attrs, 'TRND_RISKR', 'TRND_EALR', 'Tornado'),
      },
      source: { ...SOURCE, as_of: new Date().toISOString().slice(0, 10), version: attrs.NRI_VER ?? null },
      method: 'Census-tract query of the FEMA National Risk Index feature service. These are community-level model ratings, not a prediction or insurance price for a single house.',
    };
  }, { sourceUrl: SOURCE.url, sourceName: SOURCE.name });
}
