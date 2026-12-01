import { sql } from '@/lib/server/pg';

const RULE_COLS = `state, name, sale_resets_assessment, reassessment_cycle, residential_assessment_ratio,
  homestead_cap_note, year1_vs_reassessment_method, citation, source_name, source_url, source_as_of, notes, modeled`;

export async function getTaxRule(state) {
  const st = String(state ?? '').trim().toUpperCase();
  if (!st || st.length !== 2) return null;
  return sql.one(`SELECT ${RULE_COLS} FROM public.property_tax_state_rules WHERE state = ?`, [st]);
}

export async function getCompleteLevy({ state, countyFips, countyName, taxYear, propertyClass = 'residential' }) {
  const st = String(state ?? '').trim().toUpperCase();
  if (!st) return null;
  if (countyFips) {
    const exact = await sql.one(
      `SELECT * FROM public.county_levy_rates
       WHERE state = ? AND county_fips = ? AND property_class = ? AND is_complete_bill_rate = true
         AND rate_per_100 > 0
       ORDER BY tax_year DESC, (tax_year = ?) DESC
       LIMIT 1`,
      [st, countyFips, propertyClass, taxYear ?? 0]
    );
    if (exact) return exact;
  }
  if (countyName) {
    return sql.one(
      `SELECT * FROM public.county_levy_rates
       WHERE state = ? AND lower(county_name) = lower(?) AND property_class = ? AND is_complete_bill_rate = true
         AND rate_per_100 > 0
       ORDER BY tax_year DESC
       LIMIT 1`,
      [st, countyName, propertyClass]
    );
  }
  return null;
}

export async function listLevyContext({ state, countyFips, countyName }) {
  const st = String(state ?? '').trim().toUpperCase();
  if (!st) return [];
  if (countyFips) {
    return sql.query(
      `SELECT * FROM public.county_levy_rates WHERE state = ? AND county_fips = ? ORDER BY tax_year DESC, jurisdiction_name`,
      [st, countyFips]
    );
  }
  if (countyName) {
    return sql.query(
      `SELECT * FROM public.county_levy_rates WHERE state = ? AND lower(county_name) = lower(?) ORDER BY tax_year DESC`,
      [st, countyName]
    );
  }
  return [];
}

export async function getInsuranceAverage(state, policyForm = 'HO-3') {
  const st = String(state ?? '').trim().toUpperCase();
  if (!st) return null;
  return sql.one(
    `SELECT state, policy_form, data_year, average_annual_premium_cents, source_name, source_url, source_as_of, notes
     FROM public.insurance_premium_averages
     WHERE state = ? AND policy_form = ?
     ORDER BY data_year DESC LIMIT 1`,
    [st, policyForm]
  );
}

export async function getUtilityAverage(state, utilityType = 'electric') {
  const st = String(state ?? '').trim().toUpperCase();
  if (!st) return null;
  return sql.one(
    `SELECT state, utility_type, data_year, average_monthly_cents, average_monthly_consumption, consumption_unit,
            average_price, price_unit, source_name, source_url, source_file_url, source_as_of, cadence, notes
     FROM public.utility_average_costs
     WHERE state = ? AND utility_type = ?
     ORDER BY data_year DESC LIMIT 1`,
    [st, utilityType]
  );
}

export async function getCostInputs(propertyId) {
  if (!propertyId) return null;
  return sql.one(`SELECT * FROM public.property_cost_inputs WHERE property_id = ?`, [propertyId]);
}

export async function listHoaDocuments(propertyId) {
  if (!propertyId) return [];
  return sql.query(
    `SELECT id, property_id, title, kind, mime_type, byte_size, source_note, is_sample, created_at, storage_path
     FROM public.property_hoa_documents WHERE property_id = ? ORDER BY created_at DESC`,
    [propertyId]
  );
}

const UPSERT_FIELDS = [
  'listing_price_cents', 'current_assessed_value_cents', 'current_annual_tax_cents', 'current_tax_year',
  'levy_rate_per_100', 'levy_rate_source_note', 'county_name', 'county_fips',
  'latitude', 'longitude', 'census_tract',
  'insurance_quote_annual_cents', 'insurance_quote_as_of', 'insurance_quote_issuer',
  'roof_year', 'roof_type', 'roof_replacement_cost_cents',
  'electric_monthly_override_cents', 'gas_monthly_override_cents', 'water_monthly_override_cents',
  'trash_monthly_override_cents', 'utilities_override_note',
  'hoa_name', 'hoa_dues_monthly_cents', 'hoa_special_assessment_cents',
  'hoa_special_assessment_start', 'hoa_special_assessment_end', 'hoa_rental_cap', 'hoa_notes',
];

function cents(value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n) : null;
}

