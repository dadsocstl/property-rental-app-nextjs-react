import { buildAllInCost } from './calculator.js';
import { loadNeighborhoodLayers } from './layers.js';
import { sampleCostInputs, isSampleProperty } from './samples.js';

export { SOURCE_CATALOG, sourcesByCategory } from './sources.js';
export { projectPropertyTax } from './tax.js';
export { buildAllInCost, mortgagePrincipalAndInterest, roofReserve } from './calculator.js';
export { loadNeighborhoodLayers } from './layers.js';
export { layersToGeoJSON } from './layers.js';

export function emptyInputs() {
  return {
    listing_price_cents: null,
    current_assessed_value_cents: null,
    current_annual_tax_cents: null,
    current_tax_year: null,
    levy_rate_per_100: null,
    county_name: null,
    county_fips: null,
    latitude: null,
    longitude: null,
    census_tract: null,
    insurance_quote_annual_cents: null,
    insurance_quote_as_of: null,
    insurance_quote_issuer: null,
    roof_year: null,
    roof_type: null,
    roof_replacement_cost_cents: null,
    electric_monthly_override_cents: null,
    gas_monthly_override_cents: null,
    water_monthly_override_cents: null,
    trash_monthly_override_cents: null,
    utilities_override_note: null,
    hoa_name: null,
    hoa_dues_monthly_cents: null,
    hoa_special_assessment_cents: null,
    hoa_special_assessment_start: null,
    hoa_special_assessment_end: null,
    hoa_rental_cap: null,
    hoa_notes: null,
    is_sample: false,
  };
}

export async function composePropertyCost({
  property,
  inputs,
  rule,
  levy,
  insuranceAverage,
  electricAverage,
  mortgageInput,
  forceSample = false,
  asOf,
  skipLayers = false,
} = {}) {
  const sample = forceSample || isSampleProperty(property) || inputs?.is_sample;
  const resolvedInputs = sample && !inputs ? sampleCostInputs() : inputs ?? emptyInputs();
  const rentMonthlyCents =
    property?.rates?.monthly != null
      ? Math.round(Number(property.rates.monthly) * 100)
      : property?.rate_monthly != null
        ? Math.round(Number(property.rate_monthly) * 100)
        : null;

  const layers = skipLayers
    ? { flood: null, skipped: true }
    : await loadNeighborhoodLayers({ property, inputs: resolvedInputs, forceSample: sample });

  // Attach flood into the cost so insurance caveats can mention SFHA once layers resolve.
  const buyerWithFlood = buildAllInCost({
    mode: 'buyer',
    rule,
    levy,
    inputs: resolvedInputs,
    insuranceAverage,
    electricAverage,
    mortgageInput,
    flood: layers.flood,
    asOf,
    isSample: sample,
  });
  const renterInsurance = insuranceAverage?.policy_form === 'HO-4' ? insuranceAverage : (insuranceAverage?.ho4 ?? null);
  const renterInputs = { ...resolvedInputs, insurance_quote_annual_cents: null };
  const renterWithFlood = buildAllInCost({
    mode: 'renter',
    rule,
    levy,
    inputs: renterInputs,
    insuranceAverage: renterInsurance ?? (insuranceAverage?.policy_form === 'HO-4' ? insuranceAverage : null),
    electricAverage,
    rentMonthlyCents,
    flood: layers.flood,
    asOf,
    isSample: sample,
  });

  return {
    is_sample: sample,
    property_id: property?.id ?? property?._id ?? null,
    inputs: resolvedInputs,
    buyer: buyerWithFlood,
    renter: renterWithFlood,
    layers,
  };
}
