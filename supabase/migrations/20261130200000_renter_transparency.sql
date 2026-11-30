-- Renter transparency & protection (next PR). Not applied to the remote project in this change.
-- Scorecards, itemized listing fees / move-in costs, deposit ledger, and private lease-scan results.
-- Forced RLS, (select auth.uid()), org ABAC, no PUBLIC execute, pinned search_path.

create table public.data_sources (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (char_length(code) between 1 and 80 and code ~ '^[a-z0-9_]+$'),
  name text not null check (char_length(name) between 1 and 200),
  jurisdiction text not null check (char_length(jurisdiction) between 1 and 120),
  kind text not null check (kind in ('code_violation', 'eviction_filing', 'eviction_geographic', 'other')),
  homepage_url text not null check (char_length(homepage_url) between 8 and 500 and homepage_url ~ '^https://'),
  access_url text check (access_url is null or (char_length(access_url) between 8 and 500 and access_url ~ '^https://')),
  documentation_url text check (documentation_url is null or (char_length(documentation_url) between 8 and 500 and documentation_url ~ '^https://')),
  access_mode text not null check (access_mode in ('live_api', 'bulk_download', 'csv_import', 'no_bulk_api')),
  live_fetch_verified boolean not null default false,
  last_verified_on date,
  verification_notes text check (verification_notes is null or char_length(verification_notes) <= 4000),
  is_enabled boolean not null default false,
  config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.management_entities (
  id uuid primary key default gen_random_uuid(),
  legal_name text not null check (char_length(legal_name) between 1 and 200),
  dba text check (dba is null or char_length(dba) between 1 and 200),
  entity_type text not null default 'llc' check (entity_type in ('llc', 'corporation', 'partnership', 'sole_proprietor', 'trust', 'property_manager', 'other')),
  formation_state text check (formation_state is null or formation_state ~ '^[A-Z]{2}$'),
  sos_file_number text check (sos_file_number is null or char_length(sos_file_number) between 1 and 80),
  mailing_street text check (mailing_street is null or char_length(mailing_street) <= 200),
  mailing_city text check (mailing_city is null or char_length(mailing_city) <= 80),
  mailing_state text check (mailing_state is null or mailing_state ~ '^[A-Z]{2}$'),
  mailing_zip text check (mailing_zip is null or char_length(mailing_zip) <= 16),
  claimed_org_id uuid references public.organizations (id) on delete set null,
  notes text check (notes is null or char_length(notes) <= 2000),
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index management_entities_name_idx on public.management_entities (lower(legal_name));
create index management_entities_org_idx on public.management_entities (claimed_org_id);

create table public.entity_aliases (
  id bigint generated always as identity primary key,
  entity_id uuid not null references public.management_entities (id) on delete cascade,
  alias text not null check (char_length(alias) between 1 and 200),
  alias_kind text not null default 'legal_name' check (alias_kind in ('legal_name', 'dba', 'former_name', 'owner_name', 'abbreviation', 'other')),
  notes text check (notes is null or char_length(notes) <= 500),
  is_sample boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index entity_aliases_unique on public.entity_aliases (entity_id, lower(alias), alias_kind);

create table public.entity_property_links (
  id bigint generated always as identity primary key,
  entity_id uuid not null references public.management_entities (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  org_id uuid not null references public.organizations (id) on delete cascade,
  match_status text not null default 'proposed' check (match_status in ('proposed', 'in_review', 'confirmed', 'rejected', 'disputed')),
  match_method text not null check (match_method in ('manual', 'owner_name', 'address', 'parcel', 'import', 'sample_seed')),
  confidence numeric(4, 3) check (confidence is null or (confidence >= 0 and confidence <= 1)),
  evidence text check (evidence is null or char_length(evidence) <= 4000),
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (entity_id, property_id)
);
create index entity_property_links_property_idx on public.entity_property_links (property_id, match_status);
create index entity_property_links_entity_idx on public.entity_property_links (entity_id, match_status);

create table public.public_record_imports (
  id uuid primary key default gen_random_uuid(),
  source_id uuid not null references public.data_sources (id) on delete restrict,
  org_id uuid references public.organizations (id) on delete set null,
  imported_by uuid references public.profiles (id) on delete set null,
  status text not null default 'running' check (status in ('running', 'completed', 'failed')),
  record_count integer not null default 0 check (record_count >= 0),
  source_url text check (source_url is null or (char_length(source_url) between 8 and 500 and source_url ~ '^https://')),
  retrieved_at timestamptz,
  content_sha256 text check (content_sha256 is null or content_sha256 ~ '^[0-9a-f]{64}$'),
  notes text check (notes is null or char_length(notes) <= 2000),
  error_message text check (error_message is null or char_length(error_message) <= 1000),
  is_sample boolean not null default false,
  started_at timestamptz not null default now(),
  finished_at timestamptz
);

create table public.code_violations (
  id bigint generated always as identity primary key,
  source_id uuid not null references public.data_sources (id) on delete restrict,
  import_id uuid references public.public_record_imports (id) on delete set null,
  entity_id uuid references public.management_entities (id) on delete set null,
  property_id uuid references public.properties (id) on delete set null,
  external_id text not null check (char_length(external_id) between 1 and 120),
  parcel_id text check (parcel_id is null or char_length(parcel_id) <= 80),
  address text check (address is null or char_length(address) <= 300),
  city text check (city is null or char_length(city) <= 80),
  state text check (state is null or state ~ '^[A-Z]{2}$'),
  postal_code text check (postal_code is null or char_length(postal_code) <= 16),
  owner_name_as_filed text check (owner_name_as_filed is null or char_length(owner_name_as_filed) <= 200),
  violation_type text check (violation_type is null or char_length(violation_type) <= 200),
  violation_item text check (violation_item is null or char_length(violation_item) <= 200),
  severity text check (severity is null or char_length(severity) <= 80),
  status text check (status is null or char_length(status) <= 80),
  inspected_on date,
  resolved_on date,
  source_url text check (source_url is null or (char_length(source_url) between 8 and 500 and source_url ~ '^https://')),
  raw jsonb not null default '{}'::jsonb,
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (source_id, external_id)
);
create index code_violations_entity_idx on public.code_violations (entity_id, inspected_on desc);
create index code_violations_property_idx on public.code_violations (property_id);
create index code_violations_owner_idx on public.code_violations (lower(owner_name_as_filed));

create table public.eviction_filings (
  id bigint generated always as identity primary key,
  source_id uuid not null references public.data_sources (id) on delete restrict,
  import_id uuid references public.public_record_imports (id) on delete set null,
  entity_id uuid references public.management_entities (id) on delete set null,
  property_id uuid references public.properties (id) on delete set null,
  -- Tract/ZIP aggregates (e.g. Eviction Lab) must never be attributed to a landlord or LLC.
  geographic_only boolean not null default false,
  geography_level text check (geography_level is null or geography_level in ('tract', 'zip', 'city', 'county')),
  geography_code text check (geography_code is null or char_length(geography_code) <= 80),
  external_id text not null check (char_length(external_id) between 1 and 120),
  case_number text check (case_number is null or char_length(case_number) <= 80),
  court text check (court is null or char_length(court) <= 200),
  filing_type text check (filing_type is null or char_length(filing_type) <= 120),
  plaintiff_name_as_filed text check (plaintiff_name_as_filed is null or char_length(plaintiff_name_as_filed) <= 200),
  filing_date date,
  disposition text check (disposition is null or char_length(disposition) <= 120),
  address text check (address is null or char_length(address) <= 300),
  source_url text check (source_url is null or (char_length(source_url) between 8 and 500 and source_url ~ '^https://')),
  raw jsonb not null default '{}'::jsonb,
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (source_id, external_id),
  check (not geographic_only or entity_id is null),
  check (not geographic_only or property_id is null)
);
create index eviction_filings_entity_idx on public.eviction_filings (entity_id, filing_date desc) where not geographic_only;
create index eviction_filings_geo_idx on public.eviction_filings (geography_level, geography_code) where geographic_only;

create table public.scorecard_metrics (
  id bigint generated always as identity primary key,
  entity_id uuid not null references public.management_entities (id) on delete cascade,
  metric_key text not null check (metric_key in ('code_violations', 'eviction_filings', 'maintenance_response', 'deposit_return')),
  window_start date not null,
  window_end date not null,
  as_of date not null,
  status text not null check (status in ('ok', 'no_data', 'insufficient')),
  value_numeric numeric,
  value_label text check (value_label is null or char_length(value_label) <= 200),
  unit text check (unit is null or char_length(unit) <= 40),
  sample_size integer not null default 0 check (sample_size >= 0),
  methodology text not null check (char_length(methodology) between 1 and 2000),
  provenance jsonb not null default '{}'::jsonb,
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (entity_id, metric_key, window_start, window_end),
  check (window_end >= window_start)
);
create index scorecard_metrics_entity_idx on public.scorecard_metrics (entity_id, metric_key);

create table public.scorecard_disputes (
  id bigint generated always as identity primary key,
  entity_id uuid not null references public.management_entities (id) on delete cascade,
  metric_id bigint references public.scorecard_metrics (id) on delete set null,
  org_id uuid references public.organizations (id) on delete set null,
  filed_by uuid not null references public.profiles (id) on delete cascade,
  claim text not null check (char_length(claim) between 1 and 4000),
  status text not null default 'open' check (status in ('open', 'responded', 'withdrawn', 'resolved')),
  response text check (response is null or char_length(response) <= 4000),
  responded_by uuid references public.profiles (id) on delete set null,
  responded_at timestamptz,
  is_public_response boolean not null default false,
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index scorecard_disputes_entity_idx on public.scorecard_disputes (entity_id, status);

create table public.listing_fees (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid references public.properties (id) on delete cascade,
  unit_id bigint references public.units (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  category text not null check (category in ('monthly_mandatory', 'monthly_conditional', 'one_time')),
  amount_cents integer not null check (amount_cents >= 0),
  refundable boolean not null default false,
  refund_policy text check (refund_policy is null or char_length(refund_policy) <= 1000),
  required boolean not null default true,
  applies_when text check (applies_when is null or char_length(applies_when) <= 500),
  sort_order integer not null default 0,
  is_active boolean not null default true,
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index listing_fees_property_idx on public.listing_fees (property_id, is_active, sort_order);
create index listing_fees_org_idx on public.listing_fees (org_id, is_active);

create table public.deposit_ledger (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations (id) on delete cascade,
  lease_id bigint not null references public.leases (id) on delete cascade,
  tenant_id bigint references public.tenants (id) on delete set null,
  property_id uuid references public.properties (id) on delete set null,
  unit_id bigint references public.units (id) on delete set null,
  kind text not null check (kind in ('collected', 'returned', 'withheld', 'interest', 'other')),
  amount_cents integer not null check (amount_cents >= 0),
  occurred_on date not null,
  notes text check (notes is null or char_length(notes) <= 1000),
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles (id) on delete set null
);
create index deposit_ledger_lease_idx on public.deposit_ledger (lease_id, occurred_on);
create index deposit_ledger_org_idx on public.deposit_ledger (org_id, occurred_on);
create index deposit_ledger_property_idx on public.deposit_ledger (property_id);

create table public.lease_scans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  org_id uuid references public.organizations (id) on delete set null,
  property_id uuid references public.properties (id) on delete set null,
  title text not null check (char_length(title) between 1 and 200),
  file_name text not null check (char_length(file_name) between 1 and 200),
  mime_type text not null check (mime_type in (
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  )),
  size_bytes integer not null check (size_bytes > 0 and size_bytes <= 26214400),
  sha256 text check (sha256 is null or sha256 ~ '^[0-9a-f]{64}$'),
  storage_path text not null check (char_length(storage_path) between 1 and 500),
  extracted_text text,
  status text not null default 'uploaded' check (status in ('uploaded', 'extracted', 'scanned', 'failed')),
  rules_version text check (rules_version is null or char_length(rules_version) <= 40),
  llm_used boolean not null default false,
  error_message text check (error_message is null or char_length(error_message) <= 500),
  disclaimer_accepted_at timestamptz,
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index lease_scans_user_idx on public.lease_scans (user_id, created_at desc);

create table public.lease_scan_flags (
  id bigint generated always as identity primary key,
  scan_id uuid not null references public.lease_scans (id) on delete cascade,
  rule_id text not null check (char_length(rule_id) between 1 and 80),
  severity text not null check (severity in ('high', 'medium', 'low', 'info')),
  title text not null check (char_length(title) between 1 and 200),
  explanation text not null check (char_length(explanation) between 1 and 4000),
  excerpt text check (excerpt is null or char_length(excerpt) <= 2000),
  clause_citation text check (clause_citation is null or char_length(clause_citation) <= 200),
  source text not null default 'rules' check (source in ('rules', 'llm')),
  char_start integer check (char_start is null or char_start >= 0),
  char_end integer check (char_end is null or char_end >= 0),
  created_at timestamptz not null default now()
);
create index lease_scan_flags_scan_idx on public.lease_scan_flags (scan_id, severity);

-------------------------------------------------------------------------------
-- Triggers: updated_at, org stamp, link integrity, audit
-------------------------------------------------------------------------------
create trigger data_sources_updated_at before update on public.data_sources
  for each row execute function private.set_updated_at();
create trigger management_entities_updated_at before update on public.management_entities
  for each row execute function private.set_updated_at();
create trigger entity_property_links_updated_at before update on public.entity_property_links
  for each row execute function private.set_updated_at();
create trigger code_violations_updated_at before update on public.code_violations
  for each row execute function private.set_updated_at();
create trigger eviction_filings_updated_at before update on public.eviction_filings
  for each row execute function private.set_updated_at();
create trigger scorecard_metrics_updated_at before update on public.scorecard_metrics
  for each row execute function private.set_updated_at();
create trigger scorecard_disputes_updated_at before update on public.scorecard_disputes
  for each row execute function private.set_updated_at();
create trigger listing_fees_updated_at before update on public.listing_fees
  for each row execute function private.set_updated_at();
create trigger lease_scans_updated_at before update on public.lease_scans
  for each row execute function private.set_updated_at();

create or replace function private.stamp_transparency_org()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid;
begin
  if tg_op = 'UPDATE' and new.org_id is distinct from old.org_id then
    raise exception 'org_id cannot change' using errcode = '42501';
  end if;
  if tg_table_name = 'listing_fees' then
    if new.property_id is not null then
      select p.org_id into v_org from public.properties p where p.id = new.property_id;
      if v_org is null then raise exception 'Property not found' using errcode = '42501'; end if;
    end if;
    if new.unit_id is not null then
      if not exists (select 1 from public.units u where u.id = new.unit_id
                     and (new.property_id is null or u.property_id = new.property_id)
                     and (v_org is null or u.org_id = v_org)) then
        raise exception 'Unit does not belong to this property' using errcode = '42501';
      end if;
      if v_org is null then
        select u.org_id into v_org from public.units u where u.id = new.unit_id;
      end if;
    end if;
    v_org := coalesce(v_org, private.current_org_id(),
      case when coalesce(current_setting('role', true), 'none') in ('service_role', 'none') then new.org_id end);
    if new.org_id is not null and v_org is not null and new.org_id is distinct from v_org then
      raise exception 'Record does not belong to your organization' using errcode = '42501';
    end if;
    new.org_id := v_org;
  elsif tg_table_name = 'deposit_ledger' then
    select l.org_id, l.tenant_id, u.property_id, l.unit_id
      into v_org, new.tenant_id, new.property_id, new.unit_id
    from public.leases l
    join public.units u on u.id = l.unit_id
    where l.id = new.lease_id;
    if v_org is null then raise exception 'Lease not found' using errcode = '42501'; end if;
    if new.org_id is not null and new.org_id is distinct from v_org then
      raise exception 'Record does not belong to your organization' using errcode = '42501';
    end if;
    new.org_id := v_org;
  elsif tg_table_name = 'entity_property_links' then
    select p.org_id into v_org from public.properties p where p.id = new.property_id;
    if v_org is null then raise exception 'Property not found' using errcode = '42501'; end if;
    if new.org_id is not null and new.org_id is distinct from v_org then
      raise exception 'Record does not belong to your organization' using errcode = '42501';
    end if;
    new.org_id := v_org;
  elsif tg_table_name = 'public_record_imports' then
    if new.org_id is null then
      new.org_id := private.current_org_id();
    end if;
  elsif tg_table_name = 'scorecard_disputes' then
    if new.org_id is null then
      new.org_id := private.current_org_id();
    end if;
  end if;
  return new;
end;
$$;

create trigger listing_fees_00_stamp before insert or update on public.listing_fees
  for each row execute function private.stamp_transparency_org();
create trigger deposit_ledger_00_stamp before insert or update on public.deposit_ledger
  for each row execute function private.stamp_transparency_org();
create trigger entity_property_links_00_stamp before insert or update on public.entity_property_links
  for each row execute function private.stamp_transparency_org();
create trigger public_record_imports_00_stamp before insert or update on public.public_record_imports
  for each row execute function private.stamp_transparency_org();
create trigger scorecard_disputes_00_stamp before insert or update on public.scorecard_disputes
  for each row execute function private.stamp_transparency_org();

create or replace function private.protect_lease_scan()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.user_id is distinct from (select auth.uid())
       and coalesce(current_setting('role', true), 'none') <> 'service_role' then
      raise exception 'Lease scans can only be created for your own account' using errcode = '42501';
    end if;
    new.user_id := coalesce(new.user_id, (select auth.uid()));
  elsif tg_op = 'UPDATE' then
    if new.user_id is distinct from old.user_id or new.storage_path is distinct from old.storage_path then
      raise exception 'Lease scan owner and storage path cannot change' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

create trigger lease_scans_00_protect before insert or update on public.lease_scans
  for each row execute function private.protect_lease_scan();

do $$
declare t text;
begin
  foreach t in array array[
    'data_sources', 'management_entities', 'entity_aliases', 'entity_property_links',
    'public_record_imports', 'code_violations', 'eviction_filings', 'scorecard_metrics',
    'scorecard_disputes', 'listing_fees', 'deposit_ledger', 'lease_scans', 'lease_scan_flags'
  ]
  loop
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function private.audit_row()',
      t || '_zz_audit', t);
  end loop;
end $$;

-------------------------------------------------------------------------------
-- Helpers (no PUBLIC execute)
-------------------------------------------------------------------------------
create or replace function private.can_manage_property(p_property_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.properties p
    where p.id = p_property_id
      and p.org_id = (select private.current_org_id())
      and (select private.is_org_manager())
      and (p.owner = (select auth.uid()) or p.id in (select private.managed_property_ids()))
  );
$$;

create or replace function private.can_claim_entity(p_entity_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.management_entities e
    where e.id = p_entity_id
      and (select private.is_org_manager())
      and (
        e.claimed_org_id is not distinct from (select private.current_org_id())
        or (
          e.claimed_org_id is null
          and exists (
            select 1 from public.entity_property_links l
            where l.entity_id = e.id
              and l.match_status = 'confirmed'
              and l.org_id = (select private.current_org_id())
          )
        )
      )
  );
$$;

-- Aggregates only. Does not return tenant, address or ticket detail.
create or replace function private.refresh_entity_metrics(p_entity_id uuid, p_window_days integer default 365)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_end date := current_date;
  v_start date := current_date - make_interval(days => greatest(coalesce(p_window_days, 365), 30));
  v_sample boolean;
  v_count integer;
  v_median numeric;
  v_pct numeric;
  v_days numeric;
  v_prov jsonb;
begin
  if not exists (select 1 from public.management_entities e where e.id = p_entity_id) then
    return;
  end if;
  select e.is_sample into v_sample from public.management_entities e where e.id = p_entity_id;

  -- Code violations (imported public records linked to this entity).
  select count(*) into v_count
  from public.code_violations v
  where v.entity_id = p_entity_id
    and (v.inspected_on is null or v.inspected_on between v_start and v_end);
  v_prov := jsonb_build_object(
    'computed_at', now(),
    'source', 'code_violations.entity_id',
    'window_days', greatest(coalesce(p_window_days, 365), 30)
  );
  insert into public.scorecard_metrics as m (
    entity_id, metric_key, window_start, window_end, as_of, status,
    value_numeric, value_label, unit, sample_size, methodology, provenance, is_sample
  ) values (
    p_entity_id, 'code_violations', v_start, v_end, v_end,
    case when v_count > 0 then 'ok' else 'no_data' end,
    case when v_count > 0 then v_count end,
    case when v_count > 0 then v_count::text || ' recorded violation(s)' else 'No data' end,
    case when v_count > 0 then 'count' end,
    v_count,
    'Count of imported municipal inspection or code-violation records attributed to this entity in the window. Attribution uses only confirmed or explicitly seeded entity links. Absence of records is shown as no data, not a zero rate.',
    v_prov, v_sample
  )
  on conflict (entity_id, metric_key, window_start, window_end) do update set
    as_of = excluded.as_of, status = excluded.status, value_numeric = excluded.value_numeric,
    value_label = excluded.value_label, unit = excluded.unit, sample_size = excluded.sample_size,
    methodology = excluded.methodology, provenance = excluded.provenance, is_sample = excluded.is_sample,
    updated_at = now();

  -- Eviction filings: case-level records only. Geographic aggregates are never counted here.
  select count(*) into v_count
  from public.eviction_filings f
  where f.entity_id = p_entity_id
    and not f.geographic_only
    and (f.filing_date is null or f.filing_date between v_start and v_end);
  insert into public.scorecard_metrics as m (
    entity_id, metric_key, window_start, window_end, as_of, status,
    value_numeric, value_label, unit, sample_size, methodology, provenance, is_sample
  ) values (
    p_entity_id, 'eviction_filings', v_start, v_end, v_end,
    case when v_count > 0 then 'ok' else 'no_data' end,
    case when v_count > 0 then v_count end,
    case when v_count > 0 then v_count::text || ' case-level filing(s)' else 'No data' end,
    case when v_count > 0 then 'count' end,
    v_count,
    'Count of imported case-level court filings attributed to this entity. Tract- or ZIP-level statistics are never assigned to a landlord or LLC. If no case-level source is available, the metric is no data.',
    jsonb_build_object('computed_at', now(), 'source', 'eviction_filings.entity_id', 'excludes', 'geographic_only'),
    v_sample
  )
  on conflict (entity_id, metric_key, window_start, window_end) do update set
    as_of = excluded.as_of, status = excluded.status, value_numeric = excluded.value_numeric,
    value_label = excluded.value_label, unit = excluded.unit, sample_size = excluded.sample_size,
    methodology = excluded.methodology, provenance = excluded.provenance, is_sample = excluded.is_sample,
    updated_at = now();

  -- Maintenance response: median hours from ticket open to completion, confirmed-linked properties only.
  select count(*), percentile_cont(0.5) within group (order by extract(epoch from (w.completed_at - w.created_at)) / 3600.0)
    into v_count, v_median
  from public.work_orders w
  join public.units u on u.id = w.unit_id
  join public.entity_property_links l on l.property_id = u.property_id and l.entity_id = p_entity_id and l.match_status = 'confirmed'
  where w.status = 'completed'
    and w.completed_at is not null
    and w.created_at::date between v_start and v_end;
  insert into public.scorecard_metrics as m (
    entity_id, metric_key, window_start, window_end, as_of, status,
    value_numeric, value_label, unit, sample_size, methodology, provenance, is_sample
  ) values (
    p_entity_id, 'maintenance_response', v_start, v_end, v_end,
    case when v_count >= 3 then 'ok' when v_count > 0 then 'insufficient' else 'no_data' end,
    case when v_count > 0 then round(v_median, 1) end,
    case
      when v_count >= 3 then round(v_median, 1)::text || ' hours (median to completion)'
      when v_count > 0 then 'Insufficient data (' || v_count::text || ' completed ticket(s))'
      else 'No data'
    end,
    case when v_count > 0 then 'hours' end,
    v_count,
    'Median hours from work-order creation to completed_at, for completed tickets on properties with a confirmed entity link. Fewer than three completed tickets is marked insufficient. In-app tickets only; no estimated values.',
    jsonb_build_object('computed_at', now(), 'source', 'work_orders.completed_at', 'min_sample_for_ok', 3),
    v_sample
  )
  on conflict (entity_id, metric_key, window_start, window_end) do update set
    as_of = excluded.as_of, status = excluded.status, value_numeric = excluded.value_numeric,
    value_label = excluded.value_label, unit = excluded.unit, sample_size = excluded.sample_size,
    methodology = excluded.methodology, provenance = excluded.provenance, is_sample = excluded.is_sample,
    updated_at = now();

  -- Deposit returns: only leases with recorded return/withhold events on confirmed-linked properties.
  select count(*),
         avg(case when l.deposit_cents > 0 then least(ret.returned_cents::numeric / l.deposit_cents, 1) end),
         percentile_cont(0.5) within group (order by (ret.returned_on - l.end_date))
    into v_count, v_pct, v_days
  from public.leases l
  join public.units u on u.id = l.unit_id
  join public.entity_property_links link on link.property_id = u.property_id and link.entity_id = p_entity_id and link.match_status = 'confirmed'
  join lateral (
    select max(d.occurred_on) filter (where d.kind in ('returned', 'withheld')) as returned_on,
           coalesce(sum(d.amount_cents) filter (where d.kind = 'returned'), 0) as returned_cents
    from public.deposit_ledger d
    where d.lease_id = l.id
  ) ret on ret.returned_on is not null
  where l.deposit_cents > 0;
  insert into public.scorecard_metrics as m (
    entity_id, metric_key, window_start, window_end, as_of, status,
    value_numeric, value_label, unit, sample_size, methodology, provenance, is_sample
  ) values (
    p_entity_id, 'deposit_return', v_start, v_end, v_end,
    case when v_count >= 3 then 'ok' when v_count > 0 then 'insufficient' else 'no_data' end,
    case when v_count > 0 then round(coalesce(v_pct, 0) * 100, 1) end,
    case
      when v_count >= 3 then round(coalesce(v_pct, 0) * 100, 0)::text || '% of deposit returned (median '
        || coalesce(round(v_days)::text, '?') || ' days after lease end)'
      when v_count > 0 then 'Insufficient data (' || v_count::text || ' recorded return(s))'
      else 'No data'
    end,
    case when v_count > 0 then 'percent' end,
    v_count,
    'Among ended or recorded deposit dispositions on confirmed-linked properties, the average share of the lease deposit amount returned and the median days from lease end_date to the return or withhold event. Leases with no deposit_ledger entry are omitted, not treated as zero.',
    jsonb_build_object('computed_at', now(), 'source', 'deposit_ledger', 'min_sample_for_ok', 3),
    v_sample
  )
  on conflict (entity_id, metric_key, window_start, window_end) do update set
    as_of = excluded.as_of, status = excluded.status, value_numeric = excluded.value_numeric,
    value_label = excluded.value_label, unit = excluded.unit, sample_size = excluded.sample_size,
    methodology = excluded.methodology, provenance = excluded.provenance, is_sample = excluded.is_sample,
    updated_at = now();
end;
$$;

-------------------------------------------------------------------------------
-- RLS
-------------------------------------------------------------------------------
alter table public.data_sources enable row level security;
alter table public.data_sources force row level security;
alter table public.management_entities enable row level security;
alter table public.management_entities force row level security;
alter table public.entity_aliases enable row level security;
alter table public.entity_aliases force row level security;
alter table public.entity_property_links enable row level security;
alter table public.entity_property_links force row level security;
alter table public.public_record_imports enable row level security;
alter table public.public_record_imports force row level security;
alter table public.code_violations enable row level security;
alter table public.code_violations force row level security;
alter table public.eviction_filings enable row level security;
alter table public.eviction_filings force row level security;
alter table public.scorecard_metrics enable row level security;
alter table public.scorecard_metrics force row level security;
alter table public.scorecard_disputes enable row level security;
alter table public.scorecard_disputes force row level security;
alter table public.listing_fees enable row level security;
alter table public.listing_fees force row level security;
alter table public.deposit_ledger enable row level security;
alter table public.deposit_ledger force row level security;
alter table public.lease_scans enable row level security;
alter table public.lease_scans force row level security;
alter table public.lease_scan_flags enable row level security;
alter table public.lease_scan_flags force row level security;

-- Catalog and scorecards are readable by visitors (marketplace transparency).
create policy "data_sources: public read" on public.data_sources for select to anon, authenticated using (true);

create policy "management_entities: public read" on public.management_entities for select to anon, authenticated using (true);
create policy "management_entities: manager insert" on public.management_entities for insert to authenticated
  with check ((select private.is_org_manager()));
create policy "management_entities: claimant update" on public.management_entities for update to authenticated
  using ((select private.can_claim_entity(id)))
  with check ((select private.can_claim_entity(id)));

create policy "entity_aliases: public read" on public.entity_aliases for select to anon, authenticated using (true);
create policy "entity_aliases: claimant write" on public.entity_aliases for insert to authenticated
  with check ((select private.can_claim_entity(entity_id)));
create policy "entity_aliases: claimant delete" on public.entity_aliases for delete to authenticated
  using ((select private.can_claim_entity(entity_id)));

create policy "entity_property_links: public confirmed" on public.entity_property_links for select to anon, authenticated
  using (match_status = 'confirmed');
create policy "entity_property_links: manager read" on public.entity_property_links for select to authenticated
  using (org_id = (select private.current_org_id()) and (select private.is_org_manager()));
create policy "entity_property_links: manager insert" on public.entity_property_links for insert to authenticated
  with check ((select private.can_manage_property(property_id)));
create policy "entity_property_links: manager update" on public.entity_property_links for update to authenticated
  using ((select private.can_manage_property(property_id)))
  with check ((select private.can_manage_property(property_id)));

create policy "public_record_imports: manager read" on public.public_record_imports for select to authenticated
  using (org_id = (select private.current_org_id()) and (select private.is_org_manager()));
create policy "public_record_imports: manager insert" on public.public_record_imports for insert to authenticated
  with check (org_id = (select private.current_org_id()) and (select private.is_org_manager()));
create policy "public_record_imports: manager update" on public.public_record_imports for update to authenticated
  using (org_id = (select private.current_org_id()) and (select private.is_org_manager()))
  with check (org_id = (select private.current_org_id()) and (select private.is_org_manager()));

create policy "code_violations: public read" on public.code_violations for select to anon, authenticated using (true);
create policy "code_violations: manager insert" on public.code_violations for insert to authenticated
  with check ((select private.is_org_manager()));
create policy "code_violations: manager update" on public.code_violations for update to authenticated
  using ((select private.is_org_manager()))
  with check ((select private.is_org_manager()));

create policy "eviction_filings: public read" on public.eviction_filings for select to anon, authenticated using (true);
create policy "eviction_filings: manager insert" on public.eviction_filings for insert to authenticated
  with check ((select private.is_org_manager()) and (not geographic_only or entity_id is null));
create policy "eviction_filings: manager update" on public.eviction_filings for update to authenticated
  using ((select private.is_org_manager()))
  with check ((select private.is_org_manager()) and (not geographic_only or entity_id is null));

create policy "scorecard_metrics: public read" on public.scorecard_metrics for select to anon, authenticated using (true);

create policy "scorecard_disputes: public responses" on public.scorecard_disputes for select to anon, authenticated
  using (is_public_response and status in ('responded', 'resolved') and response is not null);
create policy "scorecard_disputes: filer or claimant read" on public.scorecard_disputes for select to authenticated
  using (filed_by = (select auth.uid()) or (select private.can_claim_entity(entity_id)));
create policy "scorecard_disputes: claimant insert" on public.scorecard_disputes for insert to authenticated
  with check (filed_by = (select auth.uid()) and (select private.can_claim_entity(entity_id)));
create policy "scorecard_disputes: filer or claimant update" on public.scorecard_disputes for update to authenticated
  using (filed_by = (select auth.uid()) or (select private.can_claim_entity(entity_id)))
  with check (filed_by = (select auth.uid()) or (select private.can_claim_entity(entity_id)));

create policy "listing_fees: public published" on public.listing_fees for select to anon, authenticated
  using (
    is_active
    and property_id is not null
    and exists (select 1 from public.properties p where p.id = property_id and p.listing_status = 'published')
  );
create policy "listing_fees: manager read" on public.listing_fees for select to authenticated
  using (org_id = (select private.current_org_id()) and (select private.is_org_manager()));
create policy "listing_fees: manager insert" on public.listing_fees for insert to authenticated
  with check (
    org_id = (select private.current_org_id())
    and (select private.is_org_manager())
    and (property_id is null or (select private.can_manage_property(property_id)))
  );
create policy "listing_fees: manager update" on public.listing_fees for update to authenticated
  using (org_id = (select private.current_org_id()) and (select private.is_org_manager()))
  with check (
    org_id = (select private.current_org_id())
    and (select private.is_org_manager())
    and (property_id is null or (select private.can_manage_property(property_id)))
  );
create policy "listing_fees: manager delete" on public.listing_fees for delete to authenticated
  using (org_id = (select private.current_org_id()) and (select private.is_org_manager()));

create policy "deposit_ledger: manager read" on public.deposit_ledger for select to authenticated
  using (org_id = (select private.current_org_id()) and (select private.is_org_manager()));
create policy "deposit_ledger: tenant read" on public.deposit_ledger for select to authenticated
  using (tenant_id in (select t.id from public.tenants t where t.user_id = (select auth.uid())));
create policy "deposit_ledger: manager insert" on public.deposit_ledger for insert to authenticated
  with check (org_id = (select private.current_org_id()) and (select private.is_org_manager()));
create policy "deposit_ledger: manager update" on public.deposit_ledger for update to authenticated
  using (org_id = (select private.current_org_id()) and (select private.is_org_manager()))
  with check (org_id = (select private.current_org_id()) and (select private.is_org_manager()));

create policy "lease_scans: owner read" on public.lease_scans for select to authenticated
  using (user_id = (select auth.uid()));
create policy "lease_scans: owner insert" on public.lease_scans for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "lease_scans: owner update" on public.lease_scans for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "lease_scans: owner delete" on public.lease_scans for delete to authenticated
  using (user_id = (select auth.uid()));

create policy "lease_scan_flags: owner read" on public.lease_scan_flags for select to authenticated
  using (exists (select 1 from public.lease_scans s where s.id = scan_id and s.user_id = (select auth.uid())));
create policy "lease_scan_flags: owner insert" on public.lease_scan_flags for insert to authenticated
  with check (exists (select 1 from public.lease_scans s where s.id = scan_id and s.user_id = (select auth.uid())));
create policy "lease_scan_flags: owner delete" on public.lease_scan_flags for delete to authenticated
  using (exists (select 1 from public.lease_scans s where s.id = scan_id and s.user_id = (select auth.uid())));

grant select on public.data_sources, public.management_entities, public.entity_aliases,
  public.entity_property_links, public.code_violations, public.eviction_filings,
  public.scorecard_metrics, public.scorecard_disputes, public.listing_fees
  to anon, authenticated;
grant select on public.public_record_imports, public.deposit_ledger, public.lease_scans, public.lease_scan_flags
  to authenticated;
grant insert, update on public.management_entities, public.entity_property_links, public.public_record_imports,
  public.code_violations, public.eviction_filings, public.scorecard_disputes, public.listing_fees,
  public.deposit_ledger, public.lease_scans
  to authenticated;
grant insert, delete on public.entity_aliases, public.lease_scan_flags to authenticated;
grant delete on public.listing_fees, public.lease_scans to authenticated;
grant all on public.data_sources, public.management_entities, public.entity_aliases, public.entity_property_links,
  public.public_record_imports, public.code_violations, public.eviction_filings, public.scorecard_metrics,
  public.scorecard_disputes, public.listing_fees, public.deposit_ledger, public.lease_scans, public.lease_scan_flags
  to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;

revoke all on function private.stamp_transparency_org(), private.protect_lease_scan(),
  private.can_manage_property(uuid), private.can_claim_entity(uuid),
  private.refresh_entity_metrics(uuid, integer)
  from public, anon;
grant execute on function private.can_manage_property(uuid), private.can_claim_entity(uuid),
  private.refresh_entity_metrics(uuid, integer)
  to authenticated, service_role;

-------------------------------------------------------------------------------
-- Storage: private lease-scans bucket. Path: {user_id}/{scan_id}/{filename}
-------------------------------------------------------------------------------
create or replace function private.lease_scan_path_user(name text)
returns uuid language sql immutable set search_path = '' as $$
  select nullif(split_part(name, '/', 1), '')::uuid
$$;

create or replace function private.can_access_lease_scan_path(name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.lease_scan_path_user(name) is not distinct from (select auth.uid())
    and exists (
      select 1 from public.lease_scans s
      where s.user_id = (select auth.uid())
        and (s.storage_path = name or s.id::text = split_part(name, '/', 2))
    );
$$;

revoke all on function private.lease_scan_path_user(text), private.can_access_lease_scan_path(text) from public, anon;
grant execute on function private.can_access_lease_scan_path(text) to authenticated, service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'lease-scans',
  'lease-scans',
  false,
  26214400,
  array[
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ]
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create policy "lease-scans-bucket: read" on storage.objects for select to authenticated
  using (bucket_id = 'lease-scans' and private.can_access_lease_scan_path(name));
create policy "lease-scans-bucket: insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'lease-scans' and private.can_access_lease_scan_path(name));
create policy "lease-scans-bucket: update" on storage.objects for update to authenticated
  using (bucket_id = 'lease-scans' and private.can_access_lease_scan_path(name))
  with check (bucket_id = 'lease-scans' and private.can_access_lease_scan_path(name));
create policy "lease-scans-bucket: delete" on storage.objects for delete to authenticated
  using (bucket_id = 'lease-scans' and private.can_access_lease_scan_path(name));

-------------------------------------------------------------------------------
-- Verified source catalog (real endpoints checked 2026-11-30). Not sample data.
-- Sample entities / records follow, all flagged is_sample.
-------------------------------------------------------------------------------
insert into public.data_sources (
  code, name, jurisdiction, kind, homepage_url, access_url, documentation_url,
  access_mode, live_fetch_verified, last_verified_on, verification_notes, is_enabled, config
) values
(
  'stl_city_existing_structures',
  'City of St. Louis Building Inspections — Existing Structures',
  'City of St. Louis, MO',
  'code_violation',
  'https://www.stlouis-mo.gov/data/datasets/dataset.cfm?id=11',
  'https://www.stlcitypermits.com/API/HCES/GetExistingStructureInspections',
  'https://stlcitypermits.com/system/apitest.aspx',
  'live_api',
  true,
  date '2026-11-30',
  'Verified with an HTTP GET on 2026-11-30 (America/Chicago). The API returned JSON inspection records (InspectionID, ProjectAddress, OwnerName, Violations[], CurrentResult, dates, parcel/handle). Catalog: distribution id 160. Related 90-day reporting API: https://stlcitypermits.com/API/HCES/GetAllInspectionsReporting (distribution id 171, docs https://www.stlcitypermits.com/DataRequest.aspx). Bulk Access/CSV downloads: https://dynamic.stlouis-mo.gov/opendata/downloads.cfm.',
  true,
  '{"method":"GET","format":"json","related_reporting_url":"https://stlcitypermits.com/API/HCES/GetAllInspectionsReporting"}'::jsonb
),
(
  'stl_city_occupancy_inspections',
  'City of St. Louis Occupancy Inspections',
  'City of St. Louis, MO',
  'code_violation',
  'https://www.stlouis-mo.gov/data/datasets/distribution.cfm?id=172',
  'https://www.stlcitypermits.com/API/Occupancy/GetAllInspections',
  'https://stlcitypermits.com/system/apitest.aspx',
  'live_api',
  false,
  date '2026-11-30',
  'The catalog page lists this URL (distribution id 172, “Get all inspections”). The URL was present on the official distribution page on 2026-11-30; a live payload was not separately confirmed in this change. Disabled until an operator confirms a successful fetch.',
  false,
  '{"method":"GET"}'::jsonb
),
(
  'stl_county_code_enforcement_civicdata',
  'St. Louis County Code Enforcement Records from 2012 (CivicData catalog)',
  'St. Louis County, MO',
  'code_violation',
  'https://www.civicdata.com/dataset/test_17592',
  null,
  'https://www.civicdata.com/dataset/?organization=slc-32b78fa5-b110',
  'csv_import',
  false,
  date '2026-11-30',
  'CKAN package_search on 2026-11-30 returned package test_17592 (title “Saint Louis County-St Louis County Code Enforcement Records from 2012”, resource 42f24cdc-2917-4090-912a-f1742103f952). package_show and datastore_search for that id returned HTTP-level “Not found” the same day, so no live fetch is enabled. Operators may attach a working CSV/CKAN URL later or import a file downloaded from the county. County GIS portal (not a verified violations extract): https://data2-stlcogis.opendata.arcgis.com/.',
  false,
  '{}'::jsonb
),
(
  'eviction_lab_ets_st_louis',
  'Eviction Lab Eviction Tracking System — St. Louis (tract-level aggregates)',
  'St. Louis, MO (metro sites in ETS)',
  'eviction_geographic',
  'https://evictionlab.org/eviction-tracking/get-the-data/',
  null,
  'https://evictionlab.org/eviction-tracking/get-the-data/',
  'csv_import',
  false,
  date '2026-11-30',
  'Eviction Lab publishes weekly and monthly CSVs at census-tract or ZIP geography, with a required citation (Eviction Tracking System). This is geographic context only. It is not a landlord- or LLC-level source and must be stored with geographic_only = true and no entity_id.',
  false,
  '{"attribution":"Peter Hepburn et al. Eviction Tracking System. Princeton: Princeton University. www.evictionlab.org","entity_attribution":"forbidden"}'::jsonb
),
(
  'mo_casenet',
  'Missouri Case.net (public case search; no documented bulk API)',
  'Missouri state courts',
  'eviction_filing',
  'https://www.courts.mo.gov/casenet',
  null,
  'https://www.courts.mo.gov/casenet',
  'no_bulk_api',
  false,
  date '2026-11-30',
  'Case.net is a public search interface for Missouri court cases. No documented public bulk or landlord-level API was found on 2026-11-30. This app does not scrape Case.net. Case-level filings may be added only through a documented import (CSV/JSON) that includes source provenance. STL Cases Filings (https://publicgoodness.org/stlcases/) is access-restricted to qualifying nonprofits and academic institutions and is not used automatically.',
  false,
  '{}'::jsonb
);

-- Synthetic sample scorecards, clearly labeled. Not real people, LLCs, or court records.
insert into public.management_entities (
  id, legal_name, dba, entity_type, formation_state, mailing_city, mailing_state, notes, is_sample
) values
(
  '00000000-0000-4000-8000-000000000001',
  'Sample Maple Court Management LLC',
  'Maple Court Residences (sample)',
  'property_manager',
  'MO',
  'St. Louis',
  'MO',
  'Synthetic sample entity for product demonstration. Not a real company.',
  true
),
(
  '00000000-0000-4000-8000-000000000002',
  'Sample Riverbend Holdings LLC',
  'Riverbend Flats (sample)',
  'llc',
  'MO',
  'St. Louis',
  'MO',
  'Synthetic sample entity for product demonstration. Not a real company.',
  true
);

insert into public.entity_aliases (entity_id, alias, alias_kind, notes, is_sample) values
('00000000-0000-4000-8000-000000000001', 'Sample Maple Court Management LLC', 'legal_name', 'Seeded sample alias', true),
('00000000-0000-4000-8000-000000000001', 'Maple Court Residences (sample)', 'dba', 'Seeded sample alias', true),
('00000000-0000-4000-8000-000000000002', 'Sample Riverbend Holdings LLC', 'legal_name', 'Seeded sample alias', true),
('00000000-0000-4000-8000-000000000002', 'RB Holdings Sample', 'abbreviation', 'Seeded sample alias', true);

insert into public.code_violations (
  source_id, entity_id, external_id, address, city, state, postal_code, owner_name_as_filed,
  violation_type, violation_item, severity, status, inspected_on, source_url, raw, is_sample
)
select
  s.id,
  '00000000-0000-4000-8000-000000000002',
  'sample-violation-001',
  '100 Sample Maple Ave (fictional)',
  'St. Louis',
  'MO',
  '63118',
  'Sample Riverbend Holdings LLC',
  'Sample — Exterior maintenance',
  'Sample — Peeling paint on a fictional porch',
  'Minor',
  'Open (sample)',
  date '2026-08-15',
  'https://www.stlouis-mo.gov/data/datasets/dataset.cfm?id=11',
  '{"fictional":true,"note":"Synthetic sample; not an official inspection record"}'::jsonb,
  true
from public.data_sources s
where s.code = 'stl_city_existing_structures';

insert into public.eviction_filings (
  source_id, entity_id, geographic_only, external_id, case_number, court, filing_type,
  plaintiff_name_as_filed, filing_date, disposition, address, source_url, raw, is_sample
)
select
  s.id,
  '00000000-0000-4000-8000-000000000002',
  false,
  'sample-filing-001',
  'SAMPLE-2026-0001',
  'Sample court (fictional)',
  'Rent and possession (sample)',
  'Sample Riverbend Holdings LLC',
  date '2026-05-02',
  'Dismissed (sample)',
  '100 Sample Maple Ave (fictional)',
  'https://www.courts.mo.gov/casenet',
  '{"fictional":true,"note":"Synthetic sample; not a real court filing"}'::jsonb,
  true
from public.data_sources s
where s.code = 'mo_casenet';

insert into public.scorecard_metrics (
  entity_id, metric_key, window_start, window_end, as_of, status,
  value_numeric, value_label, unit, sample_size, methodology, provenance, is_sample
) values
(
  '00000000-0000-4000-8000-000000000001',
  'code_violations', date '2025-11-30', date '2026-11-30', date '2026-11-30',
  'no_data', null, 'No data', null, 0,
  'Sample seed: this demonstration entity has no imported municipal records.',
  '{"seed":true,"computed_at":"2026-11-30"}'::jsonb, true
),
(
  '00000000-0000-4000-8000-000000000001',
  'eviction_filings', date '2025-11-30', date '2026-11-30', date '2026-11-30',
  'no_data', null, 'No data', null, 0,
  'Sample seed: no case-level filings are attributed to this demonstration entity.',
  '{"seed":true,"computed_at":"2026-11-30"}'::jsonb, true
),
(
  '00000000-0000-4000-8000-000000000002',
  'code_violations', date '2025-11-30', date '2026-11-30', date '2026-11-30',
  'ok', 1, '1 recorded violation(s)', 'count', 1,
  'Sample seed: one fictional municipal record is attributed to this demonstration entity.',
  '{"seed":true,"computed_at":"2026-11-30"}'::jsonb, true
),
(
  '00000000-0000-4000-8000-000000000002',
  'eviction_filings', date '2025-11-30', date '2026-11-30', date '2026-11-30',
  'ok', 1, '1 case-level filing(s)', 'count', 1,
  'Sample seed: one fictional case-level record is attributed to this demonstration entity.',
  '{"seed":true,"computed_at":"2026-11-30"}'::jsonb, true
);
