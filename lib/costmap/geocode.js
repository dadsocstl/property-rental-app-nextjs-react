import { fetchJson, qs } from './http.js';

const GEOCODER = 'https://geocoding.geo.census.gov/geocoder';

const unavailable = (reason, extra = {}) => ({
  available: false,
  reason,
  source: {
    name: 'U.S. Census Bureau Geocoder',
    url: 'https://geocoding.geo.census.gov/geocoder/Geocoding_Services_API.html/',
  },
  ...extra,
});

export async function geocodeAddress({ street, city, state, zipcode }) {
  if (!street || !state) return unavailable('A street and state are required for the Census Geocoder.');
  const url = `${GEOCODER}/geographies/address?${qs({
    street,
    city: city ?? '',
    state,
    zip: zipcode ?? '',
    benchmark: 'Public_AR_Current',
    vintage: 'Current_Current',
    format: 'json',
  })}`;
  const res = await fetchJson(url, { timeoutMs: 15_000 });
  if (!res.ok || !res.json) return unavailable(res.error || `Census Geocoder returned HTTP ${res.status}.`, { http_status: res.status });
  const match = res.json?.result?.addressMatches?.[0];
  if (!match?.coordinates) return unavailable('The Census Geocoder did not match this address.');
  const tracts = match.geographies?.['Census Tracts'] || match.geographies?.['Census Tract'] || [];
  const tract = Array.isArray(tracts) ? tracts[0] : tracts;
  const counties = match.geographies?.Counties || [];
  const county = Array.isArray(counties) ? counties[0] : counties;
  return {
    available: true,
    reason: null,
    lat: Number(match.coordinates.y),
    lng: Number(match.coordinates.x),
    matched_address: match.matchedAddress ?? null,
    census_tract: tract?.GEOID ?? tract?.TRACT ?? null,
    county_name: county?.BASENAME ?? county?.NAME ?? null,
    county_fips: county?.GEOID ?? null,
    state_fips: county?.STATE ?? null,
    source: {
      name: 'U.S. Census Bureau Geocoder',
      url: 'https://geocoding.geo.census.gov/geocoder/Geocoding_Services_API.html/',
      benchmark: 'Public_AR_Current',
      vintage: 'Current_Current',
      as_of: new Date().toISOString().slice(0, 10),
    },
  };
}

export async function geocodeCoordinates(lng, lat) {
  if (lng == null || lat == null) return unavailable('Coordinates are required.');
  const url = `${GEOCODER}/geographies/coordinates?${qs({
    x: lng,
    y: lat,
    benchmark: 'Public_AR_Current',
    vintage: 'Current_Current',
    format: 'json',
  })}`;
  const res = await fetchJson(url, { timeoutMs: 15_000 });
  if (!res.ok || !res.json) return unavailable(res.error || `Census Geocoder returned HTTP ${res.status}.`, { http_status: res.status });
  const geos = res.json?.result?.geographies ?? {};
  const tracts = geos['Census Tracts'] || [];
  const tract = tracts[0];
  const counties = geos.Counties || [];
  const county = counties[0];
  return {
    available: Boolean(tract?.GEOID || county?.GEOID),
    reason: tract?.GEOID ? null : 'The Census Geocoder did not return a census tract for these coordinates.',
    lat: Number(lat),
    lng: Number(lng),
    census_tract: tract?.GEOID ?? null,
    county_name: county?.BASENAME ?? county?.NAME ?? null,
    county_fips: county?.GEOID ?? null,
    source: {
      name: 'U.S. Census Bureau Geocoder',
      url: 'https://geocoding.geo.census.gov/geocoder/Geocoding_Services_API.html/',
      benchmark: 'Public_AR_Current',
      vintage: 'Current_Current',
      as_of: new Date().toISOString().slice(0, 10),
    },
  };
}
