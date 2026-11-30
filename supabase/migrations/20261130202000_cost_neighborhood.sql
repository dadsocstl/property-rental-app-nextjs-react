-- All-in monthly cost calculator and hyper-local neighborhood map layers.
-- Written for the next pull request. Do not apply this file to the remote Supabase project from this branch;
-- it is tested against local Postgres (supabase/tests/run.sh).
--
-- Patterns match the existing schema: forced RLS, (select auth.uid()), org ABAC via private.current_org_id()
-- and private.is_org_manager() / private.managed_property_ids(). Reference tables are public, read-only
-- official figures with source URLs and as-of dates. Live lookup payloads are cached in private.costmap_cache
-- (service_role only). No invented official statistics: missing figures stay NULL and the app shows
-- "not available".

--------------------------------------------------------------------------------
-- Reference: state property-tax rules (cited statutes / constitutions)
--------------------------------------------------------------------------------
create table public.property_tax_state_rules (
  state char(2) primary key check (state ~ '^[A-Z]{2}$'),
  name text not null,
  sale_resets_assessment boolean not null,
  reassessment_cycle text not null,
  residential_assessment_ratio numeric(6, 4),
  homestead_cap_note text,
  year1_vs_reassessment_method text not null,
  citation text not null,
  source_name text not null,
  source_url text not null,
  source_as_of date not null,
  notes text,
  modeled boolean not null default true,
  updated_at timestamptz not null default now()
);
create trigger property_tax_state_rules_updated_at before update on public.property_tax_state_rules
  for each row execute function private.set_updated_at();

comment on table public.property_tax_state_rules is
  'Cited state rules for how a sale and the reassessment calendar affect taxable value. Not a substitute for a tax bill.';

--------------------------------------------------------------------------------
-- Reference: published levy rates (only official, dated figures; never a guessed blended rate)
--------------------------------------------------------------------------------
create table public.county_levy_rates (
  id uuid primary key default gen_random_uuid(),
  state char(2) not null check (state ~ '^[A-Z]{2}$'),
  county_name text not null,
  county_fips text check (county_fips is null or county_fips ~ '^[0-9]{5}$'),
  tax_year integer not null check (tax_year between 1990 and 2100),
  jurisdiction_name text not null,
  levy_type text not null check (levy_type in ('total', 'county', 'city', 'school', 'special', 'component')),
  property_class text not null default 'residential' check (property_class in ('residential', 'commercial', 'agricultural', 'personal')),
  rate_per_100 numeric(12, 6) not null check (rate_per_100 >= 0),
  is_complete_bill_rate boolean not null default false,
  source_name text not null,
  source_url text not null,
  source_as_of date not null,
  notes text,
  unique (state, county_fips, tax_year, jurisdiction_name, levy_type, property_class)
);
create index county_levy_rates_lookup_idx on public.county_levy_rates (state, county_name, tax_year);

comment on column public.county_levy_rates.is_complete_bill_rate is
  'True only when the official source publishes a single total rate that applies to the whole jurisdiction (for example the City of St. Louis citywide total). False for a county-only or component levy that is not the full tax bill.';

--------------------------------------------------------------------------------
-- Reference: cited insurance averages (state-level NAIC figures) and utility averages (EIA)
--------------------------------------------------------------------------------
create table public.insurance_premium_averages (
  id uuid primary key default gen_random_uuid(),
  state char(2) not null check (state ~ '^[A-Z]{2}$'),
  policy_form text not null check (policy_form in ('HO-3', 'HO-4', 'HO-6')),
  data_year integer not null,
  average_annual_premium_cents integer not null check (average_annual_premium_cents >= 0),
  source_name text not null,
  source_url text not null,
  source_as_of date not null,
  notes text,
  unique (state, policy_form, data_year)
);

create table public.utility_average_costs (
  id uuid primary key default gen_random_uuid(),
  country char(2) not null default 'US',
  state char(2) not null check (state ~ '^[A-Z]{2}$'),
  utility_type text not null check (utility_type in ('electric', 'gas', 'water', 'trash')),
  data_year integer not null,
  average_monthly_cents integer,
  average_monthly_consumption numeric,
  consumption_unit text,
  average_price numeric,
  price_unit text,
  source_name text not null,
  source_url text not null,
  source_file_url text,
  source_as_of date not null,
  cadence text not null default 'annual',
  notes text,
  unique (state, utility_type, data_year, source_url)
);

--------------------------------------------------------------------------------
-- Shared lookup cache (service_role only). Payloads always include provenance.
--------------------------------------------------------------------------------
create table private.costmap_cache (
  cache_key text primary key,
  source text not null,
  payload jsonb not null,
  source_url text,
  source_name text,
  fetched_at timestamptz not null default now(),
  expires_at timestamptz not null,
  is_sample boolean not null default false
);
create index costmap_cache_expires_idx on private.costmap_cache (expires_at);
create index costmap_cache_source_idx on private.costmap_cache (source, fetched_at desc);

--------------------------------------------------------------------------------
-- Landlord / buyer-entered figures used by the calculator (overrides and parcel facts)
--------------------------------------------------------------------------------
create table public.property_cost_inputs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null unique references public.properties (id) on delete cascade,
  -- Purchase / tax
  listing_price_cents integer check (listing_price_cents is null or listing_price_cents >= 0),
  current_assessed_value_cents integer check (current_assessed_value_cents is null or current_assessed_value_cents >= 0),
  current_annual_tax_cents integer check (current_annual_tax_cents is null or current_annual_tax_cents >= 0),
  current_tax_year integer check (current_tax_year is null or current_tax_year between 1990 and 2100),
  levy_rate_per_100 numeric(12, 6) check (levy_rate_per_100 is null or levy_rate_per_100 >= 0),
  levy_rate_source_note text,
  county_name text,
  county_fips text,
  -- Location (filled from the Census Geocoder when a lookup succeeds)
  latitude double precision,
  longitude double precision,
  census_tract text,
  -- Insurance / roof (user quote wins over a state average)
  insurance_quote_annual_cents integer check (insurance_quote_annual_cents is null or insurance_quote_annual_cents >= 0),
  insurance_quote_as_of date,
  insurance_quote_issuer text,
  roof_year integer check (roof_year is null or roof_year between 1800 and 2100),
  roof_type text,
  roof_replacement_cost_cents integer check (roof_replacement_cost_cents is null or roof_replacement_cost_cents >= 0),
  -- Utilities (optional overrides of EIA / entered history)
  electric_monthly_override_cents integer check (electric_monthly_override_cents is null or electric_monthly_override_cents >= 0),
  gas_monthly_override_cents integer check (gas_monthly_override_cents is null or gas_monthly_override_cents >= 0),
  water_monthly_override_cents integer check (water_monthly_override_cents is null or water_monthly_override_cents >= 0),
  trash_monthly_override_cents integer check (trash_monthly_override_cents is null or trash_monthly_override_cents >= 0),
  utilities_override_note text,
  -- HOA
  hoa_name text,
  hoa_dues_monthly_cents integer check (hoa_dues_monthly_cents is null or hoa_dues_monthly_cents >= 0),
  hoa_special_assessment_cents integer check (hoa_special_assessment_cents is null or hoa_special_assessment_cents >= 0),
  hoa_special_assessment_start date,
  hoa_special_assessment_end date,
  hoa_rental_cap text,
  hoa_notes text,
  is_sample boolean not null default false,
  updated_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger property_cost_inputs_updated_at before update on public.property_cost_inputs
  for each row execute function private.set_updated_at();
