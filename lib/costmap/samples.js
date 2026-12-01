// Labeled sample payloads so demo mode can render the calculator and map layers.
// These are illustrative only and must be shown with an is_sample banner.

export const SAMPLE_ID = 'sample-stl-cwe';

export const SAMPLE_LOCATION = {
  street: 'Sample listing, Central West End',
  city: 'St. Louis',
  state: 'MO',
  zipcode: '63108',
};

export function sampleCostInputs() {
  return {
    is_sample: true,
    listing_price_cents: 32500000,
    current_assessed_value_cents: 4820000, // 19% of a lower prior market value — sample only
    current_annual_tax_cents: 394500,
    current_tax_year: 2025,
    county_name: 'St. Louis City',
    county_fips: '29510',
    latitude: 38.6443,
    longitude: -90.2615,
    census_tract: '29510112700',
    insurance_quote_annual_cents: null,
    roof_year: 2016,
    roof_type: 'asphalt shingle (sample)',
    roof_replacement_cost_cents: 1400000,
    electric_monthly_override_cents: null,
    gas_monthly_override_cents: 8500,
    water_monthly_override_cents: 6200,
    trash_monthly_override_cents: 2800,
    utilities_override_note: 'Sample landlord-entered gas, water and trash. Electricity uses the cited EIA Missouri average when shown.',
    hoa_name: 'Sample Central West End association',
    hoa_dues_monthly_cents: 12500,
    hoa_special_assessment_cents: 60000,
    hoa_special_assessment_start: '2026-01-01',
    hoa_special_assessment_end: '2026-12-31',
    hoa_rental_cap: 'Sample: the association bylaws cap rentals at 25% of units. Confirm against the recorded documents; this is not a real HOA.',
    hoa_notes: 'Sample data for demo rendering only.',
  };
}

export function sampleLayers() {
  return {
    is_sample: true,
    label: 'Sample neighborhood layers for demo rendering only. Not a live FEMA, FCC, or city lookup.',
    flood: {
      available: true,
      is_sample: true,
      zone: 'X',
      zone_subtype: 'AREA OF MINIMAL FLOOD HAZARD',
      in_special_flood_hazard_area: false,
      source: { name: 'Sample (is_sample)', url: null, as_of: '2026-11-30' },
    },
    hazards: {
      available: true,
      is_sample: true,
      tract: '29510112700',
      ratings: {
        hail: { label: 'Hail', rating: 'Relatively Moderate', available: true, is_sample: true },
        wind: { label: 'Wind', rating: 'Relatively Moderate', available: true, is_sample: true },
        wildfire: { label: 'Wildfire', rating: 'Very Low', available: true, is_sample: true },
        tornado: { label: 'Tornado', rating: 'Relatively Moderate', available: true, is_sample: true },
      },
      source: { name: 'Sample (is_sample)', url: 'https://www.fema.gov/flood-maps/products-tools/national-risk-index', as_of: '2026-11-30' },
      method: 'Illustrative ratings for demo layout only, not a National Risk Index result for this tract.',
    },
    airports: { available: true, is_sample: true, features: [], note: 'Sample: airport points are not listed here. Live lookups use the FAA airports service.' },
    crossings: { available: true, is_sample: true, count: 0, features: [], note: 'Sample: no grade-crossing features invented for the demo pin.' },
    traffic: { available: true, is_sample: true, features: [], note: 'Sample: no invented AADT figures.' },
    facilities: { available: true, is_sample: true, count: 0, features: [], note: 'Sample: no invented EPA facilities.' },
    permits: { available: true, is_sample: true, features: [], note: 'Sample: no invented permits.' },
    zoning: { available: true, is_sample: true, district: 'Sample zoning label', source: { name: 'Sample (is_sample)' } },
    broadband: {
      available: true,
      is_sample: true,
      fixed: [{ provider: 'Sample cable provider', technology: 'Cable', download_mbps: 1000, upload_mbps: 35 }],
      mobile: [{ provider: 'Sample wireless provider', technology: '5G', coverage: 'Provider-reported (sample)' }],
      dead_zone_alert: { present: false, label: 'FCC coverage-based, not verified by a speed test (sample).' },
      source: { name: 'Sample (is_sample)', url: 'https://broadbandmap.fcc.gov' },
    },
    cut_through: {
      available: false,
      omitted: true,
      reason: 'No verified neighborhood cut-through dataset was found for this market. The layer is omitted rather than guessed.',
    },
  };
}

export function isSampleProperty(property) {
  if (!property) return false;
  if (property.is_sample) return true;
  const id = String(property.id ?? property._id ?? '');
  return id === SAMPLE_ID || id.startsWith('sample-');
}
