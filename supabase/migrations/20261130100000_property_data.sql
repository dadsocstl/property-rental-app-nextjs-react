-- Property data integrations: USPS, RentCast, HUD User, Walk Score.
-- Org-scoped cache and lease-renewal alerts with forced RLS, ABAC helpers, and audit triggers.
-- A private shared cache and monthly call counter keep paid APIs from being billed twice for the same
-- property or past their configured monthly cap. Sample payloads (is_sample) are allowed only in demo orgs.

-------------------------------------------------------------------------------
-- Demo flag: sample cached payloads may be stored and read only for these organizations.
-------------------------------------------------------------------------------
alter table public.organizations
  add column if not exists is_demo boolean not null default false;

create or replace function private.is_demo_org()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select o.is_demo from public.organizations o
    where o.id = (select private.current_org_id())
  ), false)
$$;

-------------------------------------------------------------------------------
-- Shared (cross-org) response cache and monthly usage counters.
-- Not exposed to anon/authenticated: the app server reads and writes them as service_role.
-------------------------------------------------------------------------------
create table private.property_data_shared_cache (
  provider text not null check (provider in (
    'usps', 'rentcast_property', 'rentcast_rent', 'hud_fmr', 'hud_il', 'hud_crosswalk', 'walkscore'
  )),
  cache_key text not null check (char_length(cache_key) between 1 and 500),
  payload jsonb not null,
  fetched_at timestamptz not null default now(),
  expires_at timestamptz,
  primary key (provider, cache_key)
);
create index property_data_shared_cache_exp_idx
  on private.property_data_shared_cache (expires_at)
  where expires_at is not null;

create table private.property_data_usage (
  provider text not null check (char_length(provider) between 1 and 40),
  period text not null check (period ~ '^\d{4}-\d{2}$'),
  call_count integer not null default 0 check (call_count >= 0),
  call_limit integer not null check (call_limit >= 0),
  updated_at timestamptz not null default now(),
  primary key (provider, period)
);

alter table private.property_data_shared_cache enable row level security;
alter table private.property_data_shared_cache force row level security;
alter table private.property_data_usage enable row level security;
alter table private.property_data_usage force row level security;

-- Atomically reserve one API call against the monthly cap. Returns false when the cap is already reached.
create or replace function private.reserve_property_data_call(p_provider text, p_limit integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_period text := to_char((timezone('America/Chicago', now())), 'YYYY-MM');
  v_count integer;
begin
  if p_provider is null or char_length(p_provider) = 0 or p_limit is null or p_limit < 0 then
    return false;
  end if;
  insert into private.property_data_usage (provider, period, call_count, call_limit)
  values (p_provider, v_period, 0, p_limit)
  on conflict (provider, period) do update
    set call_limit = greatest(private.property_data_usage.call_limit, excluded.call_limit),
        updated_at = now();
  update private.property_data_usage
     set call_count = call_count + 1, updated_at = now()
   where provider = p_provider and period = v_period and call_count < call_limit
   returning call_count into v_count;
  return v_count is not null;
end;
$$;

revoke all on function private.reserve_property_data_call(text, integer) from public, anon, authenticated;
grant execute on function private.reserve_property_data_call(text, integer) to service_role;

-------------------------------------------------------------------------------
-- Org-scoped cache (what landlords and, for neighborhood providers, the public site can read).
-------------------------------------------------------------------------------
create table public.property_data_cache (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid references public.properties (id) on delete cascade,
  unit_id bigint references public.units (id) on delete set null,
  provider text not null check (provider in (
    'usps', 'rentcast_property', 'rentcast_rent', 'hud_fmr', 'hud_il', 'hud_crosswalk', 'walkscore'
  )),
  cache_key text not null check (char_length(cache_key) between 1 and 500),
  payload jsonb not null,
  is_sample boolean not null default false,
  fetched_at timestamptz not null default now(),
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, provider, cache_key)
);
create index property_data_cache_org_idx on public.property_data_cache (org_id, provider, fetched_at desc);
create index property_data_cache_property_idx on public.property_data_cache (property_id, provider)
  where property_id is not null;

create trigger property_data_cache_updated_at before update on public.property_data_cache
  for each row execute function private.set_updated_at();

-------------------------------------------------------------------------------
-- Lease renewal alerts (90 days before end). Suggested rates come from cached HUD FMR + RentCast only.
-------------------------------------------------------------------------------
create table public.lease_renewal_alerts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  lease_id bigint not null references public.leases (id) on delete cascade,
  unit_id bigint not null references public.units (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  window_end date not null,
  current_rent_cents integer not null check (current_rent_cents >= 0),
  suggested_rent_cents integer check (suggested_rent_cents is null or suggested_rent_cents >= 0),
  rentcast_rent_cents integer check (rentcast_rent_cents is null or rentcast_rent_cents >= 0),
  rentcast_low_cents integer check (rentcast_low_cents is null or rentcast_low_cents >= 0),
  rentcast_high_cents integer check (rentcast_high_cents is null or rentcast_high_cents >= 0),
  hud_fmr_cents integer check (hud_fmr_cents is null or hud_fmr_cents >= 0),
  hud_year text check (hud_year is null or char_length(hud_year) <= 8),
  suggestion_note text check (suggestion_note is null or char_length(suggestion_note) <= 2000),
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'dismissed', 'insufficient_data')),
  landlord_note text check (landlord_note is null or char_length(landlord_note) <= 2000),
  approved_by uuid references public.profiles (id) on delete set null,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (lease_id, window_end)
);
create index lease_renewal_alerts_org_status_idx
  on public.lease_renewal_alerts (org_id, status, window_end);
