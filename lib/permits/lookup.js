import { queryLayer, queryPoint, featureAttributes, featurePoint } from './arcgis.js';
import { cached } from './cache.js';
import { geocodeAddress } from './geocode.js';
import { HALF_MILE_METERS, distanceMeters } from './http.js';

export const CITY_PERMITS = {
  id: 'stl-city-permits',
  name: 'City of St. Louis building permits (SLDC FeatureServer layer 1)',
  url: 'https://maps8.stlouis-mo.gov/arcgis/rest/services/SLDC/Building_Permits/FeatureServer/1',
};
export const CITY_ZONING = {
  id: 'stl-city-zoning',
  name: 'City of St. Louis zoning districts (BOUNDARIES MapServer layer 6)',
  url: 'https://maps8.stlouis-mo.gov/arcgis/rest/services/STLOUIS/BOUNDARIES/MapServer/6',
};
export const COUNTY_ZONING = {
  id: 'stl-county-zoning',
  name: 'St. Louis County zoning (OpenData FeatureServer layer 11)',
  url: 'https://maps.stlouisco.com/hosting/rest/services/OpenData/OpenData/FeatureServer/11',
};
export const COUNTY_PERMITS = {
  id: 'stl-county-permits',
  name: 'St. Louis County building permits',
  url: 'https://maps.stlouisco.com/hosting/rest/services/OpenData/OpenData/FeatureServer',
  unavailable: true,
  reason:
    'The official St. Louis County OpenData FeatureServer (verified 30 November 2026) includes zoning, tax parcels, tax codes, school and fire districts, and flood layers, but no building-permit layer. No substitute official permit API was verified.',
};
export const ST_CHARLES_PERMITS = {
  id: 'st-charles-permits',
  name: 'St. Charles County building permitting (cs_layers_i MapServer layer 2)',
  url: 'https://maps.sccmo.org/scc_gis/rest/services/appservices/cs_layers_i/MapServer/2',
};

const ATTR_KEYS = [
  'PERMITNUM', 'PERMIT_NO', 'PermitNumber', 'PERMIT', 'NAME', 'TYPE', 'PermitType', 'STATUS', 'Status',
  'DESC', 'DESCRIPTION', 'Description', 'ISSUE_DATE', 'IssueDate', 'ISSUED', 'ADDRESS', 'Address',
  'ZONE', 'ZONING', 'Zoning', 'ZONING_', 'ZONINGDIST', 'DISTRICT',
];

function valueAt(attrs, keys) {
  const entries = Object.entries(attrs || {});
  for (const wanted of keys) {
    const hit = entries.find(([key]) => key.toLowerCase() === wanted.toLowerCase());
    if (hit && hit[1] != null && hit[1] !== '') return hit[1];
  }
  return null;
}

function compactAttrs(attrs) {
  const out = {};
  for (const key of Object.keys(attrs || {})) {
    if (ATTR_KEYS.includes(key) || /permit|zone|status|type|address|desc|date|name|use|project|struc|ordinance|item|comment/i.test(key)) {
      if (attrs[key] != null && attrs[key] !== '') out[key] = attrs[key];
    }
  }
  const type = valueAt(out, ['ProjectType', 'TYPE', 'PermitType', 'MainStrucType', 'ItemType']);
  const address = valueAt(out, ['OrigAddress', 'ADDRESS', 'Address']);
  if (!address) {
    const num = valueAt(out, ['AddrNum']);
    const dir = valueAt(out, ['StDir']);
    const street = valueAt(out, ['StName']);
    const stType = valueAt(out, ['StType']);
    const composed = [num, dir, street, stType].map((part) => (part == null ? '' : String(part).trim())).filter(Boolean).join(' ');
    if (composed) out.ADDRESS = composed;
  }
  out.title = valueAt(out, ['PERMITNUM', 'PERMIT_NO', 'PermitNumber', 'PERMIT', 'title']) || type || valueAt(out, ['Name', 'NAME']) || 'Permit';
  out.kind = type;
  out.status = valueAt(out, ['STATUS', 'Status']);
  out.address = address || out.ADDRESS || null;
  out.issued = valueAt(out, ['ISSUE_DATE', 'IssueDate', 'ISSUED', 'AppDate']);
  out.district = valueAt(out, ['ZONE', 'ZONING', 'Zoning', 'DISTRICT', 'ZONINGDIST', 'Name', 'NAME']);
  if (out.district && valueAt(out, ['ItemType'])) out.district = `${out.district} (${valueAt(out, ['ItemType'])})`;
  return out;
}

function mapFeatures(features, lng, lat) {
  return (features ?? []).map((feature) => {
    const attrs = featureAttributes(feature);
    const point = featurePoint(feature);
    return {
      ...compactAttrs(attrs),
      meters: point && lng != null ? distanceMeters(lng, lat, point.lng, point.lat) : null,
      coordinates: point,
    };
  });
}

import { jurisdictionsFor } from './jurisdictions.js';

async function layerQuery(source, lat, lng, cacheName) {
  return cached(cacheName, [Number(lat).toFixed(4), Number(lng).toFixed(4)], 24 * 3600, async () => {
    const result = await queryLayer(source.url, { lng, lat, radiusMeters: HALF_MILE_METERS, outFields: '*' });
    if (!result.ok) {
      return { available: false, reason: result.error, source: { ...source, as_of: new Date().toISOString().slice(0, 10) }, features: [] };
    }
    return {
      available: true,
      features: mapFeatures(result.features, lng, lat),
      count: result.features.length,
      source: { ...source, as_of: new Date().toISOString().slice(0, 10) },
      method: `Features intersecting a half-mile envelope around the coordinate, from ${source.name}.`,
    };
  }, { sourceUrl: source.url, sourceName: source.name });
}

