import { fetchJson, qs } from './http.js';

const GEOCODER = 'https://geocoding.geo.census.gov/geocoder';

const source = (asOf) => ({
  name: 'U.S. Census Bureau Geocoder',
  url: 'https://geocoding.geo.census.gov/geocoder/Geocoding_Services_API.html/',
  benchmark: 'Public_AR_Current',
  vintage: 'Current_Current',
  as_of: asOf ?? new Date().toISOString().slice(0, 10),
});

const unavailable = (reason, extra = {}) => ({
  available: false,
  reason,
  source: source(),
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
    source: source(),
  };
}