create trigger property_cost_inputs_stamp_org before insert on public.property_cost_inputs
  for each row execute function private.stamp_org_id();

create index property_cost_inputs_org_idx on public.property_cost_inputs (org_id, property_id);

create table public.property_hoa_documents (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  kind text not null default 'other' check (kind in ('bylaws', 'budget', 'special_assessment', 'rental_cap', 'other')),
  storage_path text,
  mime_type text,
  byte_size integer check (byte_size is null or byte_size >= 0),
  source_note text,
  is_sample boolean not null default false,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create trigger property_hoa_documents_stamp_org before insert on public.property_hoa_documents
  for each row execute function private.stamp_org_id();
create index property_hoa_documents_property_idx on public.property_hoa_documents (property_id, created_at desc);

--------------------------------------------------------------------------------
-- Private bucket for HOA / cost supporting PDFs. Path: "<org_id>/<property_id>/<uuid>-filename".
--------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'cost-neighborhood',
  'cost-neighborhood',
  false,
  26214400,
  array['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'image/jpeg', 'image/png']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

--------------------------------------------------------------------------------
-- Row Level Security
--------------------------------------------------------------------------------
alter table public.property_tax_state_rules enable row level security;
alter table public.property_tax_state_rules force row level security;
alter table public.county_levy_rates enable row level security;
alter table public.county_levy_rates force row level security;
alter table public.insurance_premium_averages enable row level security;
alter table public.insurance_premium_averages force row level security;
alter table public.utility_average_costs enable row level security;
alter table public.utility_average_costs force row level security;
alter table public.property_cost_inputs enable row level security;
alter table public.property_cost_inputs force row level security;
alter table public.property_hoa_documents enable row level security;
alter table public.property_hoa_documents force row level security;
alter table private.costmap_cache enable row level security;
alter table private.costmap_cache force row level security;

-- Official reference tables are readable by everyone; writes stay with service_role / migrations.
create policy "property_tax_state_rules: public read" on public.property_tax_state_rules
  for select to anon, authenticated using (true);
create policy "county_levy_rates: public read" on public.county_levy_rates
  for select to anon, authenticated using (true);
create policy "insurance_premium_averages: public read" on public.insurance_premium_averages
  for select to anon, authenticated using (true);
create policy "utility_average_costs: public read" on public.utility_average_costs
  for select to anon, authenticated using (true);

-- Cost inputs: visible on published listings (the point of the calculator) and to managers / resident tenants.
create policy "property_cost_inputs: public published" on public.property_cost_inputs
  for select to anon, authenticated
  using (
    exists (
      select 1 from public.properties p
      where p.id = property_id and p.listing_status = 'published'
    )
  );

create policy "property_cost_inputs: managed read" on public.property_cost_inputs
  for select to authenticated
  using (
    org_id = (select private.current_org_id())
    and (select private.is_org_manager())
    and (
      (select private.is_org_admin())
      or property_id in (select private.managed_property_ids())
    )
  );

create policy "property_cost_inputs: tenant reads own property" on public.property_cost_inputs
  for select to authenticated
  using (
    property_id in (
      select u.property_id from public.units u
      where u.id in (select private.my_unit_ids())
    )
  );

create policy "property_cost_inputs: managers insert" on public.property_cost_inputs
  for insert to authenticated
  with check (
    org_id = (select private.current_org_id())
    and (select private.is_org_manager())
    and (
      (select private.is_org_admin())
      or property_id in (select private.managed_property_ids())
    )
  );

create policy "property_cost_inputs: managers update" on public.property_cost_inputs
  for update to authenticated
  using (
    org_id = (select private.current_org_id())
    and (select private.is_org_manager())
    and (
      (select private.is_org_admin())
      or property_id in (select private.managed_property_ids())
    )
  )
  with check (
    org_id = (select private.current_org_id())
    and (select private.is_org_manager())
    and (
      (select private.is_org_admin())
      or property_id in (select private.managed_property_ids())
    )
  );

create policy "property_cost_inputs: managers delete" on public.property_cost_inputs
  for delete to authenticated
  using (
    org_id = (select private.current_org_id())
    and (select private.is_org_manager())
    and (
      (select private.is_org_admin())
      or property_id in (select private.managed_property_ids())
    )
  );

create policy "property_hoa_documents: public published" on public.property_hoa_documents
  for select to anon, authenticated
  using (
    exists (
      select 1 from public.properties p
      where p.id = property_id and p.listing_status = 'published'
    )
  );

create policy "property_hoa_documents: managed read" on public.property_hoa_documents
  for select to authenticated
  using (
    org_id = (select private.current_org_id())
    and (select private.is_org_manager())
    and (
      (select private.is_org_admin())
      or property_id in (select private.managed_property_ids())
    )
  );

create policy "property_hoa_documents: tenant reads own property" on public.property_hoa_documents
  for select to authenticated
  using (
    property_id in (
      select u.property_id from public.units u
      where u.id in (select private.my_unit_ids())
    )
  );

create policy "property_hoa_documents: managers insert" on public.property_hoa_documents
  for insert to authenticated
  with check (
    org_id = (select private.current_org_id())
    and (select private.is_org_manager())
    and (
      (select private.is_org_admin())
      or property_id in (select private.managed_property_ids())
    )
  );

create policy "property_hoa_documents: managers delete" on public.property_hoa_documents
  for delete to authenticated
  using (
    org_id = (select private.current_org_id())
    and (select private.is_org_manager())
    and (
      (select private.is_org_admin())
      or property_id in (select private.managed_property_ids())
    )
    and created_by is not distinct from (select auth.uid())
      or (select private.is_org_admin())
  );

-- Fix operator precedence on the delete policy (AND binds tighter than OR). Recreate it clearly.
drop policy "property_hoa_documents: managers delete" on public.property_hoa_documents;
create policy "property_hoa_documents: managers delete" on public.property_hoa_documents
  for delete to authenticated
  using (
    org_id = (select private.current_org_id())
    and (select private.is_org_manager())
    and (
      (select private.is_org_admin())
      or property_id in (select private.managed_property_ids())
    )
  );

-- Storage: managers write under their organization folder; downloads go through a signed URL issued by the app.
create policy "cost-neighborhood: managers insert" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'cost-neighborhood'
    and (storage.foldername(name))[1] = (select private.current_org_id())::text
    and (select private.is_org_manager())
  );

create policy "cost-neighborhood: managers update" on storage.objects for update to authenticated
  using (
    bucket_id = 'cost-neighborhood'
    and (storage.foldername(name))[1] = (select private.current_org_id())::text
    and (select private.is_org_manager())
  )
  with check (
    bucket_id = 'cost-neighborhood'
    and (storage.foldername(name))[1] = (select private.current_org_id())::text
    and (select private.is_org_manager())
  );

create policy "cost-neighborhood: managers delete" on storage.objects for delete to authenticated
  using (
    bucket_id = 'cost-neighborhood'
    and (storage.foldername(name))[1] = (select private.current_org_id())::text
    and (select private.is_org_manager())
  );

--------------------------------------------------------------------------------
-- Grants
--------------------------------------------------------------------------------
grant select on public.property_tax_state_rules, public.county_levy_rates,
  public.insurance_premium_averages, public.utility_average_costs to anon, authenticated;
grant select on public.property_cost_inputs, public.property_hoa_documents to anon;
grant select, insert, update, delete on public.property_cost_inputs to authenticated;
grant select, insert, delete on public.property_hoa_documents to authenticated;
grant all on public.property_tax_state_rules, public.county_levy_rates,
  public.insurance_premium_averages, public.utility_average_costs,
  public.property_cost_inputs, public.property_hoa_documents to service_role;
grant all on private.costmap_cache to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;

create trigger property_cost_inputs_zz_audit after insert or update or delete on public.property_cost_inputs
  for each row execute function private.audit_row();
create trigger property_hoa_documents_zz_audit after insert or update or delete on public.property_hoa_documents
  for each row execute function private.audit_row();

--------------------------------------------------------------------------------
-- Official seed data (cited figures only)
--------------------------------------------------------------------------------
insert into public.property_tax_state_rules
  (state, name, sale_resets_assessment, reassessment_cycle, residential_assessment_ratio,
   homestead_cap_note, year1_vs_reassessment_method, citation, source_name, source_url, source_as_of, notes)
values
  ('MO', 'Missouri', false, 'odd_year_january_1', 0.1900,
   'Missouri does not use a California-style acquisition-value cap. Article X (Hancock Amendment) can cause levy rollbacks after reassessment, so a higher assessed value does not automatically produce a proportional tax increase.',
   'A sale does not reset assessed value. New assessed values are determined as of January 1 of each odd-numbered year and carry through the following even year, except for new construction or improvements (RSMo 137.115; 12 CSR 30-3.001). A recorded sale is evidence of market value at the next reassessment, not an automatic reset. If the purchase closes in an even year, the first possible reassessment is the next odd year (year 2). If it closes in an odd year, the current cycle already applies through the following even year, so the first reassessment is the next odd year (year 3). A physical inspection is required before the assessor may increase subclass (1) (residential) assessed value by more than 15% since the last assessment, excluding new construction (RSMo 137.115.10). Year-2 or first-reassessment tax using purchase price × 19% × a levy rate is an estimate only; the assessor may not set value equal to the sale price, and the levy may change.',
   'RSMo § 137.115; 12 CSR 30-3.001; Mo. Const. art. X',
   'Missouri Revisor of Statutes; Missouri Secretary of State, Code of State Regulations',
   'https://www.revisor.mo.gov/main/OneSection.aspx?section=137.115',
   '2026-11-30',
   'Residential real property is assessed at 19% of true value in money, agricultural at 12%, commercial at 32% (RSMo 137.115.5).'),
  ('CA', 'California', true, 'change_in_ownership_base_year', 1.0000,
   'After a change in ownership, assessed value is the purchase price (base-year value). Subsequent annual increases are limited to the inflation factor, not to exceed 2% (Proposition 13; Cal. Const. art. XIII A; Rev. & Tax. Code § 51). The cap does not transfer to a new owner.',
   'A change in ownership resets the base-year value to the purchase price. A mid-year sale typically produces a supplemental assessment (Rev. & Tax. Code §§ 75–75.80) in addition to the regular roll, which may still reflect the seller’s lower taxable value for part of year 1. Year-2 (and later) taxes are based on the new base-year value, plus the annual inflation factor. The year-1 vs year-2 escrow jump can only be projected when the seller’s current assessed value or current tax is entered; it is an estimate until the assessor issues the supplemental and enrolled bills.',
   'Cal. Const. art. XIII A; Cal. Rev. & Tax. Code §§ 51, 75–75.80, 110.1',
   'California Constitution; California Revenue and Taxation Code',
   'https://leginfo.legislature.ca.gov/faces/codes_displaySection.xhtml?lawCode=CONS&sectionNum=XIII%20A',
   '2026-11-30',
   'Proposition 13 is an acquisition-value system. Do not apply the Missouri odd-year cycle here.'),
  ('FL', 'Florida', true, 'just_value_on_transfer', 1.0000,
   'Save Our Homes (homestead) caps annual assessment increases at 3% or CPI, whichever is lower, only after the new owner’s homestead is granted (Fla. Const. art. VII, § 4(d); Fla. Stat. § 193.155). Non-homestead real property has a 10% cap (Fla. Stat. § 193.1554). Neither cap transfers automatically to a purchaser; assessed value is reset to just value on change of ownership.',
   'A sale resets assessed value to just value. Year-1 tax may still include a portion of the prior assessment depending on the closing date and when the new just value is enrolled. Year-2 typically reflects the post-sale just value, minus any homestead exemption the new owner has successfully filed. The jump can only be projected when the current (seller) assessed value or tax is entered, and it is an estimate. Homestead must be applied for by the new owner; it is not assumed.',
   'Fla. Const. art. VII, § 4(d); Fla. Stat. §§ 193.155, 193.1554',
   'Florida Constitution; Florida Statutes',
   'https://www.flsenate.gov/Laws/Constitution#A7S04',
   '2026-11-30',
   'Do not apply a seller’s Save Our Homes cap to a buyer.'),
  ('TX', 'Texas', false, 'annual_market_appraisal', 1.0000,
   'A homestead appraisal cap of 10% per year applies only after the residence homestead exemption is in place for the owner (Tex. Tax Code § 23.23). The cap does not transfer to a purchaser.',
   'Texas appraises property annually at market value (Tex. Tax Code § 23.01). A sale does not by itself rewrite the current tax year mid-year, but the recorded price is evidence for the next appraisal. The homestead cap, if any, belongs to the qualifying owner and does not automatically limit the purchaser’s first full appraisal. Projected post-purchase tax uses the purchase price as estimated market value only when a levy rate or current tax is available, and is labeled an estimate.',
   'Tex. Tax Code §§ 23.01, 23.23',
   'Texas Tax Code',
   'https://statutes.capitol.texas.gov/Docs/TX/htm/TX.23.htm',
   '2026-11-30',
   'Local exemption amounts (homestead, over-65, etc.) are not applied unless the user supplies a current tax bill.'),
  ('IL', 'Illinois', false, 'county_cycle', 0.3333,
   'Illinois does not use an acquisition-value cap. Most counties assess at 33 1/3% of fair cash value (35 ILCS 200/9-145); Cook County uses classification. Reassessment frequency is set by county (Cook County is generally triennial).',
   'A sale does not automatically reset assessed value mid-cycle statewide. The sale is evidence of fair cash value at the next assessment. Projected tax using purchase price × the statutory ratio × a known levy is an estimate only, and only when a levy or current tax bill is supplied. Cook County classification is not modeled here; show “not available” for a Cook estimate unless the current tax bill is entered.',
   '35 ILCS 200/9-145',
   'Illinois Compiled Statutes',
   'https://www.ilga.gov/legislation/ilcs/ilcs4.asp?DocName=0035020009HArt%2E+9+Div%2E+2&ActID=177&ChapterID=4&SeqStart=20100000&SeqEnd=24600000',
   '2026-11-30',
   'Modeled only at a high level. Prefer a current tax bill for year-1 figures.');

insert into public.county_levy_rates
  (state, county_name, county_fips, tax_year, jurisdiction_name, levy_type, property_class,
   rate_per_100, is_complete_bill_rate, source_name, source_url, source_as_of, notes)
values
  ('MO', 'St. Louis City', '29510', 2025, 'City of St. Louis (citywide total)', 'total', 'residential',
   8.1867, true,
   'City of St. Louis Office of the Assessor, Tax rates 2025 (per $100 of assessed value)',
   'https://www.stlouis-mo.gov/government/departments/assessor/documents/upload/2025-tax-rates.pdf',
   '2025-10-16',
   'Official citywide residential total published by the Assessor. Special business district rates are published in a separate 2025 PDF and are not included unless the parcel is identified in that district. The 2026 and 2027 rates may change, and Hancock rollbacks can affect the levy after reassessment.'),
  ('MO', 'St. Louis City', '29510', 2025, 'City of St. Louis (citywide total)', 'total', 'commercial',
   9.7522, true,
   'City of St. Louis Office of the Assessor, Tax rates 2025 (per $100 of assessed value)',
   'https://www.stlouis-mo.gov/government/departments/assessor/documents/upload/2025-tax-rates.pdf',
   '2025-10-16',
   'Includes the Merchants & Manufacturers Inventory Replacement Tax of $1.64 per $100 on commercial property, as shown on the official 2025 rate sheet.'),
  ('MO', 'St. Louis City', '29510', 2025, 'City of St. Louis (citywide total)', 'total', 'agricultural',
   8.1122, true,
   'City of St. Louis Office of the Assessor, Tax rates 2025 (per $100 of assessed value)',
   'https://www.stlouis-mo.gov/government/departments/assessor/documents/upload/2025-tax-rates.pdf',
   '2025-10-16',
   'Official citywide agricultural and personal property total on the 2025 rate sheet.'),
  ('MO', 'St. Louis County', '29189', 2025, 'St. Louis County (rates vary by taxing district)', 'county', 'residential',
   0, false,
   'St. Louis County Collector of Revenue, Tax Rates Summary / current tax rate book',
   'https://stlouiscountymo.gov/st-louis-county-departments/revenue/collector-of-revenue/tax-rates-summary/',
   '2026-11-30',
   'No single countywide total rate is published that applies to every parcel. The tax bill is the sum of county, school, municipal, fire and other district levies, which vary by tax code. Do not invent a blended rate. Use the parcel''s current tax bill or the official rate book for that tax code. The rate_per_100 value in this row is a placeholder zero and is_complete_bill_rate is false; the calculator must not use this row as a levy.'),
  ('MO', 'St. Charles County', '29183', 2025, 'St. Charles County (rates vary by taxing district)', 'county', 'residential',
   0, false,
   'St. Charles County Collector of Revenue',
   'https://www.sccmo.org/261/Collector-of-Revenue',
   '2026-11-30',
   'No single countywide total rate is published that applies to every parcel. Use the parcel''s current tax bill or the Collector''s official tax chart for that district. The rate_per_100 value in this row is a placeholder zero and is_complete_bill_rate is false; the calculator must not use this row as a levy.');

insert into public.insurance_premium_averages
  (state, policy_form, data_year, average_annual_premium_cents, source_name, source_url, source_as_of, notes)
values
  ('MO', 'HO-3', 2023, 158900,
   'NAIC, Dwelling Fire, Homeowners Owner-Occupied, and Homeowners Tenant and Condominium/Cooperative Unit Owner’s Insurance Report: Data for 2023, Table 4, Missouri, Total row, HO-3 column',
   'https://content.naic.org/sites/default/files/publication-hmr-zu-homeowners-report.pdf',
   '2026-01-01',
   'Statewide average premium (premiums divided by exposures), not a quote for a specific house or climate zone. A user-entered quote always overrides this figure. NAIC notes that average premium is an imperfect measure of price because of differences in coverage, deductibles and risk.'),
  ('MO', 'HO-4', 2023, 17300,
   'NAIC, same report, Table 5, Missouri, Total row, HO-4 (tenants) column',
   'https://content.naic.org/sites/default/files/publication-hmr-zu-homeowners-report.pdf',
   '2026-01-01',
   'Statewide average tenant (HO-4) premium for 2023. Not a quote. A user-entered quote always overrides this figure.');

insert into public.utility_average_costs
  (country, state, utility_type, data_year, average_monthly_cents, average_monthly_consumption, consumption_unit,
   average_price, price_unit, source_name, source_url, source_file_url, source_as_of, cadence, notes)
values
  ('US', 'CT', 'electric', 2024, 19966, 694.5707, 'kWh', 28.745463, 'cents/kWh',
    'U.S. Energy Information Administration, Electric Sales, Revenue, and Average Price, Table 5A (2024, released 2025-10-07)',
    'https://www.eia.gov/electricity/sales_revenue_price/',
    'https://www.eia.gov/electricity/sales_revenue_price/xls/table_5A.xlsx',
    '2025-10-07', 'annual',
    'State-wide residential average monthly bill, not a property-specific history. Computed by EIA from Forms EIA-861, EIA-861S and EIA-861U. Local utility rates and usage will differ.'),
  ('US', 'ME', 'electric', 2024, 13360, 550.0750, 'kWh', 24.286709, 'cents/kWh',
    'U.S. Energy Information Administration, Electric Sales, Revenue, and Average Price, Table 5A (2024, released 2025-10-07)',
    'https://www.eia.gov/electricity/sales_revenue_price/',
    'https://www.eia.gov/electricity/sales_revenue_price/xls/table_5A.xlsx',
    '2025-10-07', 'annual',
    'State-wide residential average monthly bill, not a property-specific history. Computed by EIA from Forms EIA-861, EIA-861S and EIA-861U. Local utility rates and usage will differ.'),
  ('US', 'MA', 'electric', 2024, 16720, 569.6813, 'kWh', 29.349701, 'cents/kWh',
    'U.S. Energy Information Administration, Electric Sales, Revenue, and Average Price, Table 5A (2024, released 2025-10-07)',
    'https://www.eia.gov/electricity/sales_revenue_price/',
    'https://www.eia.gov/electricity/sales_revenue_price/xls/table_5A.xlsx',
    '2025-10-07', 'annual',
    'State-wide residential average monthly bill, not a property-specific history. Computed by EIA from Forms EIA-861, EIA-861S and EIA-861U. Local utility rates and usage will differ.'),
  ('US', 'NH', 'electric', 2024, 14487, 618.9835, 'kWh', 23.404467, 'cents/kWh',
    'U.S. Energy Information Administration, Electric Sales, Revenue, and Average Price, Table 5A (2024, released 2025-10-07)',
    'https://www.eia.gov/electricity/sales_revenue_price/',
    'https://www.eia.gov/electricity/sales_revenue_price/xls/table_5A.xlsx',
    '2025-10-07', 'annual',
    'State-wide residential average monthly bill, not a property-specific history. Computed by EIA from Forms EIA-861, EIA-861S and EIA-861U. Local utility rates and usage will differ.'),
  ('US', 'RI', 'electric', 2024, 16240, 566.8721, 'kWh', 28.649071, 'cents/kWh',
    'U.S. Energy Information Administration, Electric Sales, Revenue, and Average Price, Table 5A (2024, released 2025-10-07)',
    'https://www.eia.gov/electricity/sales_revenue_price/',
    'https://www.eia.gov/electricity/sales_revenue_price/xls/table_5A.xlsx',
    '2025-10-07', 'annual',
    'State-wide residential average monthly bill, not a property-specific history. Computed by EIA from Forms EIA-861, EIA-861S and EIA-861U. Local utility rates and usage will differ.'),
  ('US', 'VT', 'electric', 2024, 12566, 573.6704, 'kWh', 21.903774, 'cents/kWh',
    'U.S. Energy Information Administration, Electric Sales, Revenue, and Average Price, Table 5A (2024, released 2025-10-07)',
    'https://www.eia.gov/electricity/sales_revenue_price/',
    'https://www.eia.gov/electricity/sales_revenue_price/xls/table_5A.xlsx',
    '2025-10-07', 'annual',
    'State-wide residential average monthly bill, not a property-specific history. Computed by EIA from Forms EIA-861, EIA-861S and EIA-861U. Local utility rates and usage will differ.'),
  ('US', 'NJ', 'electric', 2024, 12813, 662.3804, 'kWh', 19.343644, 'cents/kWh',
    'U.S. Energy Information Administration, Electric Sales, Revenue, and Average Price, Table 5A (2024, released 2025-10-07)',
    'https://www.eia.gov/electricity/sales_revenue_price/',
    'https://www.eia.gov/electricity/sales_revenue_price/xls/table_5A.xlsx',
    '2025-10-07', 'annual',
    'State-wide residential average monthly bill, not a property-specific history. Computed by EIA from Forms EIA-861, EIA-861S and EIA-861U. Local utility rates and usage will differ.'),
  ('US', 'NY', 'electric', 2024, 13953, 571.1580, 'kWh', 24.429702, 'cents/kWh',
    'U.S. Energy Information Administration, Electric Sales, Revenue, and Average Price, Table 5A (2024, released 2025-10-07)',
    'https://www.eia.gov/electricity/sales_revenue_price/',
    'https://www.eia.gov/electricity/sales_revenue_price/xls/table_5A.xlsx',
    '2025-10-07', 'annual',
    'State-wide residential average monthly bill, not a property-specific history. Computed by EIA from Forms EIA-861, EIA-861S and EIA-861U. Local utility rates and usage will differ.'),
  ('US', 'PA', 'electric', 2024, 14517, 817.1737, 'kWh', 17.765152, 'cents/kWh',
    'U.S. Energy Information Administration, Electric Sales, Revenue, and Average Price, Table 5A (2024, released 2025-10-07)',
    'https://www.eia.gov/electricity/sales_revenue_price/',
    'https://www.eia.gov/electricity/sales_revenue_price/xls/table_5A.xlsx',
    '2025-10-07', 'annual',
    'State-wide residential average monthly bill, not a property-specific history. Computed by EIA from Forms EIA-861, EIA-861S and EIA-861U. Local utility rates and usage will differ.'),
  ('US', 'IL', 'electric', 2024, 10999, 693.1063, 'kWh', 15.869375, 'cents/kWh',
    'U.S. Energy Information Administration, Electric Sales, Revenue, and Average Price, Table 5A (2024, released 2025-10-07)',
    'https://www.eia.gov/electricity/sales_revenue_price/',
    'https://www.eia.gov/electricity/sales_revenue_price/xls/table_5A.xlsx',
    '2025-10-07', 'annual',
    'State-wide residential average monthly bill, not a property-specific history. Computed by EIA from Forms EIA-861, EIA-861S and EIA-861U. Local utility rates and usage will differ.'),
  ('US', 'IN', 'electric', 2024, 13306, 901.1318, 'kWh', 14.765731, 'cents/kWh',
    'U.S. Energy Information Administration, Electric Sales, Revenue, and Average Price, Table 5A (2024, released 2025-10-07)',
    'https://www.eia.gov/electricity/sales_revenue_price/',
    'https://www.eia.gov/electricity/sales_revenue_price/xls/table_5A.xlsx',
    '2025-10-07', 'annual',
    'State-wide residential average monthly bill, not a property-specific history. Computed by EIA from Forms EIA-861, EIA-861S and EIA-861U. Local utility rates and usage will differ.'),
  ('US', 'MI', 'electric', 2024, 11931, 618.2132, 'kWh', 19.298901, 'cents/kWh',
    'U.S. Energy Information Administration, Electric Sales, Revenue, and Average Price, Table 5A (2024, released 2025-10-07)',
    'https://www.eia.gov/electricity/sales_revenue_price/',
    'https://www.eia.gov/electricity/sales_revenue_price/xls/table_5A.xlsx',
    '2025-10-07', 'annual',
    'State-wide residential average monthly bill, not a property-specific history. Computed by EIA from Forms EIA-861, EIA-861S and EIA-861U. Local utility rates and usage will differ.'),
  ('US', 'OH', 'electric', 2024, 13516, 845.5410, 'kWh', 15.985153, 'cents/kWh',
    'U.S. Energy Information Administration, Electric Sales, Revenue, and Average Price, Table 5A (2024, released 2025-10-07)',
    'https://www.eia.gov/electricity/sales_revenue_price/',
    'https://www.eia.gov/electricity/sales_revenue_price/xls/table_5A.xlsx',
    '2025-10-07', 'annual',
    'State-wide residential average monthly bill, not a property-specific history. Computed by EIA from Forms EIA-861, EIA-861S and EIA-861U. Local utility rates and usage will differ.'),
  ('US', 'WI', 'electric', 2024, 11087, 645.1458, 'kWh', 17.184541, 'cents/kWh',
    'U.S. Energy Information Administration, Electric Sales, Revenue, and Average Price, Table 5A (2024, released 2025-10-07)',
    'https://www.eia.gov/electricity/sales_revenue_price/',
    'https://www.eia.gov/electricity/sales_revenue_price/xls/table_5A.xlsx',
    '2025-10-07', 'annual',
    'State-wide residential average monthly bill, not a property-specific history. Computed by EIA from Forms EIA-861, EIA-861S and EIA-861U. Local utility rates and usage will differ.'),
  ('US', 'IA', 'electric', 2024, 11154, 832.2215, 'kWh', 13.402410, 'cents/kWh',
    'U.S. Energy Information Administration, Electric Sales, Revenue, and Average Price, Table 5A (2024, released 2025-10-07)',
    'https://www.eia.gov/electricity/sales_revenue_price/',
    'https://www.eia.gov/electricity/sales_revenue_price/xls/table_5A.xlsx',
    '2025-10-07', 'annual',
    'State-wide residential average monthly bill, not a property-specific history. Computed by EIA from Forms EIA-861, EIA-861S and EIA-861U. Local utility rates and usage will differ.'),
  ('US', 'KS', 'electric', 2024, 12390, 875.6638, 'kWh', 14.149460, 'cents/kWh',
    'U.S. Energy Information Administration, Electric Sales, Revenue, and Average Price, Table 5A (2024, released 2025-10-07)',
    'https://www.eia.gov/electricity/sales_revenue_price/',
    'https://www.eia.gov/electricity/sales_revenue_price/xls/table_5A.xlsx',
    '2025-10-07', 'annual',
    'State-wide residential average monthly bill, not a property-specific history. Computed by EIA from Forms EIA-861, EIA-861S and EIA-861U. Local utility rates and usage will differ.'),
  ('US', 'MN', 'electric', 2024, 11006, 712.2956, 'kWh', 15.451173, 'cents/kWh',
    'U.S. Energy Information Administration, Electric Sales, Revenue, and Average Price, Table 5A (2024, released 2025-10-07)',
    'https://www.eia.gov/electricity/sales_revenue_price/',
    'https://www.eia.gov/electricity/sales_revenue_price/xls/table_5A.xlsx',
    '2025-10-07', 'annual',
    'State-wide residential average monthly bill, not a property-specific history. Computed by EIA from Forms EIA-861, EIA-861S and EIA-861U. Local utility rates and usage will differ.'),
  ('US', 'MO', 'electric', 2024, 12918, 1000.5660, 'kWh', 12.911136, 'cents/kWh',
    'U.S. Energy Information Administration, Electric Sales, Revenue, and Average Price, Table 5A (2024, released 2025-10-07)',
    'https://www.eia.gov/electricity/sales_revenue_price/',
    'https://www.eia.gov/electricity/sales_revenue_price/xls/table_5A.xlsx',
    '2025-10-07', 'annual',
    'State-wide residential average monthly bill, not a property-specific history. Computed by EIA from Forms EIA-861, EIA-861S and EIA-861U. Local utility rates and usage will differ.'),
  ('US', 'NE', 'electric', 2024, 11028, 956.3767, 'kWh', 11.530737, 'cents/kWh',
    'U.S. Energy Information Administration, Electric Sales, Revenue, and Average Price, Table 5A (2024, released 2025-10-07)',
    'https://www.eia.gov/electricity/sales_revenue_price/',
    'https://www.eia.gov/electricity/sales_revenue_price/xls/table_5A.xlsx',
    '2025-10-07', 'annual',
    'State-wide residential average monthly bill, not a property-specific history. Computed by EIA from Forms EIA-861, EIA-861S and EIA-861U. Local utility rates and usage will differ.'),
  ('US', 'ND', 'electric', 2024, 11838, 1028.6311, 'kWh', 11.508334, 'cents/kWh',
    'U.S. Energy Information Administration, Electric Sales, Revenue, and Average Price, Table 5A (2024, released 2025-10-07)',
    'https://www.eia.gov/electricity/sales_revenue_price/',
    'https://www.eia.gov/electricity/sales_revenue_price/xls/table_5A.xlsx',
    '2025-10-07', 'annual',
    'State-wide residential average monthly bill, not a property-specific history. Computed by EIA from Forms EIA-861, EIA-861S and EIA-861U. Local utility rates and usage will differ.'),
  ('US', 'SD', 'electric', 2024, 12781, 993.7514, 'kWh', 12.861325, 'cents/kWh',
    'U.S. Energy Information Administration, Electric Sales, Revenue, and Average Price, Table 5A (2024, released 2025-10-07)',
    'https://www.eia.gov/electricity/sales_revenue_price/',
    'https://www.eia.gov/electricity/sales_revenue_price/xls/table_5A.xlsx',
    '2025-10-07', 'annual',
    'State-wide residential average monthly bill, not a property-specific history. Computed by EIA from Forms EIA-861, EIA-861S and EIA-861U. Local utility rates and usage will differ.'),
  ('US', 'DE', 'electric', 2024, 15087, 910.6699, 'kWh', 16.566854, 'cents/kWh',
    'U.S. Energy Information Administration, Electric Sales, Revenue, and Average Price, Table 5A (2024, released 2025-10-07)',
    'https://www.eia.gov/electricity/sales_revenue_price/',
    'https://www.eia.gov/electricity/sales_revenue_price/xls/table_5A.xlsx',
    '2025-10-07', 'annual',
    'State-wide residential average monthly bill, not a property-specific history. Computed by EIA from Forms EIA-861, EIA-861S and EIA-861U. Local utility rates and usage will differ.'),
  ('US', 'DC', 'electric', 2024, 11323, 639.3660, 'kWh', 17.709519, 'cents/kWh',
    'U.S. Energy Information Administration, Electric Sales, Revenue, and Average Price, Table 5A (2024, released 2025-10-07)',
    'https://www.eia.gov/electricity/sales_revenue_price/',
    'https://www.eia.gov/electricity/sales_revenue_price/xls/table_5A.xlsx',
    '2025-10-07', 'annual',
    'State-wide residential average monthly bill, not a property-specific history. Computed by EIA from Forms EIA-861, EIA-861S and EIA-861U. Local utility rates and usage will differ.'),
  ('US', 'FL', 'electric', 2024, 15609, 1104.1350, 'kWh', 14.136787, 'cents/kWh',
    'U.S. Energy Information Administration, Electric Sales, Revenue, and Average Price, Table 5A (2024, released 2025-10-07)',
    'https://www.eia.gov/electricity/sales_revenue_price/',
    'https://www.eia.gov/electricity/sales_revenue_price/xls/table_5A.xlsx',
    '2025-10-07', 'annual',
    'State-wide residential average monthly bill, not a property-specific history. Computed by EIA from Forms EIA-861, EIA-861S and EIA-861U. Local utility rates and usage will differ.'),
  ('US', 'GA', 'electric', 2024, 15125, 1074.0134, 'kWh', 14.082517, 'cents/kWh',
    'U.S. Energy Information Administration, Electric Sales, Revenue, and Average Price, Table 5A (2024, released 2025-10-07)',
    'https://www.eia.gov/electricity/sales_revenue_price/',
    'https://www.eia.gov/electricity/sales_revenue_price/xls/table_5A.xlsx',
    '2025-10-07', 'annual',
    'State-wide residential average monthly bill, not a property-specific history. Computed by EIA from Forms EIA-861, EIA-861S and EIA-861U. Local utility rates and usage will differ.'),
  ('US', 'MD', 'electric', 2024, 16587, 928.8373, 'kWh', 17.857924, 'cents/kWh',
    'U.S. Energy Information Administration, Electric Sales, Revenue, and Average Price, Table 5A (2024, released 2025-10-07)',
    'https://www.eia.gov/electricity/sales_revenue_price/',
    'https://www.eia.gov/electricity/sales_revenue_price/xls/table_5A.xlsx',
    '2025-10-07', 'annual',
    'State-wide residential average monthly bill, not a property-specific history. Computed by EIA from Forms EIA-861, EIA-861S and EIA-861U. Local utility rates and usage will differ.'),
  ('US', 'NC', 'electric', 2024, 14350, 1015.3223, 'kWh', 14.133317, 'cents/kWh',
    'U.S. Energy Information Administration, Electric Sales, Revenue, and Average Price, Table 5A (2024, released 2025-10-07)',
    'https://www.eia.gov/electricity/sales_revenue_price/',
    'https://www.eia.gov/electricity/sales_revenue_price/xls/table_5A.xlsx',
    '2025-10-07', 'annual',
    'State-wide residential average monthly bill, not a property-specific history. Computed by EIA from Forms EIA-861, EIA-861S and EIA-861U. Local utility rates and usage will differ.'),
  ('US', 'SC', 'electric', 2024, 14951, 1050.4229, 'kWh', 14.233052, 'cents/kWh',
    'U.S. Energy Information Administration, Electric Sales, Revenue, and Average Price, Table 5A (2024, released 2025-10-07)',
    'https://www.eia.gov/electricity/sales_revenue_price/',
    'https://www.eia.gov/electricity/sales_revenue_price/xls/table_5A.xlsx',
    '2025-10-07', 'annual',
    'State-wide residential average monthly bill, not a property-specific history. Computed by EIA from Forms EIA-861, EIA-861S and EIA-861U. Local utility rates and usage will differ.'),
  ('US', 'VA', 'electric', 2024, 14877, 1032.3587, 'kWh', 14.410483, 'cents/kWh',
    'U.S. Energy Information Administration, Electric Sales, Revenue, and Average Price, Table 5A (2024, released 2025-10-07)',
    'https://www.eia.gov/electricity/sales_revenue_price/',
    'https://www.eia.gov/electricity/sales_revenue_price/xls/table_5A.xlsx',
    '2025-10-07', 'annual',
    'State-wide residential average monthly bill, not a property-specific history. Computed by EIA from Forms EIA-861, EIA-861S and EIA-861U. Local utility rates and usage will differ.'),
  ('US', 'WV', 'electric', 2024, 15476, 1026.6441, 'kWh', 15.073903, 'cents/kWh',
    'U.S. Energy Information Administration, Electric Sales, Revenue, and Average Price, Table 5A (2024, released 2025-10-07)',
    'https://www.eia.gov/electricity/sales_revenue_price/',
    'https://www.eia.gov/electricity/sales_revenue_price/xls/table_5A.xlsx',
    '2025-10-07', 'annual',
    'State-wide residential average monthly bill, not a property-specific history. Computed by EIA from Forms EIA-861, EIA-861S and EIA-861U. Local utility rates and usage will differ.'),
  ('US', 'AL', 'electric', 2024, 17350, 1143.1996, 'kWh', 15.176898, 'cents/kWh',
    'U.S. Energy Information Administration, Electric Sales, Revenue, and Average Price, Table 5A (2024, released 2025-10-07)',
    'https://www.eia.gov/electricity/sales_revenue_price/',
    'https://www.eia.gov/electricity/sales_revenue_price/xls/table_5A.xlsx',
    '2025-10-07', 'annual',
    'State-wide residential average monthly bill, not a property-specific history. Computed by EIA from Forms EIA-861, EIA-861S and EIA-861U. Local utility rates and usage will differ.'),
  ('US', 'KY', 'electric', 2024, 13381, 1046.5017, 'kWh', 12.785958, 'cents/kWh',
    'U.S. Energy Information Administration, Electric Sales, Revenue, and Average Price, Table 5A (2024, released 2025-10-07)',
    'https://www.eia.gov/electricity/sales_revenue_price/',
    'https://www.eia.gov/electricity/sales_revenue_price/xls/table_5A.xlsx',
    '2025-10-07', 'annual',
    'State-wide residential average monthly bill, not a property-specific history. Computed by EIA from Forms EIA-861, EIA-861S and EIA-861U. Local utility rates and usage will differ.'),
  ('US', 'MS', 'electric', 2024, 15483, 1155.8977, 'kWh', 13.394398, 'cents/kWh',
    'U.S. Energy Information Administration, Electric Sales, Revenue, and Average Price, Table 5A (2024, released 2025-10-07)',
    'https://www.eia.gov/electricity/sales_revenue_price/',
    'https://www.eia.gov/electricity/sales_revenue_price/xls/table_5A.xlsx',
    '2025-10-07', 'annual',
    'State-wide residential average monthly bill, not a property-specific history. Computed by EIA from Forms EIA-861, EIA-861S and EIA-861U. Local utility rates and usage will differ.'),
  ('US', 'TN', 'electric', 2024, 14332, 1153.5607, 'kWh', 12.423933, 'cents/kWh',
    'U.S. Energy Information Administration, Electric Sales, Revenue, and Average Price, Table 5A (2024, released 2025-10-07)',
    'https://www.eia.gov/electricity/sales_revenue_price/',
    'https://www.eia.gov/electricity/sales_revenue_price/xls/table_5A.xlsx',
    '2025-10-07', 'annual',
    'State-wide residential average monthly bill, not a property-specific history. Computed by EIA from Forms EIA-861, EIA-861S and EIA-861U. Local utility rates and usage will differ.'),
  ('US', 'AR', 'electric', 2024, 12913, 1048.3718, 'kWh', 12.317615, 'cents/kWh',
    'U.S. Energy Information Administration, Electric Sales, Revenue, and Average Price, Table 5A (2024, released 2025-10-07)',
    'https://www.eia.gov/electricity/sales_revenue_price/',
    'https://www.eia.gov/electricity/sales_revenue_price/xls/table_5A.xlsx',
    '2025-10-07', 'annual',
    'State-wide residential average monthly bill, not a property-specific history. Computed by EIA from Forms EIA-861, EIA-861S and EIA-861U. Local utility rates and usage will differ.'),
  ('US', 'LA', 'electric', 2024, 14096, 1201.8357, 'kWh', 11.728914, 'cents/kWh',
    'U.S. Energy Information Administration, Electric Sales, Revenue, and Average Price, Table 5A (2024, released 2025-10-07)',
    'https://www.eia.gov/electricity/sales_revenue_price/',
    'https://www.eia.gov/electricity/sales_revenue_price/xls/table_5A.xlsx',
    '2025-10-07', 'annual',
    'State-wide residential average monthly bill, not a property-specific history. Computed by EIA from Forms EIA-861, EIA-861S and EIA-861U. Local utility rates and usage will differ.'),
  ('US', 'OK', 'electric', 2024, 13205, 1079.0596, 'kWh', 12.237098, 'cents/kWh',
    'U.S. Energy Information Administration, Electric Sales, Revenue, and Average Price, Table 5A (2024, released 2025-10-07)',
    'https://www.eia.gov/electricity/sales_revenue_price/',
    'https://www.eia.gov/electricity/sales_revenue_price/xls/table_5A.xlsx',
    '2025-10-07', 'annual',
    'State-wide residential average monthly bill, not a property-specific history. Computed by EIA from Forms EIA-861, EIA-861S and EIA-861U. Local utility rates and usage will differ.'),
  ('US', 'TX', 'electric', 2024, 16372, 1096.1478, 'kWh', 14.936178, 'cents/kWh',
    'U.S. Energy Information Administration, Electric Sales, Revenue, and Average Price, Table 5A (2024, released 2025-10-07)',
    'https://www.eia.gov/electricity/sales_revenue_price/',
    'https://www.eia.gov/electricity/sales_revenue_price/xls/table_5A.xlsx',
    '2025-10-07', 'annual',
    'State-wide residential average monthly bill, not a property-specific history. Computed by EIA from Forms EIA-861, EIA-861S and EIA-861U. Local utility rates and usage will differ.'),
  ('US', 'AZ', 'electric', 2024, 16024, 1074.9169, 'kWh', 14.906750, 'cents/kWh',
    'U.S. Energy Information Administration, Electric Sales, Revenue, and Average Price, Table 5A (2024, released 2025-10-07)',
    'https://www.eia.gov/electricity/sales_revenue_price/',
    'https://www.eia.gov/electricity/sales_revenue_price/xls/table_5A.xlsx',
    '2025-10-07', 'annual',
    'State-wide residential average monthly bill, not a property-specific history. Computed by EIA from Forms EIA-861, EIA-861S and EIA-861U. Local utility rates and usage will differ.'),
  ('US', 'CO', 'electric', 2024, 10057, 674.2200, 'kWh', 14.916859, 'cents/kWh',
    'U.S. Energy Information Administration, Electric Sales, Revenue, and Average Price, Table 5A (2024, released 2025-10-07)',
    'https://www.eia.gov/electricity/sales_revenue_price/',
    'https://www.eia.gov/electricity/sales_revenue_price/xls/table_5A.xlsx',
    '2025-10-07', 'annual',
    'State-wide residential average monthly bill, not a property-specific history. Computed by EIA from Forms EIA-861, EIA-861S and EIA-861U. Local utility rates and usage will differ.'),
  ('US', 'ID', 'electric', 2024, 10873, 943.8049, 'kWh', 11.520110, 'cents/kWh',
    'U.S. Energy Information Administration, Electric Sales, Revenue, and Average Price, Table 5A (2024, released 2025-10-07)',
    'https://www.eia.gov/electricity/sales_revenue_price/',
    'https://www.eia.gov/electricity/sales_revenue_price/xls/table_5A.xlsx',
    '2025-10-07', 'annual',
    'State-wide residential average monthly bill, not a property-specific history. Computed by EIA from Forms EIA-861, EIA-861S and EIA-861U. Local utility rates and usage will differ.'),
  ('US', 'MT', 'electric', 2024, 10791, 852.1579, 'kWh', 12.662786, 'cents/kWh',
    'U.S. Energy Information Administration, Electric Sales, Revenue, and Average Price, Table 5A (2024, released 2025-10-07)',
    'https://www.eia.gov/electricity/sales_revenue_price/',
    'https://www.eia.gov/electricity/sales_revenue_price/xls/table_5A.xlsx',
    '2025-10-07', 'annual',
    'State-wide residential average monthly bill, not a property-specific history. Computed by EIA from Forms EIA-861, EIA-861S and EIA-861U. Local utility rates and usage will differ.'),
  ('US', 'NV', 'electric', 2024, 13939, 929.5113, 'kWh', 14.995608, 'cents/kWh',
    'U.S. Energy Information Administration, Electric Sales, Revenue, and Average Price, Table 5A (2024, released 2025-10-07)',
    'https://www.eia.gov/electricity/sales_revenue_price/',
    'https://www.eia.gov/electricity/sales_revenue_price/xls/table_5A.xlsx',
    '2025-10-07', 'annual',
    'State-wide residential average monthly bill, not a property-specific history. Computed by EIA from Forms EIA-861, EIA-861S and EIA-861U. Local utility rates and usage will differ.'),
  ('US', 'NM', 'electric', 2024, 9288, 654.1000, 'kWh', 14.198920, 'cents/kWh',
    'U.S. Energy Information Administration, Electric Sales, Revenue, and Average Price, Table 5A (2024, released 2025-10-07)',
    'https://www.eia.gov/electricity/sales_revenue_price/',
    'https://www.eia.gov/electricity/sales_revenue_price/xls/table_5A.xlsx',
    '2025-10-07', 'annual',
    'State-wide residential average monthly bill, not a property-specific history. Computed by EIA from Forms EIA-861, EIA-861S and EIA-861U. Local utility rates and usage will differ.'),
  ('US', 'UT', 'electric', 2024, 9457, 774.1908, 'kWh', 12.215056, 'cents/kWh',
    'U.S. Energy Information Administration, Electric Sales, Revenue, and Average Price, Table 5A (2024, released 2025-10-07)',
    'https://www.eia.gov/electricity/sales_revenue_price/',
    'https://www.eia.gov/electricity/sales_revenue_price/xls/table_5A.xlsx',
    '2025-10-07', 'annual',
    'State-wide residential average monthly bill, not a property-specific history. Computed by EIA from Forms EIA-861, EIA-861S and EIA-861U. Local utility rates and usage will differ.'),
  ('US', 'WY', 'electric', 2024, 10765, 863.3828, 'kWh', 12.467923, 'cents/kWh',
    'U.S. Energy Information Administration, Electric Sales, Revenue, and Average Price, Table 5A (2024, released 2025-10-07)',
    'https://www.eia.gov/electricity/sales_revenue_price/',
    'https://www.eia.gov/electricity/sales_revenue_price/xls/table_5A.xlsx',
    '2025-10-07', 'annual',
    'State-wide residential average monthly bill, not a property-specific history. Computed by EIA from Forms EIA-861, EIA-861S and EIA-861U. Local utility rates and usage will differ.'),
  ('US', 'CA', 'electric', 2024, 16086, 503.2089, 'kWh', 31.966832, 'cents/kWh',
    'U.S. Energy Information Administration, Electric Sales, Revenue, and Average Price, Table 5A (2024, released 2025-10-07)',
    'https://www.eia.gov/electricity/sales_revenue_price/',
    'https://www.eia.gov/electricity/sales_revenue_price/xls/table_5A.xlsx',
    '2025-10-07', 'annual',
    'State-wide residential average monthly bill, not a property-specific history. Computed by EIA from Forms EIA-861, EIA-861S and EIA-861U. Local utility rates and usage will differ.'),
  ('US', 'OR', 'electric', 2024, 12962, 881.8531, 'kWh', 14.698463, 'cents/kWh',
    'U.S. Energy Information Administration, Electric Sales, Revenue, and Average Price, Table 5A (2024, released 2025-10-07)',
    'https://www.eia.gov/electricity/sales_revenue_price/',
    'https://www.eia.gov/electricity/sales_revenue_price/xls/table_5A.xlsx',
    '2025-10-07', 'annual',
    'State-wide residential average monthly bill, not a property-specific history. Computed by EIA from Forms EIA-861, EIA-861S and EIA-861U. Local utility rates and usage will differ.'),
  ('US', 'WA', 'electric', 2024, 11368, 955.4521, 'kWh', 11.898243, 'cents/kWh',
    'U.S. Energy Information Administration, Electric Sales, Revenue, and Average Price, Table 5A (2024, released 2025-10-07)',
    'https://www.eia.gov/electricity/sales_revenue_price/',
    'https://www.eia.gov/electricity/sales_revenue_price/xls/table_5A.xlsx',
    '2025-10-07', 'annual',
    'State-wide residential average monthly bill, not a property-specific history. Computed by EIA from Forms EIA-861, EIA-861S and EIA-861U. Local utility rates and usage will differ.'),
  ('US', 'AK', 'electric', 2024, 14354, 578.2548, 'kWh', 24.822249, 'cents/kWh',
    'U.S. Energy Information Administration, Electric Sales, Revenue, and Average Price, Table 5A (2024, released 2025-10-07)',
    'https://www.eia.gov/electricity/sales_revenue_price/',
    'https://www.eia.gov/electricity/sales_revenue_price/xls/table_5A.xlsx',
    '2025-10-07', 'annual',
    'State-wide residential average monthly bill, not a property-specific history. Computed by EIA from Forms EIA-861, EIA-861S and EIA-861U. Local utility rates and usage will differ.'),
  ('US', 'HI', 'electric', 2024, 21212, 494.8717, 'kWh', 42.863934, 'cents/kWh',
    'U.S. Energy Information Administration, Electric Sales, Revenue, and Average Price, Table 5A (2024, released 2025-10-07)',
    'https://www.eia.gov/electricity/sales_revenue_price/',
    'https://www.eia.gov/electricity/sales_revenue_price/xls/table_5A.xlsx',
    '2025-10-07', 'annual',
    'State-wide residential average monthly bill, not a property-specific history. Computed by EIA from Forms EIA-861, EIA-861S and EIA-861U. Local utility rates and usage will differ.');

-- Sample-only rows so a demo listing can render the calculator and layers without calling live services.
-- Every sample payload is tagged is_sample and must be labeled "sample" in the UI. These figures are
-- illustrative, not measurements of a real property.
insert into private.costmap_cache (cache_key, source, payload, source_url, source_name, fetched_at, expires_at, is_sample)
values (
  'sample:stl-central-west-end',
  'sample',
  jsonb_build_object(
    'is_sample', true,
    'label', 'Sample data for demo rendering only. Not a real property lookup.',
    'address', jsonb_build_object('street', 'Sample listing, Central West End', 'city', 'St. Louis', 'state', 'MO', 'zipcode', '63108'),
    'coordinates', jsonb_build_object('lat', 38.6443, 'lng', -90.2615, 'is_sample', true)
  ),
  null,
  'Timeless Carat sample payload (is_sample)',
  now(),
  now() + interval '10 years',
  true
);