async function pointQuery(source, lat, lng, cacheName) {
  return cached(`${cacheName}-point`, [Number(lat).toFixed(5), Number(lng).toFixed(5)], 24 * 3600, async () => {
    const result = await queryPoint(source.url, { lng, lat, outFields: '*' });
    if (!result.ok) {
      return { available: false, reason: result.error, source: { ...source, as_of: new Date().toISOString().slice(0, 10) }, features: [] };
    }
    return {
      available: true,
      features: mapFeatures(result.features, lng, lat),
      count: result.features.length,
      source: { ...source, as_of: new Date().toISOString().slice(0, 10) },
      method: `Features containing the coordinate, from ${source.name}.`,
    };
  }, { sourceUrl: source.url, sourceName: source.name });
}

export async function lookupPermitsAndZoning({ lat, lng, countyFips, city, state }) {
  const { fips, inStlCity, inStlCounty, inStCharles } = jurisdictionsFor({ countyFips, city, state });
  const permits = [];
  const zoning = [];
  const unavailable = [];

  if (inStlCity) {
    permits.push(await layerQuery(CITY_PERMITS, lat, lng, 'stl-city-permits'));
    zoning.push(await layerQuery(CITY_ZONING, lat, lng, 'stl-city-zoning'));
  }
  if (inStlCounty) {
    zoning.push(await layerQuery(COUNTY_ZONING, lat, lng, 'stl-county-zoning'));
    unavailable.push({ ...COUNTY_PERMITS, available: false, source: { ...COUNTY_PERMITS, as_of: '2026-11-30' } });
  }
  if (inStCharles) {
    permits.push(await layerQuery(ST_CHARLES_PERMITS, lat, lng, 'st-charles-permits'));
  }
  if (!inStlCity && !inStlCounty && !inStCharles) {
    unavailable.push({
      id: 'permits-outside-core-market',
      available: false,
      reason: fips
        ? 'Official permit and zoning GIS feeds in this app are wired for St. Louis City, St. Louis County (zoning only) and St. Charles County. This coordinate is outside those jurisdictions, or its county FIPS was not recognized.'
        : 'The jurisdiction could not be determined for this address, so permit and zoning records are not available.',
    });
  }

  // Dedupe the county-permits unavailable row if we pushed it twice.
  const seen = new Set();
  const failures = [];
  for (const item of [...permits.filter((p) => !p.available), ...unavailable]) {
    const id = item.id || item.source?.id;
    if (id && seen.has(id)) continue;
    if (id) seen.add(id);
    failures.push(item);
  }

  const zoningAtPoint = [];
  if (inStlCity) zoningAtPoint.push(await pointQuery(CITY_ZONING, lat, lng, 'stl-city-zoning'));
  if (inStlCounty) zoningAtPoint.push(await pointQuery(COUNTY_ZONING, lat, lng, 'stl-county-zoning'));

  const zoningFeatures = zoning.flatMap((z) => z.features ?? []);
  const atPointFeatures = zoningAtPoint.flatMap((z) => (z.available ? z.features : []));
  const atPoint = atPointFeatures[0] ?? null;

  return {
    permits: {
      available: permits.some((p) => p.available),
      sources: permits.map((p) => p.source).filter(Boolean),
      features: permits.flatMap((p) => (p.available ? p.features : [])).sort((a, b) => (a.meters ?? 0) - (b.meters ?? 0)),
      failures,
    },
    zoning: {
      available: zoning.some((z) => z.available),
      sources: zoning.map((z) => z.source).filter(Boolean),
      features: zoningFeatures,
      district: atPoint?.district ?? null,
      at_point_sources: zoningAtPoint.map((z) => z.source).filter(Boolean),
      at_point: atPoint,
      failures: zoning.filter((z) => !z.available),
    },
  };
}

export async function lookupPermitActivity({ street, city, state, zipcode, lat, lng, countyFips } = {}) {
  let location = {
    available: lat != null && lng != null,
    lat: lat != null ? Number(lat) : null,
    lng: lng != null ? Number(lng) : null,
    county_fips: countyFips ?? null,
    city,
    state,
  };

  if (location.lat == null || location.lng == null) {
    location = {
      ...(await cached(
        'census-geocode',
        [street, city, state, zipcode],
        7 * 24 * 3600,
        () => geocodeAddress({ street, city, state, zipcode }),
        { sourceUrl: 'https://geocoding.geo.census.gov/geocoder', sourceName: 'U.S. Census Bureau Geocoder' }
      )),
      city,
      state,
    };
  }

  if (!location.available || location.lat == null || location.lng == null) {
    return {
      available: false,
      reason: location.reason || 'This address could not be located, so permit and zoning records cannot be shown.',
      location,
      permits: { available: false, features: [], sources: [], failures: [] },
      zoning: { available: false, features: [], sources: [], failures: [], district: null },
      fetched_at: new Date().toISOString(),
    };
  }

  const landUse = await lookupPermitsAndZoning({
    lat: location.lat,
    lng: location.lng,
    countyFips: location.county_fips ?? countyFips,
    city: location.city ?? city,
    state: location.state ?? state,
  });

  return {
    available: landUse.permits.available || landUse.zoning.available || landUse.permits.failures.length > 0,
    location,
    ...landUse,
    radius_miles: 0.5,
    fetched_at: new Date().toISOString(),
  };
}
