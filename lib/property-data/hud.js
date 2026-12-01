import 'server-only';

import { expiresAtFor, notConfigured, providerConfig, rateLimited, zipCacheKey } from '@/lib/property-data/config.js';
import { requestJson } from '@/lib/property-data/http.js';
import { reserveCall } from '@/lib/property-data/usage.js';

const BASE = 'https://www.huduser.gov/hudapi/public';

function bedroomKey(beds) {
  const n = Math.max(0, Math.round(Number(beds) || 0));
  if (n <= 0) return 'Efficiency';
  if (n === 1) return 'One-Bedroom';
  if (n === 2) return 'Two-Bedroom';
  if (n === 3) return 'Three-Bedroom';
  return 'Four-Bedroom';
}

async function hudGet(path, cfg) {
  if (!(await reserveCall('hud', cfg.monthlyLimit))) return { limited: true };
  return requestJson(`${BASE}${path}`, {
    headers: { Accept: 'application/json', Authorization: `Bearer ${cfg.token}` },
  });
}

function countyEntityId(geoid) {
  const digits = String(geoid ?? '').replace(/\D/g, '');
  if (digits.length >= 10) return digits.slice(0, 10);
  if (digits.length === 5) return `${digits}99999`;
  return '';
}

/**
 * Resolve a ZIP Code to a HUD county / CBSA entity id via the ZIP-county and ZIP-CBSA crosswalks.
 */
export async function lookupZipEntities(zipcode) {
  const cfg = providerConfig().hud;
  if (!cfg.configured) return notConfigured('hud_crosswalk', 'HUD ZIP Code lookup');
  const zip = String(zipcode ?? '').replace(/\D/g, '').slice(0, 5);
  if (zip.length !== 5) return { status: 'invalid', provider: 'hud_crosswalk', message: 'A 5-digit ZIP Code is required.' };

  const county = await hudGet(`/usps?type=2&query=${encodeURIComponent(zip)}`, cfg);
  if (county.limited) return rateLimited('hud_crosswalk');
  const cbsa = await hudGet(`/usps?type=3&query=${encodeURIComponent(zip)}`, cfg);

  const countyRows = county.json?.data?.results ?? county.json?.results ?? [];
  const cbsaRows = cbsa.ok ? (cbsa.json?.data?.results ?? cbsa.json?.results ?? []) : [];
  const bestCounty = [...countyRows].sort((a, b) => Number(b.res_ratio ?? b.tot_ratio ?? 0) - Number(a.res_ratio ?? a.tot_ratio ?? 0))[0];
  const bestCbsa = [...cbsaRows].sort((a, b) => Number(b.res_ratio ?? b.tot_ratio ?? 0) - Number(a.res_ratio ?? a.tot_ratio ?? 0))[0];
  const entityId = countyEntityId(bestCounty?.geoid || bestCounty?.county);

  return {
    status: entityId || bestCbsa?.geoid ? 'ok' : 'not_found',
    provider: 'hud_crosswalk',
    isSample: false,
    expiresAt: expiresAtFor('hud_crosswalk'),
    zip,
    entityId,
    cbsa: bestCbsa?.geoid || bestCbsa?.cbsa || '',
    countyGeoid: bestCounty?.geoid || bestCounty?.county || '',
    raw: { county: county.json, cbsa: cbsa.ok ? cbsa.json : null },
  };
}

function pickFmrRow(data, zip) {
  const basic = data?.basicdata;
  if (Array.isArray(basic)) {
    const match = basic.find((row) => String(row.zip_code ?? row.zipcode ?? row.ZIP ?? '') === String(zip));
    return match || basic[0] || null;
  }
  return basic || data || null;
}

function dollarsToNumber(value) {
  if (value == null || value === '') return null;
  const n = Number(String(value).replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) ? n : null;
}

