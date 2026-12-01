-- Off-market / DIY transaction tools (NEXT pull request; do not apply to the remote
-- Supabase project until that PR is reviewed). Net-sheet scenarios, FSBO and
-- "Make Me Move" listings, seeker criteria, matches, direct messages, ownership
-- verification, blocks/reports, and Fair Housing screening.
--
-- Patterns: forced RLS, (select auth.uid()) in policies, org_id ABAC, private
-- security-definer helpers with search_path = '', no PUBLIC execute, audit
-- triggers, is_sample immutable except service_role.
--
-- Cross-organization marketplace: like public listings, a seeker in another
-- organization may see an FSBO or a consented match. "Make Me Move" prices and
-- contact details live in offmarket_listing_terms and are visible only to the
-- owner and to matched seekers after both sides opt in.

alter table public.organizations
  add column if not exists is_operator boolean not null default false;

comment on column public.organizations.is_operator is
  'When true, administrators of this organization may review ownership verifications, abuse reports, and Fair Housing flags across the platform. Set this only on the primary operator organization (see PRIMARY_ORG_SLUG).';

create or replace function private.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.memberships m
    join public.organizations o on o.id = m.org_id
    where m.user_id = (select auth.uid())
      and m.role = 'admin'
      and o.is_operator
  );
$$;

-------------------------------------------------------------------------------
-- Tables
-------------------------------------------------------------------------------
create table public.offmarket_listings (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  owner_user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('fsbo', 'make_me_move')),
  intent text not null check (intent in ('sale', 'rent')),
  status text not null default 'draft' check (status in ('draft', 'active', 'withdrawn', 'closed')),
  title text not null check (char_length(title) between 1 and 120),
  description text check (description is null or char_length(description) between 1 and 8000),
  property_type text not null default 'House' check (char_length(property_type) between 1 and 40),
  beds integer not null default 0 check (beds >= 0 and beds <= 30),
  baths real not null default 0 check (baths >= 0 and baths <= 30),
  square_feet integer check (square_feet is null or square_feet >= 0),
  year_built integer check (year_built is null or (year_built between 1800 and 2100)),
  city text not null check (char_length(city) between 1 and 80),
  state text not null default 'MO' check (char_length(state) = 2),
  zipcode text check (zipcode is null or zipcode ~ '^[0-9]{5}(-[0-9]{4})?$'),
  county text check (county is null or char_length(county) between 1 and 80),
  neighborhood text check (neighborhood is null or char_length(neighborhood) between 1 and 80),
  street text check (street is null or char_length(street) between 1 and 120),
  list_price_cents integer check (list_price_cents is null or list_price_cents >= 0),
  rent_cents integer check (rent_cents is null or rent_cents >= 0),
  available_on date,
  images jsonb not null default '[]'::jsonb,
  ownership_status text not null default 'unverified'
    check (ownership_status in ('unverified', 'pending', 'verified', 'rejected')),
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint offmarket_listings_price_by_intent check (
    (intent = 'sale' and rent_cents is null)
    or (intent = 'rent' and list_price_cents is null)
    or kind = 'make_me_move'
  )
);

create index offmarket_listings_owner_idx on public.offmarket_listings (owner_user_id, created_at desc);
create index offmarket_listings_org_idx on public.offmarket_listings (org_id, status);
create index offmarket_listings_public_idx on public.offmarket_listings (status, kind, intent, state, city)
  where status = 'active' and kind = 'fsbo';

comment on table public.offmarket_listings is
  'FSBO (public when active) and private Make Me Move listings. Asking/move prices that must stay private live in offmarket_listing_terms.';