function num(value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function text(value, max = 500) {
  if (value == null) return null;
  const s = String(value).trim();
  return s ? s.slice(0, max) : null;
}

export function normalizeInputs(body = {}) {
  const row = {};
  row.listing_price_cents = cents(body.listing_price_cents ?? (body.listing_price != null ? Number(body.listing_price) * 100 : null));
  row.current_assessed_value_cents = cents(body.current_assessed_value_cents ?? (body.current_assessed_value != null ? Number(body.current_assessed_value) * 100 : null));
  row.current_annual_tax_cents = cents(body.current_annual_tax_cents ?? (body.current_annual_tax != null ? Number(body.current_annual_tax) * 100 : null));
  row.current_tax_year = body.current_tax_year ? Number(body.current_tax_year) : null;
  row.levy_rate_per_100 = num(body.levy_rate_per_100);
  row.levy_rate_source_note = text(body.levy_rate_source_note, 500);
  row.county_name = text(body.county_name, 120);
  row.county_fips = text(body.county_fips, 5);
  row.latitude = num(body.latitude);
  row.longitude = num(body.longitude);
  row.census_tract = text(body.census_tract, 15);
  row.insurance_quote_annual_cents = cents(body.insurance_quote_annual_cents ?? (body.insurance_quote_annual != null ? Number(body.insurance_quote_annual) * 100 : null));
  row.insurance_quote_as_of = text(body.insurance_quote_as_of, 10);
  row.insurance_quote_issuer = text(body.insurance_quote_issuer, 160);
  row.roof_year = body.roof_year ? Number(body.roof_year) : null;
  row.roof_type = text(body.roof_type, 80);
  row.roof_replacement_cost_cents = cents(body.roof_replacement_cost_cents ?? (body.roof_replacement_cost != null ? Number(body.roof_replacement_cost) * 100 : null));
  row.electric_monthly_override_cents = cents(body.electric_monthly_override_cents ?? (body.electric_monthly != null ? Number(body.electric_monthly) * 100 : null));
  row.gas_monthly_override_cents = cents(body.gas_monthly_override_cents ?? (body.gas_monthly != null ? Number(body.gas_monthly) * 100 : null));
  row.water_monthly_override_cents = cents(body.water_monthly_override_cents ?? (body.water_monthly != null ? Number(body.water_monthly) * 100 : null));
  row.trash_monthly_override_cents = cents(body.trash_monthly_override_cents ?? (body.trash_monthly != null ? Number(body.trash_monthly) * 100 : null));
  row.utilities_override_note = text(body.utilities_override_note, 500);
  row.hoa_name = text(body.hoa_name, 160);
  row.hoa_dues_monthly_cents = cents(body.hoa_dues_monthly_cents ?? (body.hoa_dues_monthly != null ? Number(body.hoa_dues_monthly) * 100 : null));
  row.hoa_special_assessment_cents = cents(body.hoa_special_assessment_cents ?? (body.hoa_special_assessment != null ? Number(body.hoa_special_assessment) * 100 : null));
  row.hoa_special_assessment_start = text(body.hoa_special_assessment_start, 10);
  row.hoa_special_assessment_end = text(body.hoa_special_assessment_end, 10);
  row.hoa_rental_cap = text(body.hoa_rental_cap, 1000);
  row.hoa_notes = text(body.hoa_notes, 2000);
  return row;
}

export async function upsertCostInputs(propertyId, body) {
  const property = await sql.one('SELECT id, org_id FROM public.properties WHERE id = ?', [propertyId]);
  if (!property) throw new Error('Property not found or you do not have access to it.');
  const row = normalizeInputs(body);
  const existing = await getCostInputs(propertyId);
  if (!existing) {
    const cols = ['org_id', 'property_id', ...UPSERT_FIELDS, 'updated_by'];
    const values = [property.org_id, propertyId, ...UPSERT_FIELDS.map((k) => row[k]), await currentUid()];
    await sql.run(
      `INSERT INTO public.property_cost_inputs (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
      values
    );
  } else {
    const sets = UPSERT_FIELDS.map((k) => `${k} = ?`).join(', ');
    const updated = await sql.run(
      `UPDATE public.property_cost_inputs SET ${sets}, updated_by = ?, updated_at = now() WHERE property_id = ?`,
      [...UPSERT_FIELDS.map((k) => row[k]), await currentUid(), propertyId]
    );
    if (!updated) throw new Error('Property not found or you do not have access to it.');
  }
  return getCostInputs(propertyId);
}

async function currentUid() {
  const row = await sql.one('SELECT auth.uid() AS id');
  return row?.id ?? null;
}

export async function addHoaDocument({ propertyId, title, kind, storagePath, mimeType, byteSize, sourceNote, isSample = false }) {
  const property = await sql.one('SELECT id, org_id FROM public.properties WHERE id = ?', [propertyId]);
  if (!property) throw new Error('Property not found or you do not have access to it.');
  await sql.run(
    `INSERT INTO public.property_hoa_documents
      (org_id, property_id, title, kind, storage_path, mime_type, byte_size, source_note, is_sample, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [property.org_id, propertyId, String(title).slice(0, 200), kind || 'other', storagePath ?? null, mimeType ?? null, byteSize ?? null, sourceNote ?? null, isSample, await currentUid()]
  );
  return listHoaDocuments(propertyId);
}

export async function referenceBundle({ state, countyFips, countyName }) {
  const [rule, levy, levyContext, ho3, ho4, electric] = await Promise.all([
    getTaxRule(state),
    getCompleteLevy({ state, countyFips, countyName }),
    listLevyContext({ state, countyFips, countyName }),
    getInsuranceAverage(state, 'HO-3'),
    getInsuranceAverage(state, 'HO-4'),
    getUtilityAverage(state, 'electric'),
  ]);
  return { rule, levy, levyContext, insurance: { ho3, ho4 }, electric };
}
