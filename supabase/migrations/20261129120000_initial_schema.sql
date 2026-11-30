-- Timeless Carat Properties: initial multi-tenant schema.
--
-- Tenancy: every business record belongs to an organization (org_id). A person can belong to several
-- organizations through memberships; each request works inside one "current" organization that the server
-- chooses from the caller's own memberships (setting app.org_id). If the caller is not a member of that
-- organization, private.current_org_id() is NULL and every org-scoped policy fails: default deny.
--
-- ABAC: inside the current organization access also depends on attributes:
--   * membership role: admin (whole organization) | landlord (only properties they own or that are listed in
--     memberships.property_ids) | tenant (only their own lease, charges, payments and tickets)
--   * relationships: property owner, the tenant on a lease, the applicant who submitted an application,
--     the sender/recipient of a message.
-- Published listings (and units open for application) are a public marketplace across organizations.
--
-- The app's server runs every query as the signed-in user (role authenticated + request.jwt.claims), so these
-- policies apply to the web app, the API routes and the AI assistant's tools alike. Money is integer cents.

create extension if not exists pgcrypto with schema extensions;

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to anon, authenticated, service_role;

-- Least privilege: nothing in public is reachable unless granted explicitly below.
revoke all on schema public from public;
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on functions from public, anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema private revoke all on functions from public;

-------------------------------------------------------------------------------
-- Generic trigger functions
-------------------------------------------------------------------------------
create or replace function private.set_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-------------------------------------------------------------------------------
-- Profiles, organizations, memberships
-------------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  username text not null check (char_length(username) between 1 and 60),
  image text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index profiles_email_key on public.profiles (lower(email));
create trigger profiles_updated_at before update on public.profiles
  for each row execute function private.set_updated_at();

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,62}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger organizations_updated_at before update on public.organizations
  for each row execute function private.set_updated_at();

create table public.memberships (
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null check (role in ('admin', 'landlord', 'tenant', 'auditor')),
  -- auditor: read-only access to the organization's audit log, nothing else.
  -- ABAC attribute: for landlords, the properties they manage (in addition to those they own).
  property_ids uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (org_id, user_id)
);
create index memberships_user_idx on public.memberships (user_id, created_at);
create trigger memberships_updated_at before update on public.memberships
  for each row execute function private.set_updated_at();

