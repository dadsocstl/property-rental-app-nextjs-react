import { lookupFloodZone } from './clients/fema-nfhl.js';
import { lookupNationalRiskIndex } from './clients/fema-nri.js';
import { lookupAirports } from './clients/faa.js';
import { lookupGradeCrossings } from './clients/fra-crossings.js';
import { lookupAadt } from './clients/modot-aadt.js';
import { lookupEchoFacilities } from './clients/epa-echo.js';
import { lookupPermitsAndZoning } from '@/lib/permits';
import { lookupBroadband } from './clients/fcc.js';
import { noiseOverlaySpec } from './clients/bts-noise.js';
import { geocodeAddress, geocodeCoordinates } from './geocode.js';
import { sampleLayers, isSampleProperty } from './samples.js';

const CUT_THROUGH = {
  available: false,
  omitted: true,
  reason:
    'No verified neighborhood-level cut-through or commuter-street dataset was found for St. Louis City, St. Louis County or St. Charles County. MoDOT AADT covers state travelways and is shown separately. This layer is omitted rather than guessed.',
};

export async function resolveLocation({ property, inputs }) {
  if (inputs?.latitude != null && inputs?.longitude != null) {
    const extra = inputs.census_tract
      ? {
          available: true,
          lat: Number(inputs.latitude),
          lng: Number(inputs.longitude),
          census_tract: inputs.census_tract,
          county_fips: inputs.county_fips ?? null,
          county_name: inputs.county_name ?? null,
          source: { name: 'Stored coordinates on the property cost record' },
        }
      : await geocodeCoordinates(inputs.longitude, inputs.latitude);
    if (extra.available || extra.lat != null) {
      return { ...extra, lat: Number(inputs.latitude), lng: Number(inputs.longitude), census_tract: extra.census_tract ?? inputs.census_tract ?? null };
    }
  }
  const loc = property?.location ?? property ?? {};
  return geocodeAddress({
    street: loc.street,
    city: loc.city,
    state: loc.state,
    zipcode: loc.zipcode ?? loc.zip,
  });
}

export async function loadNeighborhoodLayers({ property, inputs, forceSample = false }) {
  if (forceSample || isSampleProperty(property) || inputs?.is_sample) {
    return { ...sampleLayers(), location: { available: true, is_sample: true, lat: 38.6443, lng: -90.2615, census_tract: '29510112700', county_fips: '29510' } };
  }
  const location = await resolveLocation({ property, inputs });
  if (!location.available && location.lat == null) {
    return {
      is_sample: false,
      location,
      flood: { available: false, reason: 'A geocoded coordinate is required for a flood-zone lookup.' },
      hazards: { available: false, reason: 'A census tract is required for a National Risk Index lookup.' },
      noise: noiseOverlaySpec(),
      airports: { available: false, features: [], reason: location.reason },
      crossings: { available: false, features: [], reason: location.reason },
      traffic: { available: false, features: [], reason: location.reason },
      facilities: { available: false, features: [], reason: location.reason },
      permits: { available: false, features: [], reason: location.reason },
      zoning: { available: false, reason: location.reason },
      broadband: await lookupBroadband({ ...property?.location, lat: null, lng: null }),
      cut_through: CUT_THROUGH,
    };
  }

  const { lat, lng, census_tract: tract, county_fips: countyFips } = location;
  const loc = property?.location ?? {};
  const [flood, hazards, airports, crossings, traffic, facilities, landUse, broadband] = await Promise.all([
    lookupFloodZone(lat, lng),
    tract ? lookupNationalRiskIndex(tract) : Promise.resolve({ available: false, reason: 'No census tract was returned for this address, so the National Risk Index was not queried.', source: { name: 'FEMA National Risk Index' } }),
    lookupAirports(lat, lng),
    lookupGradeCrossings(lat, lng),
    lookupAadt(lat, lng),
    lookupEchoFacilities(lat, lng),
    lookupPermitsAndZoning({ lat, lng, countyFips, city: loc.city ?? inputs?.county_name, state: loc.state }),
    lookupBroadband({ street: loc.street, city: loc.city, state: loc.state, zipcode: loc.zipcode, lat, lng }),
  ]);

  return {
    is_sample: false,
    location,
    flood,
    hazards,
    noise: noiseOverlaySpec(),
    airports,
    crossings,
    traffic,
    facilities,
    permits: landUse.permits,
    zoning: landUse.zoning,
    broadband,
    cut_through: CUT_THROUGH,
  };
}

export function layersToGeoJSON(layers) {
  const collection = (rows, extra) => ({
    type: 'FeatureCollection',
    features: (rows ?? [])
      .filter((row) => row.coordinates || row.geometry)
      .map((row, index) => ({
        type: 'Feature',
        id: row.id ?? index,
        properties: { ...row, geometry: undefined, coordinates: undefined },
        geometry: row.geometry
          ? (row.geometry.type ? row.geometry : { type: 'Point', coordinates: row.coordinates ? [row.coordinates.lng, row.coordinates.lat] : [] })
          : { type: 'Point', coordinates: [row.coordinates.lng, row.coordinates.lat] },
      })),
    ...extra,
  });
  return {
    airports: collection(layers.airports?.features, { source: layers.airports?.source }),
    crossings: collection(layers.crossings?.features, { source: layers.crossings?.source }),
    facilities: collection(layers.facilities?.features, { source: layers.facilities?.source }),
    permits: collection(layers.permits?.features, { source: layers.permits?.sources }),
  };
}
