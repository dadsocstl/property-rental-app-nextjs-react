-- Timeless Carat Properties: initial schema.
--
-- Mirrors the entities the app already uses (listings, units, tenants, leases, rent, payments, maintenance,
-- applications, CRM, messages, bookmarks) with Row Level Security on every table.
--
-- Roles used by the policies:
--   * anon / authenticated - Supabase API roles. The app's server also switches to them per request
--     (SET LOCAL ROLE + request.jwt.claims) so these policies apply to every query it makes for a user.
--   * owner   - the profile that listed a property (properties.owner).
--   * tenant  - a profile linked to a tenants row (tenants.user_id, or the same verified email).
--   * admin   - profiles.role = 'admin': management / landlord staff who run the portfolio.
--   * service_role - server-only (Stripe webhook, Plaid, admin bootstrap). Bypasses RLS; never sent to browsers.
--
-- Money is integer cents. Dates are `date`; event times are `timestamptz`.

create extension if not exists pgcrypto with schema extensions;

-- Functions and server-only tables live in a schema that is not exposed through the Data API.
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to anon, authenticated, service_role;

-------------------------------------------------------------------------------
-- Profiles (one per auth user)
-------------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  username text not null check (char_length(username) between 1 and 60),
  image text,
  role text not null default 'user' check (role in ('user', 'admin')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index profiles_email_key on public.profiles (lower(email));

-------------------------------------------------------------------------------
-- Helpers (security definer so policies can read roles without recursing through RLS)
-------------------------------------------------------------------------------
create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.role = 'admin'
  );
$$;

create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- New auth users get a profile. The display name comes from sign-up metadata (cosmetic only; never used for access).
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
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

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- Keep the profile email in step once Supabase Auth confirms an email change.
create or replace function private.handle_user_email_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.email is distinct from old.email and new.email is not null then
    update public.profiles set email = lower(new.email) where id = new.id;
  end if;
  return new;
end;
$$;

create trigger on_auth_user_email_changed
  after update of email on auth.users
  for each row execute function private.handle_user_email_change();

-- Only admins (or the server) can change a role; users can edit their own name and picture only.
create or replace function private.protect_profile_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') and not private.is_admin() then
    if new.role is distinct from old.role then
      raise exception 'Only an administrator can change roles' using errcode = '42501';
    end if;
    if new.email is distinct from old.email then
      raise exception 'Change your email through account settings' using errcode = '42501';
    end if;
  end if;
  if new.id is distinct from old.id then
    raise exception 'Profile id cannot change' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger profiles_protect before update on public.profiles
  for each row execute function private.protect_profile_fields();
create trigger profiles_updated_at before update on public.profiles
  for each row execute function private.set_updated_at();