-------------------------------------------------------------------------------
-- Listings
-------------------------------------------------------------------------------
create table public.properties (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  owner uuid not null references public.profiles (id) on delete cascade,
  name text not null,
  type text not null,
  description text,
  street text,
  city text,
  state text,
  zipcode text,
  beds integer not null check (beds >= 0),
  baths real not null check (baths >= 0),
  square_feet integer not null check (square_feet >= 0),
  amenities jsonb not null default '[]'::jsonb,
  rate_nightly numeric(12, 2),
  rate_weekly numeric(12, 2),
  rate_monthly numeric(12, 2),
  seller_name text,
  seller_email text,
  seller_phone text,
  images jsonb not null default '[]'::jsonb,
  is_featured boolean not null default false,
  listing_status text not null default 'published' check (listing_status in ('published', 'draft')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index properties_org_idx on public.properties (org_id, name);
create index properties_owner_idx on public.properties (owner);
create index properties_published_idx on public.properties (listing_status, created_at desc);
create index properties_featured_idx on public.properties (created_at desc) where is_featured;

create table public.bookmarks (
  user_id uuid not null references public.profiles (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, property_id)
);
create index bookmarks_property_idx on public.bookmarks (property_id);
create index bookmarks_user_created_idx on public.bookmarks (user_id, created_at desc);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  sender uuid not null references public.profiles (id) on delete cascade,
  recipient uuid not null references public.profiles (id) on delete cascade,
  property uuid not null references public.properties (id) on delete cascade,
  name text not null,
  email text not null,
  phone text,
  body text,
  read boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index messages_recipient_idx on public.messages (recipient, read, created_at desc);
create index messages_sender_idx on public.messages (sender);
create index messages_property_idx on public.messages (property);
create index messages_org_idx on public.messages (org_id);

-------------------------------------------------------------------------------
-- Property management
-------------------------------------------------------------------------------
create table public.units (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  name text not null,
  bedrooms real not null default 1 check (bedrooms >= 0),
  bathrooms real not null default 1 check (bathrooms >= 0),
  sqft integer check (sqft >= 0),
  market_rent_cents integer not null default 0 check (market_rent_cents >= 0),
  status text not null default 'vacant' check (status in ('vacant', 'occupied', 'turnover', 'unavailable')),
  notes text,
  status_changed_at timestamptz default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index units_property_idx on public.units (property_id, name);
create index units_org_status_idx on public.units (org_id, status);

create table public.tenants (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid references public.profiles (id) on delete set null,
  first_name text not null,
  last_name text not null,
  email text,
  phone text,
  emergency_contact text,
  employer text,
  monthly_income_cents integer check (monthly_income_cents >= 0),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index tenants_org_name_idx on public.tenants (org_id, last_name, first_name);
create index tenants_user_idx on public.tenants (user_id, org_id);
create index tenants_email_idx on public.tenants (lower(email));

create table public.leases (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations (id) on delete cascade,
  unit_id bigint not null references public.units (id) on delete cascade,
  tenant_id bigint references public.tenants (id) on delete set null,
  start_date date not null,
  end_date date not null,
  rent_cents integer not null default 0 check (rent_cents >= 0),
  deposit_cents integer not null default 0 check (deposit_cents >= 0),
  due_day integer not null default 1 check (due_day between 1 and 31),
  late_fee_cents integer not null default 0 check (late_fee_cents >= 0),
  status text not null default 'active' check (status in ('upcoming', 'active', 'ended')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date >= start_date)
);
create index leases_unit_idx on public.leases (unit_id, status);
create index leases_tenant_idx on public.leases (tenant_id, status);
create index leases_org_status_end_idx on public.leases (org_id, status, end_date);

create table public.rent_charges (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations (id) on delete cascade,
  lease_id bigint not null references public.leases (id) on delete cascade,
  period text not null check (period ~ '^\d{4}-\d{2}$'),
  due_date date not null,
  amount_cents integer not null check (amount_cents > 0),
  waived boolean not null default false,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (lease_id, period)
);
create index rent_charges_org_period_idx on public.rent_charges (org_id, period);
create index rent_charges_org_due_idx on public.rent_charges (org_id, due_date) where not waived;

-- Settled money only. Online payments are inserted by the server after Stripe confirms them
-- (stripe_payment_intent_id makes that idempotent); staff record cash, cheques and other payments by hand.
create table public.payments (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations (id) on delete cascade,
  charge_id bigint not null references public.rent_charges (id) on delete cascade,
  paid_on date not null,
  amount_cents integer not null check (amount_cents > 0),
  method text not null default 'ach' check (method in ('ach', 'check', 'cash', 'card', 'other')),
  reference text,
  stripe_payment_intent_id text unique,
  stripe_checkout_session_id text unique,
  created_at timestamptz not null default now()
);
create index payments_charge_idx on public.payments (charge_id, amount_cents);
create index payments_org_paid_idx on public.payments (org_id, paid_on desc);

-- Online payments that have started but not settled (ACH takes a few business days), or that failed.
create table public.payment_attempts (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations (id) on delete cascade,
  charge_id bigint not null references public.rent_charges (id) on delete cascade,
  profile_id uuid references public.profiles (id) on delete set null,
  amount_cents integer not null check (amount_cents > 0),
  status text not null default 'pending' check (status in ('pending', 'processing', 'succeeded', 'failed', 'expired')),
  stripe_checkout_session_id text not null unique,
  stripe_payment_intent_id text,
  payment_method_type text,
  failure_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index payment_attempts_charge_idx on public.payment_attempts (charge_id);
create index payment_attempts_profile_idx on public.payment_attempts (profile_id);
create index payment_attempts_org_idx on public.payment_attempts (org_id, status);

create table public.vendors (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations (id) on delete cascade,
  name text not null,
  category text not null default 'general'
    check (category in ('plumber', 'electrician', 'hvac', 'handyman', 'cleaning', 'landscaping', 'general')),
  phone text,
  email text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index vendors_org_idx on public.vendors (org_id, name);

create table public.work_orders (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations (id) on delete cascade,
  unit_id bigint references public.units (id) on delete set null,
  tenant_id bigint references public.tenants (id) on delete set null,
  vendor_id bigint references public.vendors (id) on delete set null,
  title text not null,
  description text,
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  status text not null default 'open' check (status in ('open', 'assigned', 'in_progress', 'completed', 'cancelled')),
  cost_cents integer check (cost_cents >= 0),
  scheduled_for date,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index work_orders_org_status_idx on public.work_orders (org_id, status, created_at);
create index work_orders_tenant_idx on public.work_orders (tenant_id);
create index work_orders_unit_idx on public.work_orders (unit_id);
create index work_orders_vendor_idx on public.work_orders (vendor_id, status);

create table public.work_order_events (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations (id) on delete cascade,
  work_order_id bigint not null references public.work_orders (id) on delete cascade,
  author_role text not null default 'system' check (author_role in ('system', 'landlord', 'renter')),
  author_name text,
  kind text not null default 'comment',
  body text,
  internal boolean not null default false,
  created_at timestamptz not null default now()
);
create index work_order_events_order_idx on public.work_order_events (work_order_id, created_at);
create index work_order_events_org_idx on public.work_order_events (org_id);

create table public.applications (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations (id) on delete cascade,
  unit_id bigint references public.units (id) on delete set null,
  first_name text not null,
  last_name text not null,
  email text,
  phone text,
  employer text,
  monthly_income_cents integer check (monthly_income_cents >= 0),
  desired_move_in date,
  status text not null default 'new' check (status in ('new', 'screening', 'approved', 'declined', 'withdrawn')),
  tenant_id bigint references public.tenants (id) on delete set null,
  notes text,
  submitted_by uuid references public.profiles (id) on delete set null,
  idv_status text not null default 'not_started',
  idv_json jsonb,
  idv_checked_at timestamptz,
  income_status text not null default 'not_started',
  income_verified_cents integer,
  income_json jsonb,
  income_checked_at timestamptz,
  decision_note text,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index applications_submitted_idx on public.applications (submitted_by, created_at desc);
create index applications_unit_idx on public.applications (unit_id);
create index applications_org_status_idx on public.applications (org_id, status, created_at desc);
create index applications_tenant_idx on public.applications (tenant_id);

create table public.crm_leads (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations (id) on delete cascade,
  first_name text not null,
  last_name text not null,
  email text,
  phone text,
  source text not null default 'website',
  stage text not null default 'new' check (stage in ('new', 'contacted', 'tour', 'applied', 'won', 'lost')),
  unit_id bigint references public.units (id) on delete set null,
  budget_cents integer check (budget_cents >= 0),
  desired_move_in date,
  notes text,
  follow_up_on date,
  last_contacted_at timestamptz,
  verification_status text not null default 'unverified',
  verification_method text,
  verification_json jsonb,
  verified_at timestamptz,
  application_id bigint references public.applications (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index crm_leads_org_stage_idx on public.crm_leads (org_id, stage, follow_up_on);
create index crm_leads_email_idx on public.crm_leads (org_id, lower(email));
create index crm_leads_unit_idx on public.crm_leads (unit_id);
create index crm_leads_application_idx on public.crm_leads (application_id);

create table public.crm_activities (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations (id) on delete cascade,
  lead_id bigint not null references public.crm_leads (id) on delete cascade,
  kind text not null default 'note',
  body text,
  created_at timestamptz not null default now()
);
create index crm_activities_lead_idx on public.crm_activities (lead_id, created_at desc);
create index crm_activities_org_idx on public.crm_activities (org_id);

-- In-app notifications written by the server (database webhooks -> /api/webhooks/supabase).
create table public.notifications (
  id bigint generated always as identity primary key,
  org_id uuid references public.organizations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null,
  title text not null,
  body text,
  link text,
  read_at timestamptz,
  dedupe_key text unique,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);
create index notifications_org_idx on public.notifications (org_id);

-------------------------------------------------------------------------------
-- Attribute helpers (security definer: read memberships without recursing through RLS)
-------------------------------------------------------------------------------

-- The organization this request works in: app.org_id, but only if the caller is a member of it.
create or replace function private.current_org_id()
returns uuid language sql stable security definer set search_path = '' as $$
  select m.org_id from public.memberships m
  where m.user_id = (select auth.uid())
    and m.org_id = nullif(current_setting('app.org_id', true), '')::uuid
$$;

create or replace function private.org_role()
returns text language sql stable security definer set search_path = '' as $$
  select m.role from public.memberships m
  where m.user_id = (select auth.uid())
    and m.org_id = nullif(current_setting('app.org_id', true), '')::uuid
$$;

create or replace function private.is_org_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select private.org_role()) = 'admin', false)
$$;

-- Admins and landlords of the current organization ("management").
create or replace function private.is_org_manager()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select private.org_role()) in ('admin', 'landlord'), false)
$$;

-- Properties the caller may manage in the current organization:
-- admin -> all; landlord -> owned or assigned (memberships.property_ids); everyone else -> none.
create or replace function private.managed_property_ids()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select p.id from public.properties p
  join public.memberships m on m.org_id = p.org_id and m.user_id = (select auth.uid())
  where p.org_id = nullif(current_setting('app.org_id', true), '')::uuid
    and (m.role = 'admin' or (m.role = 'landlord' and (p.owner = m.user_id or p.id = any (m.property_ids))))
$$;

create or replace function private.managed_unit_ids()
returns setof bigint language sql stable security definer set search_path = '' as $$
  select u.id from public.units u where u.property_id in (select private.managed_property_ids())
$$;

-- Tenant records linked to the caller in the current organization.
create or replace function private.my_tenant_ids()
returns setof bigint language sql stable security definer set search_path = '' as $$
  select t.id from public.tenants t
  where t.user_id = (select auth.uid())
    and t.org_id = nullif(current_setting('app.org_id', true), '')::uuid
$$;

create or replace function private.my_unit_ids()
returns setof bigint language sql stable security definer set search_path = '' as $$
  select l.unit_id from public.leases l where l.tenant_id in (select private.my_tenant_ids())
$$;

create or replace function private.my_charge_ids()
returns setof bigint language sql stable security definer set search_path = '' as $$
  select c.id from public.rent_charges c
  join public.leases l on l.id = c.lease_id
  where l.tenant_id in (select private.my_tenant_ids())
$$;

create or replace function private.my_work_order_ids()
returns setof bigint language sql stable security definer set search_path = '' as $$
  select w.id from public.work_orders w where w.tenant_id in (select private.my_tenant_ids())
$$;

-- Tenants on leases of units the caller manages (landlords see only their own renters).
create or replace function private.managed_tenant_ids()
returns setof bigint language sql stable security definer set search_path = '' as $$
  select l.tenant_id from public.leases l
  where l.unit_id in (select private.managed_unit_ids()) and l.tenant_id is not null
$$;


-- updated_at triggers
do $$
declare t text;
begin
  foreach t in array array['properties', 'messages', 'units', 'tenants', 'leases', 'rent_charges', 'payment_attempts',
    'vendors', 'work_orders', 'applications', 'crm_leads']
  loop
    execute format('create trigger %I before update on public.%I for each row execute function private.set_updated_at()',
      t || '_updated_at', t);
  end loop;
end $$;

-------------------------------------------------------------------------------
-- Tenant stamping: org_id comes from the parent row (or the current organization), never from the client,
-- and can never change afterwards.
-------------------------------------------------------------------------------
create or replace function private.stamp_org_id()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid;
  v_new jsonb;
begin
  if tg_op = 'UPDATE' then
    if new.org_id is distinct from old.org_id then
      raise exception 'org_id cannot change' using errcode = '42501';
    end if;
    return new;
  end if;
  v_new := to_jsonb(new);
  v_org := case tg_table_name
    when 'units' then (select p.org_id from public.properties p where p.id = (v_new ->> 'property_id')::uuid)
    when 'messages' then (select p.org_id from public.properties p where p.id = (v_new ->> 'property')::uuid)
    when 'leases' then (select u.org_id from public.units u where u.id = (v_new ->> 'unit_id')::bigint)
    when 'rent_charges' then (select l.org_id from public.leases l where l.id = (v_new ->> 'lease_id')::bigint)
    when 'payments' then (select c.org_id from public.rent_charges c where c.id = (v_new ->> 'charge_id')::bigint)
    when 'payment_attempts' then (select c.org_id from public.rent_charges c where c.id = (v_new ->> 'charge_id')::bigint)
    when 'work_order_events' then (select w.org_id from public.work_orders w where w.id = (v_new ->> 'work_order_id')::bigint)
    when 'crm_activities' then (select l.org_id from public.crm_leads l where l.id = (v_new ->> 'lead_id')::bigint)
    when 'work_orders' then (select u.org_id from public.units u where u.id = (v_new ->> 'unit_id')::bigint)
    when 'applications' then (select u.org_id from public.units u where u.id = (v_new ->> 'unit_id')::bigint)
    else null
  end;
  -- Roots (properties, tenants, vendors, crm_leads) and unit-less tickets/applications use the current org.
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

do $$
declare t text;
begin
  foreach t in array array['properties', 'messages', 'units', 'tenants', 'leases', 'rent_charges', 'payments',
    'payment_attempts', 'vendors', 'work_orders', 'work_order_events', 'applications', 'crm_leads', 'crm_activities']
  loop
    execute format('create trigger %I before insert or update of org_id on public.%I for each row execute function private.stamp_org_id()',
      t || '_00_stamp_org', t);
  end loop;
end $$;

-- Children must stay in their parent's organization (defence in depth against cross-tenant foreign keys).
create or replace function private.check_same_org()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v jsonb := to_jsonb(new);
  v_org uuid := new.org_id;
begin
  if (v ->> 'tenant_id') is not null
     and not exists (select 1 from public.tenants t where t.id = (v ->> 'tenant_id')::bigint and t.org_id = v_org) then
    raise exception 'Tenant belongs to another organization' using errcode = '42501';
  end if;
  if (v ->> 'vendor_id') is not null
     and not exists (select 1 from public.vendors x where x.id = (v ->> 'vendor_id')::bigint and x.org_id = v_org) then
    raise exception 'Vendor belongs to another organization' using errcode = '42501';
  end if;
  if tg_table_name = 'crm_leads' and (v ->> 'unit_id') is not null
     and not exists (select 1 from public.units u where u.id = (v ->> 'unit_id')::bigint and u.org_id = v_org) then
    raise exception 'Unit belongs to another organization' using errcode = '42501';
  end if;
  if (v ->> 'application_id') is not null
     and not exists (select 1 from public.applications x where x.id = (v ->> 'application_id')::bigint and x.org_id = v_org) then
    raise exception 'Application belongs to another organization' using errcode = '42501';
  end if;
  return new;
end;
$$;
do $$
declare t text;
begin
  foreach t in array array['leases', 'work_orders', 'crm_leads', 'applications']
  loop
    execute format('create trigger %I before insert or update on public.%I for each row execute function private.check_same_org()',
      t || '_01_same_org', t);
  end loop;
end $$;

-------------------------------------------------------------------------------
-- Auth hooks
-------------------------------------------------------------------------------
create or replace function private.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email, username)
  values (
    new.id,
    lower(coalesce(new.email, '')),
    left(coalesce(nullif(trim(new.raw_user_meta_data ->> 'username'), ''), split_part(coalesce(new.email, 'member'), '@', 1)), 60)
  )
  on conflict (id) do nothing;
  return new;
end;
$$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.handle_new_user();

create or replace function private.handle_user_email_change()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.email is distinct from old.email and new.email is not null then
    update public.profiles set email = lower(new.email) where id = new.id;
  end if;
  return new;
end;
$$;
create trigger on_auth_user_email_changed after update of email on auth.users
  for each row execute function private.handle_user_email_change();

-- Users edit their own display name and picture; email follows Supabase Auth.
create or replace function private.protect_profile_fields()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user in ('authenticated', 'anon') and new.email is distinct from old.email then
    raise exception 'Change your email through account settings' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger profiles_protect before update on public.profiles
  for each row execute function private.protect_profile_fields();

-- Links tenant records to the signed-in user by confirmed email and gives them a tenant membership there.
-- Called by the server at sign-in (service role) so tenants never match records by an unverified address.
create or replace function private.link_tenant_accounts(p_user uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_email text;
  v_count integer;
begin
  select lower(u.email) into v_email from auth.users u where u.id = p_user and u.email_confirmed_at is not null;
  if v_email is null then return 0; end if;
  update public.tenants set user_id = p_user where user_id is null and lower(email) = v_email;
  get diagnostics v_count = row_count;
  insert into public.memberships (org_id, user_id, role)
  select distinct t.org_id, p_user, 'tenant' from public.tenants t where t.user_id = p_user
  on conflict (org_id, user_id) do nothing;
  return v_count;
end;
$$;
revoke all on function private.link_tenant_accounts(uuid) from public, anon, authenticated;
grant execute on function private.link_tenant_accounts(uuid) to service_role;

-- True when Supabase Auth has confirmed that this user owns this address (for ADMIN_EMAILS bootstrap).
create or replace function private.email_confirmed(p_user uuid, p_email text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.users u
    where u.id = p_user and u.email_confirmed_at is not null and lower(u.email) = lower(p_email)
  )
$$;
revoke all on function private.email_confirmed(uuid, text) from public, anon, authenticated;
grant execute on function private.email_confirmed(uuid, text) to service_role;

-------------------------------------------------------------------------------
-- Field protection for non-management callers
-------------------------------------------------------------------------------
create or replace function private.protect_work_order_fields()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user in ('authenticated', 'anon') and not private.is_org_manager() then
    if tg_op = 'INSERT' then
      new.status := 'open';
      new.vendor_id := null;
      new.cost_cents := null;
      new.scheduled_for := null;
      new.completed_at := null;
    elsif old.status <> 'open' or new.status <> 'cancelled'
      or (to_jsonb(new) - 'status' - 'updated_at') <> (to_jsonb(old) - 'status' - 'updated_at') then
      raise exception 'Only management can change this ticket' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;
create trigger work_orders_protect before insert or update on public.work_orders
  for each row execute function private.protect_work_order_fields();

create or replace function private.protect_application_fields()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user in ('authenticated', 'anon') and not private.is_org_manager() then
    if tg_op = 'INSERT' then
      new.status := 'new';
      new.tenant_id := null;
      new.idv_status := 'not_started';
      new.idv_json := null;
      new.idv_checked_at := null;
      new.income_status := 'not_started';
      new.income_verified_cents := null;
      new.income_json := null;
      new.income_checked_at := null;
      new.decision_note := null;
      new.decided_at := null;
    elsif old.status not in ('new', 'screening') or new.status <> 'withdrawn'
      or (to_jsonb(new) - 'status' - 'updated_at') <> (to_jsonb(old) - 'status' - 'updated_at') then
      raise exception 'Only management can change this application' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;
create trigger applications_protect before insert or update on public.applications
  for each row execute function private.protect_application_fields();

-- An online application moves the matching lead in the same organization to "applied".
create or replace function private.link_application_to_lead()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_lead bigint;
begin
  if new.email is null or new.submitted_by is null then return new; end if;
  select l.id into v_lead from public.crm_leads l
  where l.org_id = new.org_id and lower(l.email) = lower(new.email) and l.application_id is null
  order by l.created_at desc limit 1;
  if v_lead is not null then
    update public.crm_leads set application_id = new.id, stage = 'applied' where id = v_lead;
    insert into public.crm_activities (org_id, lead_id, kind, body) values (new.org_id, v_lead, 'stage', 'Submitted an application online');
  end if;
  return new;
end;
$$;
create trigger applications_link_lead after insert on public.applications
  for each row execute function private.link_application_to_lead();

-------------------------------------------------------------------------------
-- Server-only tables (private schema, no client grants, RLS on with no policies)
-------------------------------------------------------------------------------
-- Linked Plaid Items. The access token is sealed by the app (AES-256-GCM, key outside the database) and the
-- ciphertext is kept in Supabase Vault; this table only holds the Vault secret id.
create table private.plaid_items (
  id bigint generated always as identity primary key,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  org_id uuid references public.organizations (id) on delete set null,
  application_id bigint references public.applications (id) on delete set null,
  item_id text not null unique,
  access_token_secret_id uuid not null,
  institution_name text,
  products text[] not null default '{}',
  purpose text not null check (purpose in ('applicant_identity', 'applicant_income', 'lead_identity', 'bank_link')),
  created_at timestamptz not null default now(),
  removed_at timestamptz
);
create index plaid_items_profile_idx on private.plaid_items (profile_id);
create index plaid_items_org_idx on private.plaid_items (org_id);
create index plaid_items_application_idx on private.plaid_items (application_id);

create table private.applicant_checks (
  id bigint generated always as identity primary key,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('identity', 'income')),
  status text not null check (char_length(status) <= 40),
  result_enc bytea not null,       -- pgp_sym_encrypt(result::text) with the Vault key pii_encryption_key
  checked_at timestamptz not null default now()
);
create index applicant_checks_profile_idx on private.applicant_checks (profile_id, kind, checked_at desc);

create table private.stripe_events (
  id text primary key,
  type text not null,
  received_at timestamptz not null default now()
);

create table private.rate_limits (
  key text not null,
  window_start timestamptz not null,
  hits integer not null default 0,
  primary key (key, window_start)
);
create index rate_limits_window_idx on private.rate_limits (window_start);

alter table private.plaid_items enable row level security;
alter table private.applicant_checks enable row level security;
alter table private.stripe_events enable row level security;
alter table private.rate_limits enable row level security;
revoke all on all tables in schema private from anon, authenticated;

create or replace function private.rate_limit_hit(p_key text, p_max integer, p_window_seconds integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_window timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  v_hits integer;
begin
  insert into private.rate_limits as r (key, window_start, hits)
  values (p_key, v_window, 1)
  on conflict (key, window_start) do update set hits = r.hits + 1
  returning hits into v_hits;
  if random() < 0.02 then
    delete from private.rate_limits where window_start < now() - interval '1 day';
  end if;
  return v_hits <= p_max;
end;
$$;
revoke all on function private.rate_limit_hit(text, integer, integer) from public, anon, authenticated;
grant execute on function private.rate_limit_hit(text, integer, integer) to service_role;

-------------------------------------------------------------------------------
-- Row Level Security (default deny: a table with RLS and no matching policy returns nothing)
-------------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['profiles', 'organizations', 'memberships', 'properties', 'bookmarks', 'messages', 'units',
    'tenants', 'leases', 'rent_charges', 'payments', 'payment_attempts', 'vendors', 'work_orders', 'work_order_events',
    'applications', 'crm_leads', 'crm_activities', 'notifications']
  loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- profiles: yourself, plus the members of the organization you are working in.
create policy "profiles: self or same org" on public.profiles for select to authenticated
  using (
    id = (select auth.uid())
    or id in (select m.user_id from public.memberships m where m.org_id = (select private.current_org_id()))
  );
create policy "profiles: update self" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- organizations: members read; admins rename.
create policy "organizations: members read" on public.organizations for select to authenticated
  using (id in (select m.org_id from public.memberships m where m.user_id = (select auth.uid())));
create policy "organizations: admin update" on public.organizations for update to authenticated
  using (id = (select private.current_org_id()) and (select private.is_org_admin()))
  with check (id = (select private.current_org_id()) and (select private.is_org_admin()));

-- memberships: your own rows; admins manage the current organization's.
create policy "memberships: own" on public.memberships for select to authenticated
  using (user_id = (select auth.uid()));
create policy "memberships: admin read org" on public.memberships for select to authenticated
  using (org_id = (select private.current_org_id()) and (select private.is_org_admin()));
create policy "memberships: admin insert" on public.memberships for insert to authenticated
  with check (org_id = (select private.current_org_id()) and (select private.is_org_admin()));
create policy "memberships: admin update" on public.memberships for update to authenticated
  using (org_id = (select private.current_org_id()) and (select private.is_org_admin()))
  with check (org_id = (select private.current_org_id()) and (select private.is_org_admin()));
create policy "memberships: admin delete" on public.memberships for delete to authenticated
  using (org_id = (select private.current_org_id()) and (select private.is_org_admin()) and user_id <> (select auth.uid()));

-- properties: public marketplace for published listings; management per ABAC.
create policy "properties: public published" on public.properties for select to anon, authenticated
  using (listing_status = 'published');
create policy "properties: managed read" on public.properties for select to authenticated
  using (id in (select private.managed_property_ids()));
create policy "properties: manager insert" on public.properties for insert to authenticated
  with check (owner = (select auth.uid()) and org_id = (select private.current_org_id()) and (select private.is_org_manager()));
create policy "properties: managed update" on public.properties for update to authenticated
  using (id in (select private.managed_property_ids()))
  with check (org_id = (select private.current_org_id()));
create policy "properties: managed delete" on public.properties for delete to authenticated
  using (id in (select private.managed_property_ids()));

create policy "bookmarks: own" on public.bookmarks for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy "messages: participants read" on public.messages for select to authenticated
  using (sender = (select auth.uid()) or recipient = (select auth.uid()));
create policy "messages: send as self to listing owner" on public.messages for insert to authenticated
  with check (
    sender = (select auth.uid())
    and exists (select 1 from public.properties p where p.id = property and p.owner = recipient and p.listing_status = 'published')
  );
create policy "messages: recipient update" on public.messages for update to authenticated
  using (recipient = (select auth.uid())) with check (recipient = (select auth.uid()));
create policy "messages: recipient delete" on public.messages for delete to authenticated
  using (recipient = (select auth.uid()));

create policy "units: available on published listings" on public.units for select to anon, authenticated
  using (
    status in ('vacant', 'turnover')
    and exists (select 1 from public.properties p where p.id = property_id and p.listing_status = 'published')
  );
create policy "units: managed" on public.units for all to authenticated
  using (property_id in (select private.managed_property_ids()))
  with check (property_id in (select private.managed_property_ids()));
create policy "units: tenant reads own" on public.units for select to authenticated
  using (id in (select private.my_unit_ids()));

create policy "tenants: admin all" on public.tenants for all to authenticated
  using (org_id = (select private.current_org_id()) and (select private.is_org_admin()))
  with check (org_id = (select private.current_org_id()) and (select private.is_org_admin()));
create policy "tenants: landlord reads own renters" on public.tenants for select to authenticated
  using (id in (select private.managed_tenant_ids()));
create policy "tenants: self" on public.tenants for select to authenticated
  using (id in (select private.my_tenant_ids()));

create policy "leases: managed" on public.leases for all to authenticated
  using (unit_id in (select private.managed_unit_ids()))
  with check (unit_id in (select private.managed_unit_ids()));
create policy "leases: tenant reads own" on public.leases for select to authenticated
  using (tenant_id in (select private.my_tenant_ids()));

create policy "rent_charges: managed" on public.rent_charges for all to authenticated
  using (lease_id in (select l.id from public.leases l where l.unit_id in (select private.managed_unit_ids())))
  with check (lease_id in (select l.id from public.leases l where l.unit_id in (select private.managed_unit_ids())));
create policy "rent_charges: tenant reads own" on public.rent_charges for select to authenticated
  using (id in (select private.my_charge_ids()));

create policy "payments: managed" on public.payments for all to authenticated
  using (charge_id in (select c.id from public.rent_charges c join public.leases l on l.id = c.lease_id
                       where l.unit_id in (select private.managed_unit_ids())))
  with check (charge_id in (select c.id from public.rent_charges c join public.leases l on l.id = c.lease_id
                            where l.unit_id in (select private.managed_unit_ids())));
create policy "payments: tenant reads own" on public.payments for select to authenticated
  using (charge_id in (select private.my_charge_ids()));

create policy "payment_attempts: payer or manager reads" on public.payment_attempts for select to authenticated
  using (
    profile_id = (select auth.uid())
    or charge_id in (select private.my_charge_ids())
    or charge_id in (select c.id from public.rent_charges c join public.leases l on l.id = c.lease_id
                     where l.unit_id in (select private.managed_unit_ids()))
  );

create policy "vendors: managers" on public.vendors for all to authenticated
  using (org_id = (select private.current_org_id()) and (select private.is_org_manager()))
  with check (org_id = (select private.current_org_id()) and (select private.is_org_manager()));
create policy "vendors: tenant reads assigned" on public.vendors for select to authenticated
  using (exists (select 1 from public.work_orders w where w.vendor_id = vendors.id and w.id in (select private.my_work_order_ids())));

create policy "work_orders: managed" on public.work_orders for all to authenticated
  using (
    org_id = (select private.current_org_id())
    and (unit_id in (select private.managed_unit_ids()) or (unit_id is null and (select private.is_org_admin())))
  )
  with check (
    org_id = (select private.current_org_id())
    and (unit_id in (select private.managed_unit_ids()) or (unit_id is null and (select private.is_org_admin())))
  );
create policy "work_orders: tenant reads own" on public.work_orders for select to authenticated
  using (tenant_id in (select private.my_tenant_ids()));
create policy "work_orders: tenant files own" on public.work_orders for insert to authenticated
  with check (tenant_id in (select private.my_tenant_ids()) and unit_id in (select private.my_unit_ids()));
create policy "work_orders: tenant withdraws own" on public.work_orders for update to authenticated
  using (tenant_id in (select private.my_tenant_ids()))
  with check (tenant_id in (select private.my_tenant_ids()));

create policy "work_order_events: managed" on public.work_order_events for all to authenticated
  using (work_order_id in (select w.id from public.work_orders w where w.org_id = (select private.current_org_id())
         and (w.unit_id in (select private.managed_unit_ids()) or (w.unit_id is null and (select private.is_org_admin())))))
  with check (work_order_id in (select w.id from public.work_orders w where w.org_id = (select private.current_org_id())
         and (w.unit_id in (select private.managed_unit_ids()) or (w.unit_id is null and (select private.is_org_admin())))));
create policy "work_order_events: tenant reads public thread" on public.work_order_events for select to authenticated
  using (not internal and work_order_id in (select private.my_work_order_ids()));
create policy "work_order_events: tenant comments" on public.work_order_events for insert to authenticated
  with check (not internal and author_role = 'renter' and work_order_id in (select private.my_work_order_ids()));

create policy "applications: managed" on public.applications for all to authenticated
  using (
    org_id = (select private.current_org_id())
    and ((select private.is_org_admin()) or unit_id in (select private.managed_unit_ids()))
  )
  with check (
    org_id = (select private.current_org_id())
    and ((select private.is_org_admin()) or unit_id in (select private.managed_unit_ids()))
  );
create policy "applications: applicant reads own" on public.applications for select to authenticated
  using (submitted_by = (select auth.uid()));
create policy "applications: applicant submits" on public.applications for insert to authenticated
  with check (submitted_by = (select auth.uid()));
create policy "applications: applicant withdraws" on public.applications for update to authenticated
  using (submitted_by = (select auth.uid())) with check (submitted_by = (select auth.uid()));

create policy "crm_leads: managers" on public.crm_leads for all to authenticated
  using (
    org_id = (select private.current_org_id())
    and ((select private.is_org_admin()) or ((select private.is_org_manager()) and unit_id in (select private.managed_unit_ids())))
  )
  with check (
    org_id = (select private.current_org_id())
    and ((select private.is_org_admin()) or ((select private.is_org_manager()) and unit_id in (select private.managed_unit_ids())))
  );
create policy "crm_activities: managers" on public.crm_activities for all to authenticated
  using (lead_id in (select l.id from public.crm_leads l))
  with check (lead_id in (select l.id from public.crm_leads l));

create policy "notifications: own" on public.notifications for select to authenticated
  using (user_id = (select auth.uid()));
create policy "notifications: mark read" on public.notifications for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-------------------------------------------------------------------------------
-- Grants (RLS decides rows; these decide which statements exist at all)
-------------------------------------------------------------------------------
grant select on public.properties, public.units to anon;
grant select, update (username, image, updated_at) on public.profiles to authenticated;
grant select, update (name, updated_at) on public.organizations to authenticated;
grant select, insert, update, delete on
  public.memberships, public.properties, public.bookmarks, public.messages, public.units, public.tenants, public.leases,
  public.rent_charges, public.payments, public.vendors, public.work_orders, public.work_order_events,
  public.applications, public.crm_leads, public.crm_activities
  to authenticated;
grant select on public.payment_attempts to authenticated;
grant select, update (read_at) on public.notifications to authenticated;

grant all on all tables in schema public to service_role;
grant all on all tables in schema private to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;
grant usage, select on all sequences in schema private to service_role;

revoke all on all functions in schema private from public;
grant execute on function private.current_org_id(), private.org_role(), private.is_org_admin(), private.is_org_manager(),
  private.managed_property_ids(), private.managed_unit_ids(), private.my_tenant_ids(), private.my_unit_ids(),
  private.my_charge_ids(), private.my_work_order_ids(), private.managed_tenant_ids()
  to authenticated, service_role;
grant execute on all functions in schema private to service_role;