create index lease_renewal_alerts_property_idx
  on public.lease_renewal_alerts (property_id, status);

create trigger lease_renewal_alerts_updated_at before update on public.lease_renewal_alerts
  for each row execute function private.set_updated_at();

-------------------------------------------------------------------------------
-- Stamp org_id from the parent row (or the current organization). Dedicated function so we do not
-- replace private.stamp_org_id() (the ai-workflows branch also extends that function).
-------------------------------------------------------------------------------
create or replace function private.stamp_property_data_org_id()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid;
begin
  if tg_op = 'UPDATE' then
    if new.org_id is distinct from old.org_id then
      raise exception 'org_id cannot change' using errcode = '42501';
    end if;
    return new;
  end if;
  if tg_table_name = 'property_data_cache' and new.property_id is not null then
    select p.org_id into v_org from public.properties p where p.id = new.property_id;
  elsif tg_table_name = 'lease_renewal_alerts' then
    select l.org_id into v_org from public.leases l where l.id = new.lease_id;
  end if;
  v_org := coalesce(v_org, private.current_org_id(),
    case when coalesce(current_setting('role', true), 'none') in ('service_role', 'none') then new.org_id end);
  if new.org_id is not null and new.org_id is distinct from v_org then
    raise exception 'Record does not belong to your organization' using errcode = '42501';
  end if;
  new.org_id := v_org;
  if new.org_id is null then
    raise exception 'No organization for this record' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger property_data_cache_00_stamp_org
  before insert or update of org_id on public.property_data_cache
  for each row execute function private.stamp_property_data_org_id();
create trigger lease_renewal_alerts_00_stamp_org
  before insert or update of org_id on public.lease_renewal_alerts
  for each row execute function private.stamp_property_data_org_id();

-- Parent rows must stay in the same organization (defence in depth).
create or replace function private.check_property_data_same_org()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.property_id is not null
     and not exists (select 1 from public.properties p where p.id = new.property_id and p.org_id = new.org_id) then
    raise exception 'Property belongs to another organization' using errcode = '42501';
  end if;
  if tg_table_name = 'property_data_cache' and new.unit_id is not null
     and not exists (select 1 from public.units u where u.id = new.unit_id and u.org_id = new.org_id) then
    raise exception 'Unit belongs to another organization' using errcode = '42501';
  end if;
  if tg_table_name = 'lease_renewal_alerts' then
    if not exists (select 1 from public.leases l where l.id = new.lease_id and l.org_id = new.org_id) then
      raise exception 'Lease belongs to another organization' using errcode = '42501';
    end if;
    if not exists (select 1 from public.units u where u.id = new.unit_id and u.org_id = new.org_id) then
      raise exception 'Unit belongs to another organization' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

create trigger property_data_cache_01_same_org
  before insert or update on public.property_data_cache
  for each row execute function private.check_property_data_same_org();
create trigger lease_renewal_alerts_01_same_org
  before insert or update on public.lease_renewal_alerts
  for each row execute function private.check_property_data_same_org();

-- Sample payloads may only be stored for a demo organization.
create or replace function private.protect_property_data_sample()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_demo boolean;
begin
  select o.is_demo into v_demo from public.organizations o where o.id = new.org_id;
  if new.is_sample and not coalesce(v_demo, false) then
    raise exception 'Sample property data is only allowed in a demo organization' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger property_data_cache_02_sample
  before insert or update on public.property_data_cache
  for each row execute function private.protect_property_data_sample();

-- Landlords may only change status / note / approval fields on a renewal alert.
create or replace function private.protect_renewal_alert_fields()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if current_user in ('authenticated', 'anon') then
    if new.lease_id is distinct from old.lease_id
       or new.unit_id is distinct from old.unit_id
       or new.property_id is distinct from old.property_id
       or new.window_end is distinct from old.window_end
       or new.current_rent_cents is distinct from old.current_rent_cents
       or new.suggested_rent_cents is distinct from old.suggested_rent_cents
       or new.rentcast_rent_cents is distinct from old.rentcast_rent_cents
       or new.rentcast_low_cents is distinct from old.rentcast_low_cents
       or new.rentcast_high_cents is distinct from old.rentcast_high_cents
       or new.hud_fmr_cents is distinct from old.hud_fmr_cents
       or new.hud_year is distinct from old.hud_year
       or new.suggestion_note is distinct from old.suggestion_note then
      raise exception 'Renewal figures cannot be edited' using errcode = '42501';
    end if;
    if new.status not in ('pending', 'approved', 'dismissed', 'insufficient_data') then
      raise exception 'Invalid renewal status' using errcode = '23514';
    end if;
    if old.status <> 'pending' and new.status is distinct from old.status then
      raise exception 'This renewal alert has already been decided' using errcode = '42501';
    end if;
    if new.status = 'approved' then
      new.approved_by := (select auth.uid());
      new.approved_at := coalesce(new.approved_at, now());
    end if;
    if new.status = 'dismissed' then
      new.approved_by := (select auth.uid());
      new.approved_at := coalesce(new.approved_at, now());
    end if;
  end if;
  return new;