create table public.offmarket_listing_terms (
  listing_id uuid primary key references public.offmarket_listings (id) on delete cascade,
  org_id uuid not null references public.organizations (id) on delete cascade,
  move_price_cents integer check (move_price_cents is null or move_price_cents >= 0),
  street text check (street is null or char_length(street) between 1 and 120),
  contact_email text check (contact_email is null or (contact_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(contact_email) <= 254)),
  contact_phone text check (contact_phone is null or char_length(contact_phone) between 7 and 30),
  notes text check (notes is null or char_length(notes) <= 2000),
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.offmarket_listing_terms is
  'Private asking or Make Me Move price and contact details. Visible to the owner and to matched seekers only after both sides opt in.';

create table public.offmarket_seeker_criteria (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  intent text not null check (intent in ('buy', 'rent')),
  label text check (label is null or char_length(label) between 1 and 80),
  state text not null default 'MO' check (char_length(state) = 2),
  cities jsonb not null default '[]'::jsonb,
  zipcodes jsonb not null default '[]'::jsonb,
  counties jsonb not null default '[]'::jsonb,
  min_price_cents integer check (min_price_cents is null or min_price_cents >= 0),
  max_price_cents integer check (max_price_cents is null or max_price_cents >= 0),
  min_beds integer check (min_beds is null or min_beds >= 0),
  min_baths real check (min_baths is null or min_baths >= 0),
  min_square_feet integer check (min_square_feet is null or min_square_feet >= 0),
  property_types jsonb not null default '[]'::jsonb,
  is_active boolean not null default true,
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint offmarket_criteria_price_order check (
    min_price_cents is null or max_price_cents is null or min_price_cents <= max_price_cents
  )
);

create index offmarket_criteria_user_idx on public.offmarket_seeker_criteria (user_id, is_active);

create table public.offmarket_matches (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  listing_id uuid not null references public.offmarket_listings (id) on delete cascade,
  criteria_id uuid not null references public.offmarket_seeker_criteria (id) on delete cascade,
  owner_user_id uuid not null references public.profiles (id) on delete cascade,
  seeker_user_id uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'proposed'
    check (status in ('proposed', 'declined', 'expired', 'mutual')),
  owner_consented_at timestamptz,
  seeker_consented_at timestamptz,
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (listing_id, criteria_id),
  constraint offmarket_matches_not_self check (owner_user_id <> seeker_user_id)
);

create index offmarket_matches_owner_idx on public.offmarket_matches (owner_user_id, status);
create index offmarket_matches_seeker_idx on public.offmarket_matches (seeker_user_id, status);
create index offmarket_matches_listing_idx on public.offmarket_matches (listing_id);

create table public.offmarket_messages (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  match_id uuid not null references public.offmarket_matches (id) on delete cascade,
  sender uuid not null references public.profiles (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 4000),
  is_sample boolean not null default false,
  created_at timestamptz not null default now()
);

create index offmarket_messages_match_idx on public.offmarket_messages (match_id, created_at);

create table public.offmarket_blocks (
  org_id uuid not null references public.organizations (id) on delete cascade,
  blocker_user_id uuid not null references public.profiles (id) on delete cascade,
  blocked_user_id uuid not null references public.profiles (id) on delete cascade,
  reason text check (reason is null or char_length(reason) <= 500),
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (blocker_user_id, blocked_user_id),
  constraint offmarket_blocks_not_self check (blocker_user_id <> blocked_user_id)
);

create table public.offmarket_reports (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  reporter_user_id uuid not null references public.profiles (id) on delete cascade,
  subject_user_id uuid references public.profiles (id) on delete set null,
  listing_id uuid references public.offmarket_listings (id) on delete set null,
  match_id uuid references public.offmarket_matches (id) on delete set null,
  message_id uuid references public.offmarket_messages (id) on delete set null,
  reason text not null check (char_length(reason) between 1 and 2000),
  status text not null default 'open' check (status in ('open', 'reviewed', 'dismissed', 'actioned')),
  reviewed_by uuid references public.profiles (id),
  reviewed_at timestamptz,
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.ownership_verifications (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  listing_id uuid not null references public.offmarket_listings (id) on delete cascade,
  owner_user_id uuid not null references public.profiles (id) on delete cascade,
  document_id uuid references public.documents (id) on delete set null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'needs_more')),
  notes text check (notes is null or char_length(notes) <= 2000),
  reviewed_by uuid references public.profiles (id),
  reviewed_at timestamptz,
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index ownership_verifications_status_idx on public.ownership_verifications (status, created_at)
  where status in ('pending', 'needs_more');

create table public.net_sheet_scenarios (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  label text not null default 'Untitled estimate' check (char_length(label) between 1 and 80),
  inputs jsonb not null default '{}'::jsonb,
  rent_inputs jsonb,
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index net_sheet_scenarios_user_idx on public.net_sheet_scenarios (user_id, updated_at desc);

create table public.fair_housing_flags (
  id uuid primary key default gen_random_uuid(),
  org_id uuid references public.organizations (id) on delete set null,
  user_id uuid references public.profiles (id) on delete set null,
  listing_id uuid references public.offmarket_listings (id) on delete set null,
  match_id uuid references public.offmarket_matches (id) on delete set null,
  source text not null check (source in ('listing', 'message', 'criteria')),
  hits jsonb not null default '[]'::jsonb,
  excerpt text check (excerpt is null or char_length(excerpt) <= 500),
  created_at timestamptz not null default now()
);

create table private.rent_estimate_cache (
  id uuid primary key default gen_random_uuid(),
  address_key text not null unique check (char_length(address_key) between 1 and 300),
  provider text not null default 'rentcast' check (char_length(provider) between 1 and 40),
  monthly_rent_cents integer check (monthly_rent_cents is null or monthly_rent_cents >= 0),
  rent_low_cents integer check (rent_low_cents is null or rent_low_cents >= 0),
  rent_high_cents integer check (rent_high_cents is null or rent_high_cents >= 0),
  payload jsonb,
  fetched_at timestamptz not null default now(),
  expires_at timestamptz not null,
  is_sample boolean not null default false
);

alter table private.rent_estimate_cache enable row level security;
alter table private.rent_estimate_cache force row level security;

-------------------------------------------------------------------------------
-- Helpers
-------------------------------------------------------------------------------
create or replace function private.users_blocked(p_a uuid, p_b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.offmarket_blocks b
    where (b.blocker_user_id = p_a and b.blocked_user_id = p_b)
       or (b.blocker_user_id = p_b and b.blocked_user_id = p_a)
  );
$$;

create or replace function private.offmarket_rate_limit(p_action text, p_max integer, p_window_seconds integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_ok boolean;
begin
  if v_user is null then
    return false;
  end if;
  if p_action is null or char_length(p_action) > 80 or p_max is null or p_max < 1
     or p_window_seconds is null or p_window_seconds < 1 then
    return false;
  end if;
  select private.rate_limit_hit('offmarket:' || p_action || ':' || v_user::text, p_max, p_window_seconds)
    into v_ok;
  return coalesce(v_ok, false);
end;
$$;

-- Conservative phrase screen, kept in step with lib/offmarket/fair-housing.js.
create or replace function private.fair_housing_hits(p_text text)
returns text[]
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text;
  v_hits text[] := '{}';
  v_phrases text[] := array[
    'no blacks', 'no black people', 'whites only', 'white only', 'no whites',
    'no asians', 'no hispanics', 'no mexicans', 'no immigrants', 'no foreigners',
    'no refugees', 'american born only', 'english only speakers', 'no spanish',
    'christians only', 'christian only', 'no christians', 'jews only', 'no jews',
    'muslims only', 'no muslims', 'no islam', 'church-going only',
    'men only', 'women only', 'males only', 'females only', 'no men', 'no women',
    'no gays', 'no lesbians', 'heterosexual only', 'straight only',
    'no kids', 'no children', 'no child', 'adults only', 'adults-only',
    'no families with children', 'no toddlers', 'no infants', 'couples only no children',
    'no disabled', 'no handicapped', 'able-bodied only', 'no wheelchairs',
    'no service animals', 'no guide dogs'
  ];
  v_phrase text;
begin
  v := ' ' || lower(regexp_replace(coalesce(p_text, ''), '[_.,;:!?()\[\]{}"“”'']+', ' ', 'g')) || ' ';
  v := regexp_replace(v, '\s+', ' ', 'g');
  foreach v_phrase in array v_phrases loop
    if strpos(v, ' ' || v_phrase || ' ') > 0 then
      v_hits := v_hits || v_phrase;
    end if;
  end loop;
  return v_hits;
end;
$$;

create or replace function private.match_is_mutual(p_match public.offmarket_matches)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_match.owner_consented_at is not null
     and p_match.seeker_consented_at is not null
     and p_match.status = 'mutual';
$$;

create or replace function private.listing_is_visible(p_listing public.offmarket_listings)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    p_listing.owner_user_id = (select auth.uid())
    or (select private.is_platform_admin())
    or (
      p_listing.kind = 'fsbo'
      and p_listing.status = 'active'
    )
    or (
      p_listing.kind = 'make_me_move'
      and p_listing.status = 'active'
      and exists (
        select 1
        from public.offmarket_matches m
        where m.listing_id = p_listing.id
          and m.seeker_user_id = (select auth.uid())
          and m.status in ('proposed', 'mutual')
          and not private.users_blocked(m.owner_user_id, m.seeker_user_id)
      )
    );
$$;

create or replace function private.terms_are_visible(p_listing_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.offmarket_listings l
    where l.id = p_listing_id
      and l.owner_user_id = (select auth.uid())
  )
  or (select private.is_platform_admin())
  or exists (
    select 1
    from public.offmarket_matches m
    where m.listing_id = p_listing_id
      and m.seeker_user_id = (select auth.uid())
      and m.status = 'mutual'
      and m.owner_consented_at is not null
      and m.seeker_consented_at is not null
      and not private.users_blocked(m.owner_user_id, m.seeker_user_id)
  );
$$;

create or replace function private.geo_matches(p_listing public.offmarket_listings, p_criteria public.offmarket_seeker_criteria)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select
    (p_criteria.state is null or upper(p_listing.state) = upper(p_criteria.state))
    and (
      coalesce(jsonb_array_length(p_criteria.cities), 0) = 0
      or exists (
        select 1 from jsonb_array_elements_text(p_criteria.cities) c
        where lower(c) = lower(p_listing.city)
      )
    )
    and (
      coalesce(jsonb_array_length(p_criteria.counties), 0) = 0
      or p_listing.county is null
      or exists (
        select 1 from jsonb_array_elements_text(p_criteria.counties) c
        where lower(c) = lower(p_listing.county)
      )
    )
    and (
      coalesce(jsonb_array_length(p_criteria.zipcodes), 0) = 0
      or p_listing.zipcode is null
      or exists (
        select 1 from jsonb_array_elements_text(p_criteria.zipcodes) z
        where p_listing.zipcode = z or left(p_listing.zipcode, 5) = left(z, 5)
      )
    );
$$;

create or replace function private.propose_matches_for_criteria(p_criteria_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_criteria public.offmarket_seeker_criteria;
  v_count integer := 0;
begin
  select * into v_criteria from public.offmarket_seeker_criteria c where c.id = p_criteria_id;
  if not found or v_criteria.user_id is distinct from v_user then
    raise exception 'Criteria not found' using errcode = '42501';
  end if;
  if not v_criteria.is_active then
    return 0;
  end if;
  insert into public.offmarket_matches (
    org_id, listing_id, criteria_id, owner_user_id, seeker_user_id, status, is_sample
  )
  select l.org_id, l.id, v_criteria.id, l.owner_user_id, v_criteria.user_id, 'proposed',
         (l.is_sample and v_criteria.is_sample)
  from public.offmarket_listings l
  join public.offmarket_listing_terms t on t.listing_id = l.id
  where l.status = 'active'
    and l.owner_user_id is distinct from v_criteria.user_id
    and not private.users_blocked(l.owner_user_id, v_criteria.user_id)
    and (
      (v_criteria.intent = 'buy' and l.intent = 'sale')
      or (v_criteria.intent = 'rent' and l.intent = 'rent')
    )
    and private.geo_matches(l, v_criteria)
    and (v_criteria.min_beds is null or l.beds >= v_criteria.min_beds)
    and (v_criteria.min_baths is null or l.baths >= v_criteria.min_baths)
    and (v_criteria.min_square_feet is null or coalesce(l.square_feet, 0) >= v_criteria.min_square_feet)
    and (
      coalesce(jsonb_array_length(v_criteria.property_types), 0) = 0
      or exists (
        select 1 from jsonb_array_elements_text(v_criteria.property_types) p
        where lower(p) = lower(l.property_type)
      )
    )
    and (
      case
        when l.kind = 'fsbo' and l.intent = 'sale' then
          (v_criteria.min_price_cents is null or coalesce(l.list_price_cents, 0) >= v_criteria.min_price_cents)
          and (v_criteria.max_price_cents is null or coalesce(l.list_price_cents, 0) <= v_criteria.max_price_cents)
        when l.kind = 'fsbo' and l.intent = 'rent' then
          (v_criteria.min_price_cents is null or coalesce(l.rent_cents, 0) >= v_criteria.min_price_cents)
          and (v_criteria.max_price_cents is null or coalesce(l.rent_cents, 0) <= v_criteria.max_price_cents)
        when l.kind = 'make_me_move' then
          t.move_price_cents is not null
          and (v_criteria.min_price_cents is null or t.move_price_cents >= v_criteria.min_price_cents)
          and (v_criteria.max_price_cents is null or t.move_price_cents <= v_criteria.max_price_cents)
        else false
      end
    )
  on conflict (listing_id, criteria_id) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

create or replace function private.propose_matches_for_listing(p_listing_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_listing public.offmarket_listings;
  v_count integer := 0;
  v_criteria public.offmarket_seeker_criteria;
begin
  select * into v_listing from public.offmarket_listings l where l.id = p_listing_id;
  if not found or v_listing.owner_user_id is distinct from v_user then
    raise exception 'Listing not found' using errcode = '42501';
  end if;
  if v_listing.status is distinct from 'active' then
    return 0;
  end if;
  for v_criteria in
    select c.* from public.offmarket_seeker_criteria c
    where c.is_active and c.user_id is distinct from v_listing.owner_user_id
  loop
    v_count := v_count + private._insert_match_if_fits(v_listing, v_criteria);
  end loop;
  return v_count;
end;
$$;

-- Shared insert used by propose_matches_for_listing (same rules as for_criteria).
create or replace function private._insert_match_if_fits(
  p_listing public.offmarket_listings,
  p_criteria public.offmarket_seeker_criteria
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_price integer;
  v_count integer := 0;
begin
  if private.users_blocked(p_listing.owner_user_id, p_criteria.user_id) then
    return 0;
  end if;
  if not (
    (p_criteria.intent = 'buy' and p_listing.intent = 'sale')
    or (p_criteria.intent = 'rent' and p_listing.intent = 'rent')
  ) then
    return 0;
  end if;
  if not private.geo_matches(p_listing, p_criteria) then
    return 0;
  end if;
  if p_criteria.min_beds is not null and p_listing.beds < p_criteria.min_beds then return 0; end if;
  if p_criteria.min_baths is not null and p_listing.baths < p_criteria.min_baths then return 0; end if;
  if p_criteria.min_square_feet is not null and coalesce(p_listing.square_feet, 0) < p_criteria.min_square_feet then return 0; end if;
  if coalesce(jsonb_array_length(p_criteria.property_types), 0) > 0
     and not exists (
       select 1 from jsonb_array_elements_text(p_criteria.property_types) p where lower(p) = lower(p_listing.property_type)
     ) then
    return 0;
  end if;
  if p_listing.kind = 'fsbo' then
    v_price := case when p_listing.intent = 'sale' then p_listing.list_price_cents else p_listing.rent_cents end;
  else
    select t.move_price_cents into v_price from public.offmarket_listing_terms t where t.listing_id = p_listing.id;
  end if;
  if v_price is null then return 0; end if;
  if p_criteria.min_price_cents is not null and v_price < p_criteria.min_price_cents then return 0; end if;
  if p_criteria.max_price_cents is not null and v_price > p_criteria.max_price_cents then return 0; end if;
  insert into public.offmarket_matches (
    org_id, listing_id, criteria_id, owner_user_id, seeker_user_id, status, is_sample
  ) values (
    p_listing.org_id, p_listing.id, p_criteria.id, p_listing.owner_user_id, p_criteria.user_id, 'proposed',
    (p_listing.is_sample and p_criteria.is_sample)
  )
  on conflict (listing_id, criteria_id) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-------------------------------------------------------------------------------
-- Triggers: stamp org, protect fields, Fair Housing, verification status, audit
-------------------------------------------------------------------------------
create or replace function private.stamp_offmarket_org()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
begin
  if tg_op = 'UPDATE' then
    if new.org_id is distinct from old.org_id then
      raise exception 'org_id cannot change' using errcode = '42501';
    end if;
    return new;
  end if;
  if tg_table_name in ('offmarket_listing_terms', 'ownership_verifications') then
    select l.org_id into v_org from public.offmarket_listings l where l.id = new.listing_id;
  elsif tg_table_name = 'offmarket_matches' then
    select l.org_id into v_org from public.offmarket_listings l where l.id = new.listing_id;
  elsif tg_table_name = 'offmarket_messages' then
    select m.org_id into v_org from public.offmarket_matches m where m.id = new.match_id;
  else
    v_org := coalesce(private.current_org_id(),
      case when coalesce(current_setting('role', true), 'none') in ('service_role', 'none') then new.org_id end);
  end if;
  if new.org_id is not null and v_org is not null and new.org_id is distinct from v_org then
    raise exception 'Record does not belong to your organization' using errcode = '42501';
  end if;
  new.org_id := coalesce(v_org, new.org_id);
  if new.org_id is null then
    raise exception 'No organization for this record' using errcode = '42501';
  end if;
  return new;
end;
$$;

create or replace function private.protect_offmarket_fields()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.is_sample is distinct from old.is_sample
     and coalesce(current_setting('role', true), 'none') not in ('service_role', 'none') then
    raise exception 'The sample flag cannot be changed' using errcode = '42501';
  end if;
  if tg_table_name = 'offmarket_listings' then
    if tg_op = 'INSERT' then
      if coalesce(current_setting('role', true), 'none') not in ('service_role', 'none') then
        new.owner_user_id := (select auth.uid());
      end if;
      if new.owner_user_id is null then
        raise exception 'Not signed in' using errcode = '42501';
      end if;
    elsif new.owner_user_id is distinct from old.owner_user_id then
      raise exception 'Listing owner cannot change' using errcode = '42501';
    end if;
    if tg_op = 'UPDATE' and new.ownership_status is distinct from old.ownership_status
       and not private.is_platform_admin()
       and coalesce(current_setting('role', true), 'none') not in ('service_role', 'none') then
      -- Owners may move unverified -> pending by submitting a verification (handled in that trigger).
      if not (old.ownership_status in ('unverified', 'rejected', 'needs_more') and new.ownership_status = 'pending')
         and not (old.ownership_status = 'pending' and new.ownership_status in ('unverified', 'pending')) then
        raise exception 'Only a platform administrator can change ownership verification status' using errcode = '42501';
      end if;
    end if;
  end if;
  if tg_table_name = 'offmarket_seeker_criteria' and tg_op = 'INSERT' then
    if coalesce(current_setting('role', true), 'none') not in ('service_role', 'none') then
      new.user_id := (select auth.uid());
    end if;
  end if;
  if tg_table_name = 'net_sheet_scenarios' and tg_op = 'INSERT' then
    if coalesce(current_setting('role', true), 'none') not in ('service_role', 'none') then
      new.user_id := (select auth.uid());
    end if;
  end if;
  if tg_table_name = 'ownership_verifications' then
    if tg_op = 'INSERT' then
      if coalesce(current_setting('role', true), 'none') not in ('service_role', 'none') then
        new.owner_user_id := (select auth.uid());
        new.status := 'pending';
        new.reviewed_by := null;
        new.reviewed_at := null;
      end if;
    elsif tg_op = 'UPDATE' then
      if not private.is_platform_admin()
         and coalesce(current_setting('role', true), 'none') not in ('service_role', 'none') then
        if new.status is distinct from old.status
           or new.reviewed_by is distinct from old.reviewed_by
           or new.reviewed_at is distinct from old.reviewed_at
           or new.notes is distinct from old.notes then
          raise exception 'Only a platform administrator can review ownership verifications' using errcode = '42501';
        end if;
      end if;
    end if;
  end if;
  if tg_table_name = 'offmarket_reports' and tg_op = 'UPDATE' then
    if not private.is_platform_admin()
       and coalesce(current_setting('role', true), 'none') not in ('service_role', 'none') then
      raise exception 'Only a platform administrator can update reports' using errcode = '42501';
    end if;
  end if;
  if tg_table_name = 'offmarket_matches' and tg_op = 'UPDATE' then
    if coalesce(current_setting('role', true), 'none') not in ('service_role', 'none') then
      if new.listing_id is distinct from old.listing_id
         or new.criteria_id is distinct from old.criteria_id
         or new.owner_user_id is distinct from old.owner_user_id
         or new.seeker_user_id is distinct from old.seeker_user_id then
        raise exception 'Match participants cannot change' using errcode = '42501';
      end if;
      -- Participants may only set their own consent or decline.
      if (select auth.uid()) = old.owner_user_id then
        new.seeker_consented_at := old.seeker_consented_at;
      elsif (select auth.uid()) = old.seeker_user_id then
        new.owner_consented_at := old.owner_consented_at;
      elsif not private.is_platform_admin() then
        raise exception 'Not a match participant' using errcode = '42501';
      end if;
      if new.owner_consented_at is not null and new.seeker_consented_at is not null then
        new.status := 'mutual';
      end if;
    end if;
  end if;
  return new;
end;
$$;

create or replace function private.enforce_fair_housing()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_text text;
  v_hits text[];
  v_source text;
  v_listing uuid;
  v_match uuid;
  v_org uuid;
begin
  if tg_table_name = 'offmarket_listings' then
    v_text := coalesce(new.title, '') || ' ' || coalesce(new.description, '');
    v_source := 'listing';
    v_listing := new.id;
    v_org := new.org_id;
  elsif tg_table_name = 'offmarket_messages' then
    v_text := new.body;
    v_source := 'message';
    v_match := new.match_id;
    v_org := new.org_id;
  else
    return new;
  end if;
  v_hits := private.fair_housing_hits(v_text);
  if coalesce(cardinality(v_hits), 0) > 0 then
    insert into public.fair_housing_flags (org_id, user_id, listing_id, match_id, source, hits, excerpt)
    values (
      v_org,
      (select auth.uid()),
      v_listing,
      v_match,
      v_source,
      to_jsonb(v_hits),
      left(v_text, 500)
    );
    raise exception 'This text may describe people using a protected class under the Fair Housing Act. Remove any preference or limitation based on race, color, national origin, religion, sex, familial status, or disability.'
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create or replace function private.sync_ownership_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    update public.offmarket_listings
      set ownership_status = 'pending', updated_at = now()
      where id = new.listing_id
        and ownership_status in ('unverified', 'rejected', 'needs_more', 'pending');
  elsif tg_op = 'UPDATE' and new.status is distinct from old.status then
    update public.offmarket_listings
      set ownership_status = case new.status
        when 'approved' then 'verified'
        when 'rejected' then 'rejected'
        when 'needs_more' then 'needs_more'
        else 'pending'
      end,
      updated_at = now()
      where id = new.listing_id;
  end if;
  return new;
end;
$$;

-- Apply triggers
do $$
declare
  t text;
begin
  foreach t in array array[
    'offmarket_listings', 'offmarket_listing_terms', 'offmarket_seeker_criteria',
    'offmarket_matches', 'offmarket_messages', 'offmarket_blocks', 'offmarket_reports',
    'ownership_verifications', 'net_sheet_scenarios'
  ]
  loop
    execute format('create trigger %I before insert or update of org_id on public.%I for each row execute function private.stamp_offmarket_org()',
      t || '_00_stamp_org', t);
  end loop;
end $$;

create trigger offmarket_listings_protect before insert or update on public.offmarket_listings
  for each row execute function private.protect_offmarket_fields();
create trigger offmarket_criteria_protect before insert or update on public.offmarket_seeker_criteria
  for each row execute function private.protect_offmarket_fields();
create trigger net_sheet_scenarios_protect before insert or update on public.net_sheet_scenarios
  for each row execute function private.protect_offmarket_fields();
create trigger ownership_verifications_protect before insert or update on public.ownership_verifications
  for each row execute function private.protect_offmarket_fields();
create trigger offmarket_reports_protect before insert or update on public.offmarket_reports
  for each row execute function private.protect_offmarket_fields();
create trigger offmarket_matches_protect before insert or update on public.offmarket_matches
  for each row execute function private.protect_offmarket_fields();

create trigger offmarket_listings_fair before insert or update of title, description on public.offmarket_listings
  for each row execute function private.enforce_fair_housing();
create trigger offmarket_messages_fair before insert on public.offmarket_messages
  for each row execute function private.enforce_fair_housing();

create trigger ownership_verifications_sync after insert or update of status on public.ownership_verifications
  for each row execute function private.sync_ownership_status();

create trigger offmarket_listings_updated_at before update on public.offmarket_listings
  for each row execute function private.set_updated_at();
create trigger offmarket_listing_terms_updated_at before update on public.offmarket_listing_terms
  for each row execute function private.set_updated_at();
create trigger offmarket_seeker_criteria_updated_at before update on public.offmarket_seeker_criteria
  for each row execute function private.set_updated_at();
create trigger offmarket_matches_updated_at before update on public.offmarket_matches
  for each row execute function private.set_updated_at();
create trigger offmarket_reports_updated_at before update on public.offmarket_reports
  for each row execute function private.set_updated_at();
create trigger ownership_verifications_updated_at before update on public.ownership_verifications
  for each row execute function private.set_updated_at();
create trigger net_sheet_scenarios_updated_at before update on public.net_sheet_scenarios
  for each row execute function private.set_updated_at();

create trigger offmarket_listings_zz_audit after insert or update or delete on public.offmarket_listings
  for each row execute function private.audit_row();
create trigger offmarket_listing_terms_zz_audit after insert or update or delete on public.offmarket_listing_terms
  for each row execute function private.audit_row();
create trigger offmarket_seeker_criteria_zz_audit after insert or update or delete on public.offmarket_seeker_criteria
  for each row execute function private.audit_row();
create trigger offmarket_matches_zz_audit after insert or update or delete on public.offmarket_matches
  for each row execute function private.audit_row();
create trigger offmarket_messages_zz_audit after insert or update or delete on public.offmarket_messages
  for each row execute function private.audit_row();
create trigger offmarket_blocks_zz_audit after insert or update or delete on public.offmarket_blocks
  for each row execute function private.audit_row();
create trigger offmarket_reports_zz_audit after insert or update or delete on public.offmarket_reports
  for each row execute function private.audit_row();
create trigger ownership_verifications_zz_audit after insert or update or delete on public.ownership_verifications
  for each row execute function private.audit_row();
create trigger net_sheet_scenarios_zz_audit after insert or update or delete on public.net_sheet_scenarios
  for each row execute function private.audit_row();

-------------------------------------------------------------------------------
-- RLS
-------------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'offmarket_listings', 'offmarket_listing_terms', 'offmarket_seeker_criteria',
    'offmarket_matches', 'offmarket_messages', 'offmarket_blocks', 'offmarket_reports',
    'ownership_verifications', 'net_sheet_scenarios', 'fair_housing_flags'
  ]
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
  end loop;
end $$;

-- Listings
create policy "offmarket_listings: visible" on public.offmarket_listings for select to authenticated
  using (private.listing_is_visible(offmarket_listings));
create policy "offmarket_listings: public fsbo" on public.offmarket_listings for select to anon
  using (kind = 'fsbo' and status = 'active');
create policy "offmarket_listings: owner insert" on public.offmarket_listings for insert to authenticated
  with check (
    owner_user_id = (select auth.uid())
    and org_id = (select private.current_org_id())
  );
create policy "offmarket_listings: owner update" on public.offmarket_listings for update to authenticated
  using (owner_user_id = (select auth.uid()))
  with check (owner_user_id = (select auth.uid()));
create policy "offmarket_listings: owner delete" on public.offmarket_listings for delete to authenticated
  using (owner_user_id = (select auth.uid()));

-- Terms (private prices and contact)
create policy "offmarket_terms: visible after consent" on public.offmarket_listing_terms for select to authenticated
  using (private.terms_are_visible(listing_id));
create policy "offmarket_terms: owner write" on public.offmarket_listing_terms for insert to authenticated
  with check (
    exists (
      select 1 from public.offmarket_listings l
      where l.id = listing_id and l.owner_user_id = (select auth.uid())
    )
  );
create policy "offmarket_terms: owner update" on public.offmarket_listing_terms for update to authenticated
  using (
    exists (
      select 1 from public.offmarket_listings l
      where l.id = listing_id and l.owner_user_id = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1 from public.offmarket_listings l
      where l.id = listing_id and l.owner_user_id = (select auth.uid())
    )
  );

-- Criteria: owner only
create policy "offmarket_criteria: own" on public.offmarket_seeker_criteria for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Matches: participants; inserts only via security-definer propose_* functions
create policy "offmarket_matches: participants read" on public.offmarket_matches for select to authenticated
  using (
    owner_user_id = (select auth.uid())
    or seeker_user_id = (select auth.uid())
    or (select private.is_platform_admin())
  );
create policy "offmarket_matches: participants update" on public.offmarket_matches for update to authenticated
  using (
    owner_user_id = (select auth.uid())
    or seeker_user_id = (select auth.uid())
  )
  with check (
    owner_user_id = (select auth.uid())
    or seeker_user_id = (select auth.uid())
  );

-- Messages: participants of the match, not blocked
create policy "offmarket_messages: participants read" on public.offmarket_messages for select to authenticated
  using (
    exists (
      select 1 from public.offmarket_matches m
      where m.id = match_id
        and (m.owner_user_id = (select auth.uid()) or m.seeker_user_id = (select auth.uid()))
        and m.status in ('proposed', 'mutual')
        and not private.users_blocked(m.owner_user_id, m.seeker_user_id)
    )
  );
create policy "offmarket_messages: send as self" on public.offmarket_messages for insert to authenticated
  with check (
    sender = (select auth.uid())
    and exists (
      select 1 from public.offmarket_matches m
      where m.id = match_id
        and (m.owner_user_id = (select auth.uid()) or m.seeker_user_id = (select auth.uid()))
        and m.status in ('proposed', 'mutual')
        and not private.users_blocked(m.owner_user_id, m.seeker_user_id)
    )
  );

-- Blocks
create policy "offmarket_blocks: own" on public.offmarket_blocks for all to authenticated
  using (blocker_user_id = (select auth.uid()))
  with check (blocker_user_id = (select auth.uid()));

-- Reports
create policy "offmarket_reports: reporter read" on public.offmarket_reports for select to authenticated
  using (reporter_user_id = (select auth.uid()) or (select private.is_platform_admin()));
create policy "offmarket_reports: insert self" on public.offmarket_reports for insert to authenticated
  with check (reporter_user_id = (select auth.uid()));
create policy "offmarket_reports: platform update" on public.offmarket_reports for update to authenticated
  using ((select private.is_platform_admin()))
  with check ((select private.is_platform_admin()));

-- Ownership verifications
create policy "ownership_verifications: owner or platform read" on public.ownership_verifications for select to authenticated
  using (owner_user_id = (select auth.uid()) or (select private.is_platform_admin()));
create policy "ownership_verifications: owner insert" on public.ownership_verifications for insert to authenticated
  with check (
    owner_user_id = (select auth.uid())
    and exists (
      select 1 from public.offmarket_listings l
      where l.id = listing_id and l.owner_user_id = (select auth.uid())
    )
  );
create policy "ownership_verifications: platform update" on public.ownership_verifications for update to authenticated
  using ((select private.is_platform_admin()))
  with check ((select private.is_platform_admin()));

-- Net-sheet scenarios
create policy "net_sheet_scenarios: own" on public.net_sheet_scenarios for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Fair Housing flags: platform admins only (inserts come from the security-definer trigger)
create policy "fair_housing_flags: platform read" on public.fair_housing_flags for select to authenticated
  using ((select private.is_platform_admin()));

-------------------------------------------------------------------------------
-- Grants
-------------------------------------------------------------------------------
grant select, insert, update, delete on public.offmarket_listings to authenticated;
grant select on public.offmarket_listings to anon;
-- Anon may issue the join/lookup; forced RLS with no anon policy returns no term rows (prices stay hidden).
grant select on public.offmarket_listing_terms to anon;
grant select, insert, update on public.offmarket_listing_terms to authenticated;
grant select, insert, update, delete on public.offmarket_seeker_criteria to authenticated;
grant select, update on public.offmarket_matches to authenticated;
grant select, insert on public.offmarket_messages to authenticated;
grant select, insert, update, delete on public.offmarket_blocks to authenticated;
grant select, insert, update on public.offmarket_reports to authenticated;
grant select, insert, update on public.ownership_verifications to authenticated;
grant select, insert, update, delete on public.net_sheet_scenarios to authenticated;
grant select on public.fair_housing_flags to authenticated;
grant all on public.offmarket_listings, public.offmarket_listing_terms, public.offmarket_seeker_criteria,
  public.offmarket_matches, public.offmarket_messages, public.offmarket_blocks, public.offmarket_reports,
  public.ownership_verifications, public.net_sheet_scenarios, public.fair_housing_flags to service_role;
grant all on private.rent_estimate_cache to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;

revoke all on function
  private.is_platform_admin(),
  private.users_blocked(uuid, uuid),
  private.offmarket_rate_limit(text, integer, integer),
  private.fair_housing_hits(text),
  private.match_is_mutual(public.offmarket_matches),
  private.listing_is_visible(public.offmarket_listings),
  private.terms_are_visible(uuid),
  private.geo_matches(public.offmarket_listings, public.offmarket_seeker_criteria),
  private.propose_matches_for_criteria(uuid),
  private.propose_matches_for_listing(uuid),
  private._insert_match_if_fits(public.offmarket_listings, public.offmarket_seeker_criteria),
  private.stamp_offmarket_org(),
  private.protect_offmarket_fields(),
  private.enforce_fair_housing(),
  private.sync_ownership_status()
from public, anon;

grant execute on function
  private.is_platform_admin(),
  private.users_blocked(uuid, uuid),
  private.offmarket_rate_limit(text, integer, integer),
  private.fair_housing_hits(text),
  private.listing_is_visible(public.offmarket_listings),
  private.terms_are_visible(uuid),
  private.propose_matches_for_criteria(uuid),
  private.propose_matches_for_listing(uuid)
to authenticated, service_role;

-- Trigger / internal helpers stay service_role (and the table owner who fires triggers).
grant execute on function
  private.match_is_mutual(public.offmarket_matches),
  private.geo_matches(public.offmarket_listings, public.offmarket_seeker_criteria),
  private._insert_match_if_fits(public.offmarket_listings, public.offmarket_seeker_criteria),
  private.stamp_offmarket_org(),
  private.protect_offmarket_fields(),
  private.enforce_fair_housing(),
  private.sync_ownership_status()
to service_role;
