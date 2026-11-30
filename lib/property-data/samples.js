/**
 * Clearly labeled SAMPLE payloads for the demo organization / in-browser demo mode only.
 * These are not live USPS, RentCast, HUD or Walk Score responses and must never be shown
 * without the sample banner, or stored for a non-demo organization.
 *
 * The figures below belong to the demo listing "Boston Commons Retreat" (120 Tremont Street,
 * Boston, MA 02108) and are illustrative only.
 */
export const SAMPLE_DISCLAIMER =
  'Sample data for the Timeless Carat demo. Not a live USPS, RentCast, HUD User or Walk Score response.';

export const SAMPLE_ADDRESS = {
  street: '120 Tremont Street',
  city: 'Boston',
  state: 'MA',
  zipcode: '02108',
};

const SAMPLE_META = { isSample: true, disclaimer: SAMPLE_DISCLAIMER, sampleFor: SAMPLE_ADDRESS };

export function sampleUsps() {
  return {
    status: 'ok',
    provider: 'usps',
    ...SAMPLE_META,
    address: { ...SAMPLE_ADDRESS, secondary: '', zipPlus4: '0000' },
    raw: { sample: true, disclaimer: SAMPLE_DISCLAIMER, address: { streetAddress: '120 TREMONT ST', city: 'BOSTON', state: 'MA', ZIPCode: '02108', ZIPPlus4: '0000' } },
  };
}

export function sampleRentcastProperty() {
  return {
    status: 'ok',
    provider: 'rentcast_property',
    ...SAMPLE_META,
    facts: {
      beds: 2,
      baths: 2,
      squareFeet: 1180,
      lotSize: null,
      yearBuilt: 1899,
      propertyType: 'Multi-Family',
      latitude: 42.3578,
      longitude: -71.0603,
      taxAssessment: { year: 'sample', value: 0, land: null, improvements: null },
      propertyTax: { year: 'sample', total: 0 },
    },
    raw: { sample: true, disclaimer: SAMPLE_DISCLAIMER },
  };
}

export function sampleRentcastRent() {
  return {
    status: 'ok',
    provider: 'rentcast_rent',
    ...SAMPLE_META,
    estimate: {
      rent: 3200,
      rentLow: 2900,
      rentHigh: 3500,
      currency: 'USD',
      comps: [
        { address: 'Sample comparable A, Boston, MA (demo)', rent: 3100, beds: 2, baths: 2, squareFeet: 1100, distance: 0.2, correlation: 0.9, listedDate: null },
        { address: 'Sample comparable B, Boston, MA (demo)', rent: 3350, beds: 2, baths: 1.5, squareFeet: 1250, distance: 0.4, correlation: 0.84, listedDate: null },
      ],
    },
    raw: { sample: true, disclaimer: SAMPLE_DISCLAIMER, rent: 3200, rentRangeLow: 2900, rentRangeHigh: 3500 },
  };
}

export function sampleHudFmr() {
  return {
    status: 'ok',
    provider: 'hud_fmr',
    ...SAMPLE_META,
    zip: '02108',
    entityId: 'sample',
    metroName: 'Sample Boston-Cambridge-Newton metro (demo)',
    smallArea: false,
    year: 'sample',
    rents: { efficiency: 1800, oneBedroom: 2100, twoBedroom: 2600, threeBedroom: 3200, fourBedroom: 3500, year: 'sample' },
    fmrForBeds: 2600,
    bedroomLabel: 'Two-Bedroom',
    raw: { sample: true, disclaimer: SAMPLE_DISCLAIMER },
  };
}

export function sampleHudIl() {
  return {
    status: 'ok',
    provider: 'hud_il',
    ...SAMPLE_META,
    zip: '02108',
    entityId: 'sample',
    metroName: 'Sample Boston-Cambridge-Newton metro (demo)',
    year: 'sample',
    medianIncome: 128400,
    veryLow: null,
    extremelyLow: null,
    low: null,
    raw: { sample: true, disclaimer: SAMPLE_DISCLAIMER },
  };
}

export function sampleWalkscore() {
  return {
    status: 'ok',
    provider: 'walkscore',
    ...SAMPLE_META,
    coordKey: '42.35780,-71.06030',
    scores: {
      walk: 98,
      walkDescription: "Walker's Paradise (sample)",
      transit: 100,
      transitDescription: "Rider's Paradise (sample)",
      transitSummary: 'Sample transit summary for the demo listing.',
      bike: 72,
      bikeDescription: 'Very Bikeable (sample)',
    },
    branding: {
      logoUrl: 'https://cdn.walk.sc/images/api-logo.png',
      moreInfoIcon: '',
      moreInfoLink: 'https://www.walkscore.com/how-it-works/',
      wsLink: 'https://www.walkscore.com',
    },
    raw: { sample: true, disclaimer: SAMPLE_DISCLAIMER, status: 1, walkscore: 98 },
  };
}

export function isDemoAddress(address = {}) {
  const street = String(address.street ?? '').trim().toUpperCase();
  const zip = String(address.zipcode ?? '').replace(/\D/g, '').slice(0, 5);
  return street.includes('120 TREMONT') && zip === '02108';
}

/** Build a full lookup payload from the labeled samples (demo org / demo mode only). */
export function sampleLookup(address = {}) {
  const usps = sampleUsps();
  const property = sampleRentcastProperty();
  const rent = sampleRentcastRent();
  const fmr = sampleHudFmr();
  const il = sampleHudIl();
  const walk = sampleWalkscore();
  return {
    status: 'ok',
    isSample: true,
    disclaimer: SAMPLE_DISCLAIMER,
    address: { ...SAMPLE_ADDRESS, ...address, ...(usps.address || {}) },
    facts: property.facts,
    tax: { assessment: property.facts.taxAssessment, propertyTax: property.facts.propertyTax },
    rentEstimate: rent.estimate,
    hud: { fmr, incomeLimits: il },
    walkscore: walk,
    providers: {
      usps: usps.status,
      rentcast_property: property.status,
      rentcast_rent: rent.status,
      hud_fmr: fmr.status,
      hud_il: il.status,
      walkscore: walk.status,
    },
  };
}
