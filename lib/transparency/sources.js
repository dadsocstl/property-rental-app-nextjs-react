// Verified public-data connectors. Only endpoints checked on 2026-11-30 are called live.
// Missing or unverified sources return no records rather than estimates.

const USER_AGENT = process.env.OPEN_DATA_USER_AGENT || 'TimelessCaratProperties/renter-transparency (+https://github.com/dadsocstl/property-rental-app-nextjs-react)';
const TIMEOUT_MS = Number(process.env.OPEN_DATA_TIMEOUT_MS) || 20000;

export const SOURCE_CODES = {
  STL_CITY_EXISTING: 'stl_city_existing_structures',
  STL_CITY_OCCUPANCY: 'stl_city_occupancy_inspections',
  STL_COUNTY_CIVICDATA: 'stl_county_code_enforcement_civicdata',
  EVICTION_LAB: 'eviction_lab_ets_st_louis',
  MO_CASENET: 'mo_casenet',
};

export async function fetchJson(url, { query } = {}) {
  const target = new URL(url);
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value != null && value !== '') target.searchParams.set(key, String(value));
  }
  const response = await fetch(target, {
    method: 'GET',
    headers: { Accept: 'application/json, text/plain;q=0.9', 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: 'no-store',
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`Open-data request failed (${response.status})`);
  try {
    return { url: target.toString(), retrievedAt: new Date().toISOString(), data: JSON.parse(text), bytes: Buffer.byteLength(text) };
  } catch {
    throw new Error('Open-data response was not JSON');
  }
}

function first(record, keys, fallback = null) {
  for (const key of keys) {
    const value = record?.[key];
    if (value != null && String(value).trim() !== '') return value;
  }
  return fallback;
}

function asDate(value) {
  if (!value) return null;
  const text = String(value).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : null;
}

function flattenStlInspections(payload) {
  const rows = Array.isArray(payload) ? payload : payload?.Inspections ?? payload?.data ?? [];
  const out = [];
  for (const inspection of rows) {
    const violations = Array.isArray(inspection.Violations) && inspection.Violations.length
      ? inspection.Violations
      : [null];
    for (const violation of violations) {
      const inspectionId = first(inspection, ['InspectionID', 'inspectionId']);
      const violationId = first(violation, ['ViolationItemID', 'ViolationTypeID']);
      const externalId = [inspectionId, violationId].filter((v) => v != null && v !== '').join(':') || String(inspectionId ?? '');
      if (!externalId) continue;
      const address = [first(inspection, ['ProjectAddress', 'ProjectAKAAddress']), first(inspection, ['UnitNumber'])]
        .filter((p) => p && String(p).trim())
        .join(' ');
      out.push({
        external_id: String(externalId).slice(0, 120),
        parcel_id: first(inspection, ['ProjectParcelID', 'ProjectASRParcelID', 'ProjectHandle']),
        address: address || null,
        city: first(inspection, ['ProjectCity']) || null,
        state: (first(inspection, ['ProjectState']) || 'MO').toString().slice(0, 2).toUpperCase(),
        postal_code: first(inspection, ['ProjectZipCode']) || null,
        owner_name_as_filed: first(inspection, ['OwnerName']) || null,
        violation_type: first(violation, ['ViolationType']) || first(inspection, ['InspectionType']) || null,
        violation_item: first(violation, ['ViolationItem', 'ViolationText']) || first(inspection, ['CurrentResult']) || null,
        severity: first(violation, ['ViolationSeverity']) || null,
        status: first(violation, ['ViolationResolution']) || first(inspection, ['CurrentResult']) || null,
        inspected_on: asDate(first(inspection, ['CreatedDate', 'CurrentResultDate', 'ModifiedDate'])),
        resolved_on: null,
        raw: { inspectionId, violation: violation ?? undefined, currentResult: inspection.CurrentResult ?? null },
      });
    }
  }
  return out;
}

export function mapSourceRecords(code, payload) {
  if (code === SOURCE_CODES.STL_CITY_EXISTING || code === SOURCE_CODES.STL_CITY_OCCUPANCY) {
    return flattenStlInspections(payload);
  }
  if (code === SOURCE_CODES.EVICTION_LAB) {
    const rows = Array.isArray(payload) ? payload : payload?.data ?? [];
    return rows.map((row, index) => ({
      geographic_only: true,
      geography_level: row.tract || row.GEOID || row.census_tract ? 'tract' : row.zip || row.GEOID10 ? 'zip' : 'city',
      geography_code: String(row.tract || row.GEOID || row.census_tract || row.zip || row.month || index).slice(0, 80),
      external_id: String(row.id || row.GEOID || row.tract || `row-${index}`).slice(0, 120),
      filing_date: asDate(row.week_date || row.month || row.date),
      raw: row,
    }));
  }
  const rows = Array.isArray(payload) ? payload : payload?.records ?? payload?.data ?? [];
  return rows.map((row, index) => ({
    external_id: String(row.external_id || row.InspectionID || row.case_number || row.id || index + 1).slice(0, 120),
    parcel_id: row.parcel_id || row.ParcelID || null,
    address: row.address || row.ProjectAddress || row.Address || null,
    city: row.city || row.ProjectCity || null,
    state: (row.state || row.ProjectState || 'MO').toString().slice(0, 2).toUpperCase(),
    postal_code: row.postal_code || row.ProjectZipCode || row.zip || null,
    owner_name_as_filed: row.owner_name_as_filed || row.OwnerName || row.plaintiff || null,
    violation_type: row.violation_type || row.ViolationType || null,
    violation_item: row.violation_item || row.ViolationItem || null,
    severity: row.severity || row.ViolationSeverity || null,
    status: row.status || row.CurrentResult || null,
    inspected_on: asDate(row.inspected_on || row.CreatedDate),
    case_number: row.case_number || null,
    court: row.court || null,
    filing_type: row.filing_type || null,
    plaintiff_name_as_filed: row.plaintiff_name_as_filed || row.plaintiff || row.OwnerName || null,
    filing_date: asDate(row.filing_date),
    disposition: row.disposition || null,
    raw: row,
  }));
}

/**
 * Fetch a verified live source. Sources that were not confirmed, have no bulk API, or are disabled
 * return `{ ok: false, reason, records: [] }` — never placeholder numbers.
 */
export async function fetchVerifiedSource(source, { query, enabledOverride } = {}) {
  const enabled = enabledOverride ?? source?.is_enabled;
  if (!source) return { ok: false, reason: 'Unknown data source', records: [] };
  if (source.access_mode === 'no_bulk_api') {
    return { ok: false, reason: `${source.name} has no documented bulk API. Import a provenance-backed file instead.`, records: [] };
  }
  if (!source.live_fetch_verified || !source.access_url || !enabled) {
    return {
      ok: false,
      reason: `${source.name} is not enabled for live fetch (verified=${Boolean(source.live_fetch_verified)}, url=${Boolean(source.access_url)}, enabled=${Boolean(enabled)}). Showing no data.`,
      records: [],
    };
  }
  const fetched = await fetchJson(source.access_url, { query });
  return {
    ok: true,
    url: fetched.url,
    retrievedAt: fetched.retrievedAt,
    bytes: fetched.bytes,
    records: mapSourceRecords(source.code, fetched.data),
  };
}

export function normalizeName(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[.,]/g, ' ')
    .replace(/\b(llc|l\.l\.c|inc|incorporated|corp|corporation|ltd|limited|co|company|dba|the)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Suggest reviewable matches only. Never auto-confirms. */
export function suggestEntityMatches({ record, entities, properties }) {
  const owner = normalizeName(record.owner_name_as_filed || record.plaintiff_name_as_filed);
  const address = normalizeName(record.address);
  const suggestions = [];
  for (const entity of entities ?? []) {
    const names = [entity.legal_name, entity.dba, ...(entity.aliases ?? []).map((a) => a.alias)].map(normalizeName).filter(Boolean);
    if (owner && names.includes(owner)) {
      suggestions.push({
        entity_id: entity.id,
        match_method: 'owner_name',
        confidence: 0.7,
        evidence: `Owner/plaintiff name as filed (${record.owner_name_as_filed || record.plaintiff_name_as_filed}) matches entity alias "${entity.legal_name}". Needs human review.`,
      });
    }
  }
  for (const property of properties ?? []) {
    const propertyAddress = normalizeName([property.street, property.city, property.state].filter(Boolean).join(' '));
    const street = normalizeName(property.street);
    if (address && street && (address.includes(street) || propertyAddress.includes(address) || address.includes(propertyAddress))) {
      suggestions.push({
        property_id: property.id,
        match_method: 'address',
        confidence: 0.55,
        evidence: `Record address "${record.address}" is similar to listing "${property.street}, ${property.city} ${property.state}". Needs human review.`,
      });
    }
  }
  return suggestions;
}