end;
$$;

create trigger lease_renewal_alerts_05_protect
  before update on public.lease_renewal_alerts
  for each row execute function private.protect_renewal_alert_fields();

-------------------------------------------------------------------------------
-- Audit + FORCE RLS
-------------------------------------------------------------------------------
create trigger property_data_cache_zz_audit
  after insert or update or delete on public.property_data_cache
  for each row execute function private.audit_row();
create trigger lease_renewal_alerts_zz_audit
  after insert or update or delete on public.lease_renewal_alerts
  for each row execute function private.audit_row();

alter table public.property_data_cache enable row level security;
alter table public.property_data_cache force row level security;
alter table public.lease_renewal_alerts enable row level security;
alter table public.lease_renewal_alerts force row level security;

create or replace function private.org_is_demo(p_org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select o.is_demo from public.organizations o where o.id = p_org), false)
$$;
revoke all on function private.org_is_demo(uuid) from public;
grant execute on function private.org_is_demo(uuid) to anon, authenticated, service_role;

-------------------------------------------------------------------------------
-- Policies (default deny). (select auth.uid()) / private helpers, never raw auth.uid() in a hot path.
-------------------------------------------------------------------------------
create policy "property_data_cache: managers read" on public.property_data_cache
  for select to authenticated
  using (
    org_id = (select private.current_org_id())
    and (select private.is_org_manager())
    and (not is_sample or (select private.is_demo_org()))
  );

-- Walk Score and HUD figures on a published listing are safe to show on the public page.
-- RentCast and USPS payloads stay manager-only (they can include tax and owner records).
create policy "property_data_cache: public neighborhood" on public.property_data_cache
  for select to anon, authenticated
  using (
    provider in ('walkscore', 'hud_fmr', 'hud_il')
    and (not is_sample or (select private.org_is_demo(org_id)))
    and property_id in (select p.id from public.properties p where p.listing_status = 'published')
  );

create policy "property_data_cache: managers insert" on public.property_data_cache
  for insert to authenticated
  with check (
    org_id = (select private.current_org_id())
    and (select private.is_org_manager())
    and (property_id is null or property_id in (select private.managed_property_ids()))
    and (not is_sample or (select private.is_demo_org()))
  );

create policy "property_data_cache: managers update" on public.property_data_cache
  for update to authenticated
  using (
    org_id = (select private.current_org_id())
    and (select private.is_org_manager())
    and (property_id is null or property_id in (select private.managed_property_ids()))
  )
  with check (
    org_id = (select private.current_org_id())
    and (select private.is_org_manager())
    and (property_id is null or property_id in (select private.managed_property_ids()))
    and (not is_sample or (select private.is_demo_org()))
  );

create policy "lease_renewal_alerts: managers read" on public.lease_renewal_alerts
  for select to authenticated
  using (
    org_id = (select private.current_org_id())
    and (select private.is_org_manager())
    and property_id in (select private.managed_property_ids())
  );

-- Inserts come from the cron / service role. Managers only decide pending alerts.
create policy "lease_renewal_alerts: managers update" on public.lease_renewal_alerts
  for update to authenticated
  using (
    org_id = (select private.current_org_id())
    and (select private.is_org_manager())
    and property_id in (select private.managed_property_ids())
  )
  with check (
    org_id = (select private.current_org_id())
    and (select private.is_org_manager())
    and property_id in (select private.managed_property_ids())
  );

-------------------------------------------------------------------------------
-- Grants
-------------------------------------------------------------------------------
revoke all on public.property_data_cache, public.lease_renewal_alerts from public, anon, authenticated;
revoke all on private.property_data_shared_cache, private.property_data_usage from public, anon, authenticated;

grant select on public.property_data_cache to anon, authenticated;
grant select, insert, update on public.property_data_cache to authenticated;
grant select, update on public.lease_renewal_alerts to authenticated;

grant all on public.property_data_cache, public.lease_renewal_alerts to service_role;
grant all on private.property_data_shared_cache, private.property_data_usage to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;

revoke all on function private.is_demo_org(), private.stamp_property_data_org_id(),
  private.check_property_data_same_org(), private.protect_property_data_sample(),
  private.protect_renewal_alert_fields()
  from public;
grant execute on function private.is_demo_org() to authenticated, service_role;
grant execute on function private.stamp_property_data_org_id(), private.check_property_data_same_org(),
  private.protect_property_data_sample()
  to service_role;
grant execute on function private.protect_renewal_alert_fields() to anon, authenticated, service_role;