-------------------------------------------------------------------------------
-- Listings
-------------------------------------------------------------------------------
create table public.properties (
  id uuid primary key default gen_random_uuid(),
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
create index properties_owner_idx on public.properties (owner);
create index properties_published_idx on public.properties (listing_status, created_at desc);
create index properties_featured_idx on public.properties (created_at desc) where is_featured;
create trigger properties_updated_at before update on public.properties
  for each row execute function private.set_updated_at();

create table public.bookmarks (
  user_id uuid not null references public.profiles (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, property_id)
);
create index bookmarks_property_idx on public.bookmarks (property_id);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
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
create index messages_recipient_idx on public.messages (recipient, read);
create index messages_sender_idx on public.messages (sender);
create index messages_property_idx on public.messages (property);
create trigger messages_updated_at before update on public.messages
  for each row execute function private.set_updated_at();

-------------------------------------------------------------------------------
-- Property management
-------------------------------------------------------------------------------
create table public.units (
  id bigint generated always as identity primary key,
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
create index units_property_idx on public.units (property_id);
create index units_status_idx on public.units (status);
create trigger units_updated_at before update on public.units
  for each row execute function private.set_updated_at();

create table public.tenants (
  id bigint generated always as identity primary key,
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
create index tenants_user_idx on public.tenants (user_id);
create index tenants_email_idx on public.tenants (lower(email));
create trigger tenants_updated_at before update on public.tenants
  for each row execute function private.set_updated_at();

create table public.leases (
  id bigint generated always as identity primary key,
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
create trigger leases_updated_at before update on public.leases
  for each row execute function private.set_updated_at();

create table public.rent_charges (
  id bigint generated always as identity primary key,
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
create index rent_charges_due_idx on public.rent_charges (due_date);
create trigger rent_charges_updated_at before update on public.rent_charges
  for each row execute function private.set_updated_at();

-- Settled money only. Online payments are inserted by the server after Stripe confirms them
-- (stripe_payment_intent_id makes that idempotent); staff record cash, cheques and other payments by hand.
create table public.payments (
  id bigint generated always as identity primary key,
  charge_id bigint not null references public.rent_charges (id) on delete cascade,
  paid_on date not null,
  amount_cents integer not null check (amount_cents > 0),
  method text not null default 'ach' check (method in ('ach', 'check', 'cash', 'card', 'other')),
  reference text,
  stripe_payment_intent_id text unique,
  stripe_checkout_session_id text unique,
  created_at timestamptz not null default now()
);
create index payments_charge_idx on public.payments (charge_id);

-- Online payments that have started but not settled (ACH takes a few business days), or that failed.
create table public.payment_attempts (
  id bigint generated always as identity primary key,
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
create trigger payment_attempts_updated_at before update on public.payment_attempts
  for each row execute function private.set_updated_at();

create table public.vendors (
  id bigint generated always as identity primary key,
  name text not null,
  category text not null default 'general'
    check (category in ('plumber', 'electrician', 'hvac', 'handyman', 'cleaning', 'landscaping', 'general')),
  phone text,
  email text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger vendors_updated_at before update on public.vendors
  for each row execute function private.set_updated_at();

create table public.work_orders (
  id bigint generated always as identity primary key,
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
create index work_orders_status_idx on public.work_orders (status);
create index work_orders_tenant_idx on public.work_orders (tenant_id);
create index work_orders_unit_idx on public.work_orders (unit_id);
create index work_orders_vendor_idx on public.work_orders (vendor_id);
create trigger work_orders_updated_at before update on public.work_orders
  for each row execute function private.set_updated_at();

create table public.work_order_events (
  id bigint generated always as identity primary key,
  work_order_id bigint not null references public.work_orders (id) on delete cascade,
  author_role text not null default 'system' check (author_role in ('system', 'landlord', 'renter')),
  author_name text,
  kind text not null default 'comment',
  body text,
  internal boolean not null default false,
  created_at timestamptz not null default now()
);
create index work_order_events_order_idx on public.work_order_events (work_order_id, created_at);

create table public.applications (
  id bigint generated always as identity primary key,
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
create index applications_submitted_idx on public.applications (submitted_by);
create index applications_unit_idx on public.applications (unit_id);
create index applications_status_idx on public.applications (status);
create index applications_tenant_idx on public.applications (tenant_id);
create trigger applications_updated_at before update on public.applications
  for each row execute function private.set_updated_at();

create table public.crm_leads (
  id bigint generated always as identity primary key,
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
create index crm_leads_stage_idx on public.crm_leads (stage);
create index crm_leads_email_idx on public.crm_leads (lower(email));
create index crm_leads_unit_idx on public.crm_leads (unit_id);
create index crm_leads_application_idx on public.crm_leads (application_id);
create trigger crm_leads_updated_at before update on public.crm_leads
  for each row execute function private.set_updated_at();

create table public.crm_activities (
  id bigint generated always as identity primary key,
  lead_id bigint not null references public.crm_leads (id) on delete cascade,
  kind text not null default 'note',
  body text,
  created_at timestamptz not null default now()
);
create index crm_activities_lead_idx on public.crm_activities (lead_id, created_at desc);

-------------------------------------------------------------------------------
-- Server-only tables (private schema; no grants to anon/authenticated, RLS on with no policies)
-------------------------------------------------------------------------------

-- Plaid Items the app keeps linked. access_token is AES-256-GCM ciphertext produced by the server with
-- PLAID_TOKEN_ENCRYPTION_KEY; the plaintext token never reaches the database or a browser.
create table private.plaid_items (
  id bigint generated always as identity primary key,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  application_id bigint references public.applications (id) on delete set null,
  item_id text not null unique,
  access_token_ciphertext text not null,
  institution_name text,
  products text[] not null default '{}',
  purpose text not null check (purpose in ('applicant_identity', 'applicant_income', 'lead_identity', 'bank_link')),
  created_at timestamptz not null default now(),
  removed_at timestamptz
);
create index plaid_items_profile_idx on private.plaid_items (profile_id);

-- Identity and income results the server read from Plaid for an applicant. submitApplication copies the latest
-- ones onto the application, so an applicant can never supply their own verification result.
create table private.applicant_checks (
  id bigint generated always as identity primary key,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('identity', 'income')),
  status text not null,
  result jsonb not null,
  checked_at timestamptz not null default now()
);
create index applicant_checks_profile_idx on private.applicant_checks (profile_id, kind, checked_at desc);

-- Stripe event ids already processed, so retried webhooks are no-ops.
create table private.stripe_events (
  id text primary key,
  type text not null,
  received_at timestamptz not null default now()
);

-- Fixed-window request counters for the payment, Plaid and voice routes.
create table private.rate_limits (
  key text not null,
  window_start timestamptz not null,
  hits integer not null default 0,
  primary key (key, window_start)
);

alter table private.plaid_items enable row level security;
alter table private.stripe_events enable row level security;
alter table private.applicant_checks enable row level security;
alter table private.rate_limits enable row level security;
revoke all on all tables in schema private from anon, authenticated;

-- Returns true while `key` is under `max_hits` in the current window. Server only.
create or replace function private.rate_limit_hit(p_key text, p_max integer, p_window_seconds integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_window timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  v_hits integer;
begin
  insert into private.rate_limits as r (key, window_start, hits)
  values (p_key, v_window, 1)
  on conflict (key, window_start) do update set hits = r.hits + 1
  returning hits into v_hits;
  delete from private.rate_limits where window_start < now() - interval '1 day';
  return v_hits <= p_max;
end;
$$;
revoke all on function private.rate_limit_hit(text, integer, integer) from public, anon, authenticated;
grant execute on function private.rate_limit_hit(text, integer, integer) to service_role;

-------------------------------------------------------------------------------
-- Tenant scoping helpers
-------------------------------------------------------------------------------

-- Tenant rows that belong to the signed-in user: linked explicitly, or by the user's confirmed auth email.
create or replace function private.my_tenant_ids()
returns setof bigint
language sql
stable
security definer
set search_path = ''
as $$
  select t.id from public.tenants t
  where (select auth.uid()) is not null
    and (
      t.user_id = (select auth.uid())
      or (t.email is not null and lower(t.email) = (
        select lower(u.email) from auth.users u
        where u.id = (select auth.uid()) and u.email_confirmed_at is not null
      ))
    );
$$;

create or replace function private.my_unit_ids()
returns setof bigint
language sql
stable
security definer
set search_path = ''
as $$
  select l.unit_id from public.leases l where l.tenant_id in (select private.my_tenant_ids());
$$;

create or replace function private.my_charge_ids()
returns setof bigint
language sql
stable
security definer
set search_path = ''
as $$
  select c.id from public.rent_charges c
  join public.leases l on l.id = c.lease_id
  where l.tenant_id in (select private.my_tenant_ids());
$$;

create or replace function private.my_work_order_ids()
returns setof bigint
language sql
stable
security definer
set search_path = ''
as $$
  select w.id from public.work_orders w where w.tenant_id in (select private.my_tenant_ids());
$$;

revoke all on function private.is_admin(), private.my_tenant_ids(), private.my_unit_ids(),
  private.my_charge_ids(), private.my_work_order_ids() from public;
grant execute on function private.is_admin(), private.my_tenant_ids(), private.my_unit_ids(),
  private.my_charge_ids(), private.my_work_order_ids() to anon, authenticated, service_role;

-- Tenants may only withdraw their own open tickets; everything else on a ticket is management's to change.
create or replace function private.protect_work_order_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') and not private.is_admin() then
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

-- Applicants cannot set their own verification results or decision; the server writes those after
-- reading them from Plaid, and staff record the decision. A non-admin update may only withdraw.
create or replace function private.protect_application_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') and not private.is_admin() then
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

-------------------------------------------------------------------------------
-- Row Level Security
-------------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.properties enable row level security;
alter table public.bookmarks enable row level security;
alter table public.messages enable row level security;
alter table public.units enable row level security;
alter table public.tenants enable row level security;
alter table public.leases enable row level security;
alter table public.rent_charges enable row level security;
alter table public.payments enable row level security;
alter table public.payment_attempts enable row level security;
alter table public.vendors enable row level security;
alter table public.work_orders enable row level security;
alter table public.work_order_events enable row level security;
alter table public.applications enable row level security;
alter table public.crm_leads enable row level security;
alter table public.crm_activities enable row level security;

-- profiles: you see and edit yourself; admins see and manage everyone. Rows are created by the auth trigger.
create policy "profiles: read own or admin" on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select private.is_admin()));
create policy "profiles: update own or admin" on public.profiles for update to authenticated
  using (id = (select auth.uid()) or (select private.is_admin()))
  with check (id = (select auth.uid()) or (select private.is_admin()));

-- properties: published listings are public; owners manage their own; admins manage all.
create policy "properties: public read published" on public.properties for select to anon, authenticated
  using (listing_status = 'published' or owner = (select auth.uid()) or (select private.is_admin()));
create policy "properties: owner insert" on public.properties for insert to authenticated
  with check (owner = (select auth.uid()));
create policy "properties: owner or admin update" on public.properties for update to authenticated
  using (owner = (select auth.uid()) or (select private.is_admin()))
  with check (owner = (select auth.uid()) or (select private.is_admin()));
create policy "properties: owner or admin delete" on public.properties for delete to authenticated
  using (owner = (select auth.uid()) or (select private.is_admin()));

-- bookmarks: strictly your own.
create policy "bookmarks: own" on public.bookmarks for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- messages: sender and recipient can read; you can only send as yourself, to the listing's owner;
-- the recipient marks read or deletes.
create policy "messages: participants read" on public.messages for select to authenticated
  using (sender = (select auth.uid()) or recipient = (select auth.uid()));
create policy "messages: send as self to listing owner" on public.messages for insert to authenticated
  with check (
    sender = (select auth.uid())
    and exists (select 1 from public.properties p where p.id = property and p.owner = recipient)
  );
create policy "messages: recipient update" on public.messages for update to authenticated
  using (recipient = (select auth.uid()))
  with check (recipient = (select auth.uid()));
create policy "messages: recipient delete" on public.messages for delete to authenticated
  using (recipient = (select auth.uid()));

-- units: anyone can see units open for application on a published listing; tenants see their own unit;
-- owners see (and add) units on their listings; admins manage all.
create policy "units: available on published listings" on public.units for select to anon, authenticated
  using (
    status in ('vacant', 'turnover')
    and exists (select 1 from public.properties p where p.id = property_id and p.listing_status = 'published')
  );
create policy "units: tenant reads own" on public.units for select to authenticated
  using (id in (select private.my_unit_ids()));
-- A host listing a property gets its first unit created with it, and can see the units on their listings.
create policy "units: owner reads own listings" on public.units for select to authenticated
  using (exists (select 1 from public.properties p where p.id = property_id and p.owner = (select auth.uid())));
create policy "units: owner adds to own listing" on public.units for insert to authenticated
  with check (exists (select 1 from public.properties p where p.id = property_id and p.owner = (select auth.uid())));
create policy "units: admin all" on public.units for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

-- tenants / leases / rent_charges / payments / payment_attempts: tenants read their own; admins manage.
create policy "tenants: read own" on public.tenants for select to authenticated
  using (id in (select private.my_tenant_ids()));
create policy "tenants: admin all" on public.tenants for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

create policy "leases: tenant reads own" on public.leases for select to authenticated
  using (tenant_id in (select private.my_tenant_ids()));
create policy "leases: admin all" on public.leases for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

create policy "rent_charges: tenant reads own" on public.rent_charges for select to authenticated
  using (id in (select private.my_charge_ids()));
create policy "rent_charges: admin all" on public.rent_charges for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

create policy "payments: tenant reads own" on public.payments for select to authenticated
  using (charge_id in (select private.my_charge_ids()));
create policy "payments: admin all" on public.payments for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

create policy "payment_attempts: tenant reads own" on public.payment_attempts for select to authenticated
  using (profile_id = (select auth.uid()) or charge_id in (select private.my_charge_ids()));
create policy "payment_attempts: admin read" on public.payment_attempts for select to authenticated
  using ((select private.is_admin()));
-- (no insert/update policies: only the server, after talking to Stripe, writes attempts)

-- vendors: admins manage; a tenant can see the vendor assigned to one of their tickets.
create policy "vendors: tenant reads assigned" on public.vendors for select to authenticated
  using (exists (
    select 1 from public.work_orders w
    where w.vendor_id = vendors.id and w.id in (select private.my_work_order_ids())
  ));
create policy "vendors: admin all" on public.vendors for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

-- work_orders: tenants read and file tickets on their own unit and may withdraw open ones (trigger
-- above limits what a tenant update can change); admins manage all.
create policy "work_orders: tenant reads own" on public.work_orders for select to authenticated
  using (tenant_id in (select private.my_tenant_ids()));
create policy "work_orders: tenant files own" on public.work_orders for insert to authenticated
  with check (tenant_id in (select private.my_tenant_ids()) and unit_id in (select private.my_unit_ids()));
create policy "work_orders: tenant withdraws own" on public.work_orders for update to authenticated
  using (tenant_id in (select private.my_tenant_ids()))
  with check (tenant_id in (select private.my_tenant_ids()));
create policy "work_orders: admin all" on public.work_orders for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

-- work_order_events: tenants see the non-internal thread on their tickets and can add renter comments.
create policy "work_order_events: tenant reads public thread" on public.work_order_events for select to authenticated
  using (not internal and work_order_id in (select private.my_work_order_ids()));
create policy "work_order_events: tenant comments" on public.work_order_events for insert to authenticated
  with check (not internal and author_role = 'renter' and work_order_id in (select private.my_work_order_ids()));
create policy "work_order_events: admin all" on public.work_order_events for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

-- applications: applicants submit, read and withdraw their own (trigger above); admins manage all.
create policy "applications: applicant reads own" on public.applications for select to authenticated
  using (submitted_by = (select auth.uid()));
create policy "applications: applicant submits" on public.applications for insert to authenticated
  with check (submitted_by = (select auth.uid()));
create policy "applications: applicant withdraws" on public.applications for update to authenticated
  using (submitted_by = (select auth.uid()))
  with check (submitted_by = (select auth.uid()));
create policy "applications: admin all" on public.applications for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

-- CRM: staff only. An applicant submitting online moves their matching lead to "applied" through
-- private.link_application_to_lead below rather than through a client policy.
create policy "crm_leads: admin all" on public.crm_leads for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "crm_activities: admin all" on public.crm_activities for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

-- When an applicant submits online, a lead with the same email moves to "applied" (CRM stays staff-only).
create or replace function private.link_application_to_lead()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lead bigint;
begin
  if new.email is null or new.submitted_by is null then
    return new;
  end if;
  select l.id into v_lead from public.crm_leads l
  where lower(l.email) = lower(new.email) and l.application_id is null
  order by l.created_at desc limit 1;
  if v_lead is not null then
    update public.crm_leads set application_id = new.id, stage = 'applied' where id = v_lead;
    insert into public.crm_activities (lead_id, kind, body) values (v_lead, 'stage', 'Submitted an application online');
  end if;
  return new;
end;
$$;
create trigger applications_link_lead after insert on public.applications
  for each row execute function private.link_application_to_lead();

-------------------------------------------------------------------------------
-- Grants (RLS still decides which rows; these decide which statements are possible at all)
-------------------------------------------------------------------------------
grant usage on schema public to anon, authenticated, service_role;

grant select on public.properties, public.units to anon;

grant select, update (username, image, updated_at) on public.profiles to authenticated;
grant select, insert, update, delete on
  public.properties, public.bookmarks, public.messages, public.units, public.tenants, public.leases,
  public.rent_charges, public.payments, public.vendors, public.work_orders, public.work_order_events,
  public.applications, public.crm_leads, public.crm_activities
  to authenticated;
grant select on public.payment_attempts to authenticated;
-- Admins change roles through the profiles update policy; the column grant below allows it and the
-- protect_profile_fields trigger rejects it for everyone else.
grant update (role) on public.profiles to authenticated;

grant all on all tables in schema public to service_role;
grant all on all tables in schema private to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;
grant usage, select on all sequences in schema private to service_role;