/** Fair Market Rents for a ZIP Code, using the county/CBSA entity plus Small Area FMR when present. */
export async function fetchFairMarketRents(zipcode, { beds } = {}) {
  const cfg = providerConfig().hud;
  if (!cfg.configured) return notConfigured('hud_fmr', 'HUD Fair Market Rents');
  const zip = String(zipcode ?? '').replace(/\D/g, '').slice(0, 5);
  if (zip.length !== 5) return { status: 'invalid', provider: 'hud_fmr', message: 'A 5-digit ZIP Code is required.' };

  const entities = await lookupZipEntities(zip);
  if (entities.status !== 'ok') return { ...entities, provider: 'hud_fmr' };

  const entityId = entities.cbsa || entities.entityId;
  if (!entityId) return { status: 'not_found', provider: 'hud_fmr', message: 'HUD has no county or metro match for this ZIP Code.' };

  const result = await hudGet(`/fmr/data/${encodeURIComponent(entityId)}`, cfg);
  if (result.limited) return rateLimited('hud_fmr');
  if (!result.ok || !result.json) {
    return { status: 'error', provider: 'hud_fmr', message: result.json?.error || result.error || 'HUD FMR lookup failed.' };
  }

  const data = result.json.data ?? result.json;
  const row = pickFmrRow(data, zip);
  const rents = {
    efficiency: dollarsToNumber(row?.Efficiency ?? row?.efficiency),
    oneBedroom: dollarsToNumber(row?.['One-Bedroom'] ?? row?.one_bedroom),
    twoBedroom: dollarsToNumber(row?.['Two-Bedroom'] ?? row?.two_bedroom),
    threeBedroom: dollarsToNumber(row?.['Three-Bedroom'] ?? row?.three_bedroom),
    fourBedroom: dollarsToNumber(row?.['Four-Bedroom'] ?? row?.four_bedroom),
    year: String(row?.year ?? data?.year ?? ''),
  };
  const key = bedroomKey(beds);
  const map = {
    Efficiency: rents.efficiency,
    'One-Bedroom': rents.oneBedroom,
    'Two-Bedroom': rents.twoBedroom,
    'Three-Bedroom': rents.threeBedroom,
    'Four-Bedroom': rents.fourBedroom,
  };

  return {
    status: 'ok',
    provider: 'hud_fmr',
    isSample: false,
    expiresAt: expiresAtFor('hud_fmr'),
    zip,
    entityId,
    metroName: data?.metro_name || data?.county_name || '',
    smallArea: String(data?.smallarea_status ?? '') === '1',
    year: rents.year,
    rents,
    fmrForBeds: map[key] ?? null,
    bedroomLabel: key,
    raw: result.json,
    crosswalk: entities,
  };
}

/** HUD income limits for the county / metro that contains a ZIP Code. */
export async function fetchIncomeLimits(zipcode) {
  const cfg = providerConfig().hud;
  if (!cfg.configured) return notConfigured('hud_il', 'HUD income limits');
  const zip = String(zipcode ?? '').replace(/\D/g, '').slice(0, 5);
  if (zip.length !== 5) return { status: 'invalid', provider: 'hud_il', message: 'A 5-digit ZIP Code is required.' };

  const entities = await lookupZipEntities(zip);
  if (entities.status !== 'ok') return { ...entities, provider: 'hud_il' };
  const entityId = entities.entityId || entities.cbsa;
  if (!entityId) return { status: 'not_found', provider: 'hud_il', message: 'HUD has no county match for this ZIP Code.' };

  const result = await hudGet(`/il/data/${encodeURIComponent(entityId)}`, cfg);
  if (result.limited) return rateLimited('hud_il');
  if (!result.ok || !result.json) {
    return { status: 'error', provider: 'hud_il', message: result.json?.error || result.error || 'HUD income-limit lookup failed.' };
  }

  const data = result.json.data ?? result.json;
  const basic = data?.basicdata ?? data;
  return {
    status: 'ok',
    provider: 'hud_il',
    isSample: false,
    expiresAt: expiresAtFor('hud_il'),
    zip,
    entityId,
    metroName: data?.metro_name || data?.county_name || '',
    year: String(basic?.year ?? data?.year ?? ''),
    medianIncome: dollarsToNumber(basic?.median_income ?? basic?.MedianIncome),
    veryLow: basic?.very_low ?? basic?.veryLow ?? null,
    extremelyLow: basic?.extremely_low ?? basic?.extremelyLow ?? null,
    low: basic?.low ?? null,
    raw: result.json,
  };
}

export { zipCacheKey };
