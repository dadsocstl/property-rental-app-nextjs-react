-- Live demo mode: a sample organization (is_sample), three demo personas, RLS isolation from real orgs,
-- a security-definer reset/seed, and optional hooks for escrow, reviews, AI workflows and property-data
-- tables when those schemas are present.
--
-- SRG style: private helpers, pinned search_path, no PUBLIC execute, forced RLS on new tables,
-- (select auth.uid()) in policies, is_sample immutable except for service_role.

--------------------------------------------------------------------------------
-- Sample-org flag
--------------------------------------------------------------------------------
alter table public.organizations
  add column if not exists is_sample boolean not null default false;

create unique index if not exists organizations_one_sample_idx
  on public.organizations (is_sample) where is_sample;

create or replace function private.protect_org_sample_flag()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.is_sample is distinct from old.is_sample
     and coalesce(current_setting('role', true), 'none') not in ('service_role', 'none') then
    raise exception 'The sample-organization flag cannot be changed' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists organizations_protect_sample on public.organizations;
create trigger organizations_protect_sample
  before update of is_sample on public.organizations
  for each row execute function private.protect_org_sample_flag();

--------------------------------------------------------------------------------
-- Persona directory (no passwords)
--------------------------------------------------------------------------------
create table if not exists private.demo_personas (
  persona text primary key check (persona in ('landlord', 'tenant', 'contractor')),
  email text not null unique check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 254),
  username text not null check (char_length(username) between 1 and 60),
  role text not null check (role in ('admin', 'landlord', 'tenant', 'contractor')),
  home_path text not null check (home_path ~ '^/[-a-z0-9/]*$')
);

alter table private.demo_personas enable row level security;
alter table private.demo_personas force row level security;

insert into private.demo_personas (persona, email, username, role, home_path) values
  ('landlord',   'landlord@demo.timelesscarat.example',   'Morgan Hale',   'admin',      '/admin'),
  ('tenant',     'tenant@demo.timelesscarat.example',     'Jordan Reyes',  'tenant',     '/renter'),
  ('contractor', 'contractor@demo.timelesscarat.example', 'Casey Nguyen',  'contractor', '/contractor')
on conflict (persona) do update
  set email = excluded.email, username = excluded.username, role = excluded.role, home_path = excluded.home_path;

--------------------------------------------------------------------------------
-- Attribute helpers
--------------------------------------------------------------------------------
create or replace function private.org_is_sample(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select o.is_sample from public.organizations o where o.id = p_org), false);
$$;

create or replace function private.user_is_demo(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    exists (
      select 1
      from auth.users u
      left join private.demo_personas d on lower(d.email) = lower(u.email)
      where u.id = p_user
        and (
          (u.raw_app_meta_data ->> 'demo') in ('true', 't', '1')
          or d.email is not null
        )
    ),
    false
  );
$$;

create or replace function private.is_demo_user()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (auth.jwt() -> 'app_metadata' ->> 'demo') in ('true', 't', '1')
    or private.user_is_demo(auth.uid()),
    false
  );
$$;

-- Demo users may only see the sample organization; everyone else may only see real ones.
create or replace function private.can_access_org(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_org is null then false
    when private.org_is_sample(p_org) then private.is_demo_user()
    else not private.is_demo_user()
  end;
$$;

create or replace function private.protect_demo_membership()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.user_is_demo(new.user_id) and not private.org_is_sample(new.org_id) then
    raise exception 'Demo accounts can only belong to the sample organization' using errcode = '42501';
  end if;
  if not private.user_is_demo(new.user_id) and private.org_is_sample(new.org_id) then
    raise exception 'Only demo accounts can belong to the sample organization' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists memberships_protect_demo on public.memberships;
create trigger memberships_protect_demo
  before insert or update on public.memberships
  for each row execute function private.protect_demo_membership();

--------------------------------------------------------------------------------
-- Tighten public marketplace policies so sample listings never mix with real inventory
--------------------------------------------------------------------------------
drop policy if exists "properties: public published" on public.properties;
create policy "properties: public published" on public.properties
  for select to anon, authenticated
  using (listing_status = 'published' and (select private.can_access_org(org_id)));

drop policy if exists "units: available on published listings" on public.units;
create policy "units: available on published listings" on public.units
  for select to anon, authenticated
  using (
    status in ('vacant', 'turnover')
    and exists (
      select 1 from public.properties p
      where p.id = property_id
        and p.listing_status = 'published'
        and (select private.can_access_org(p.org_id))
    )
  );

drop policy if exists "messages: send as self to listing owner" on public.messages;
create policy "messages: send as self to listing owner" on public.messages
  for insert to authenticated
  with check (
    sender = (select auth.uid())
    and exists (
      select 1 from public.properties p
      where p.id = property
        and p.owner = recipient
        and p.listing_status = 'published'
        and (select private.can_access_org(p.org_id))
    )
  );

--------------------------------------------------------------------------------
-- Auth user provisioning (live Supabase). No-op on the local test stub if columns are missing.
--------------------------------------------------------------------------------
create or replace function private.ensure_demo_auth_user(p_email text, p_username text, p_persona text, p_password text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_has_password boolean;
  v_hash text;
  v_meta jsonb;
begin
  v_meta := jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'demo', true, 'demo_persona', p_persona);

  select u.id into v_id from auth.users u where lower(u.email) = lower(p_email) limit 1;

  select exists (
    select 1 from information_schema.columns
    where table_schema = 'auth' and table_name = 'users' and column_name = 'encrypted_password'
  ) into v_has_password;

  if v_id is not null then
    if v_has_password then
      if p_password is not null and char_length(p_password) >= 16 then
        v_hash := extensions.crypt(p_password, extensions.gen_salt('bf'));
        update auth.users
           set encrypted_password = v_hash,
               email_confirmed_at = coalesce(email_confirmed_at, now()),
               raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || v_meta,
               raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || jsonb_build_object('username', p_username),
               updated_at = now(),
               banned_until = null,
               deleted_at = null
         where id = v_id;
      else
        update auth.users
           set email_confirmed_at = coalesce(email_confirmed_at, now()),
               raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || v_meta,
               raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || jsonb_build_object('username', p_username),
               updated_at = now(),
               banned_until = null,
               deleted_at = null
         where id = v_id;
      end if;
    else
      update auth.users
         set email_confirmed_at = coalesce(email_confirmed_at, now()),
             raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || jsonb_build_object('username', p_username)
       where id = v_id;
      begin
        update auth.users
           set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || v_meta
         where id = v_id;
      exception when undefined_column then
        null;
      end;
    end if;
  elsif v_has_password then
    if p_password is null or char_length(p_password) < 16 then
      raise exception 'A demo password of at least 16 characters is required to create demo users';
    end if;
    v_id := gen_random_uuid();
    v_hash := extensions.crypt(p_password, extensions.gen_salt('bf'));
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password,
      email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
      created_at, updated_at,
      confirmation_token, recovery_token, email_change, email_change_token_new,
      email_change_token_current, phone_change, phone_change_token, reauthentication_token,
      is_sso_user, is_anonymous
    ) values (
      '00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', lower(p_email), v_hash,
      now(), v_meta, jsonb_build_object('username', p_username),
      now(), now(),
      '', '', '', '',
      '', '', '', '',
      false, false
    );
    insert into auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
    values (
      gen_random_uuid(), v_id,
      jsonb_build_object('sub', v_id::text, 'email', lower(p_email)),
      'email', v_id::text,
      now(), now(), now()
    )
    on conflict do nothing;
  else
    insert into auth.users (email, email_confirmed_at, raw_user_meta_data)
    values (lower(p_email), now(), jsonb_build_object('username', p_username))
    returning id into v_id;
    begin
      update auth.users set raw_app_meta_data = v_meta where id = v_id;
    exception when undefined_column then
      null;
    end;
  end if;

  update public.profiles
     set username = p_username, email = lower(p_email), updated_at = now()
   where id = v_id;

  return v_id;
end;
$$;

--------------------------------------------------------------------------------
-- Vault-held demo password
--------------------------------------------------------------------------------
create or replace function private.set_demo_password(p_password text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pw text := p_password;
  v_id uuid;
  v_row record;
begin
  if v_pw is null or char_length(v_pw) < 16 then
    v_pw := rtrim(encode(extensions.gen_random_bytes(32), 'base64'), '=');
  end if;
  if char_length(v_pw) < 16 then
    raise exception 'Demo password is too short';
  end if;

  select s.id into v_id from vault.secrets s where s.name = 'demo_user_password';
  if v_id is null then
    perform vault.create_secret(v_pw, 'demo_user_password', 'Shared password for demo auth users (server-only)');
  else
    perform vault.update_secret(v_id, v_pw);
  end if;

  for v_row in select persona, email, username from private.demo_personas loop
    perform private.ensure_demo_auth_user(v_row.email, v_row.username, v_row.persona, v_pw);
  end loop;
end;
$$;

create or replace function private.demo_user_password()
returns text
language sql
security definer
set search_path = ''
as $$
  select d.decrypted_secret from vault.decrypted_secrets d where d.name = 'demo_user_password' limit 1;
$$;

--------------------------------------------------------------------------------
-- Feature seed hooks (no-op until the tables exist)
--------------------------------------------------------------------------------
create or replace function private.seed_demo_escrow(p_org uuid, p_landlord uuid, p_contractor uuid, p_property uuid, p_unit bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cid bigint;
  v_pid bigint;
  v_m1 bigint;
  v_m2 bigint;
  v_m3 bigint;
begin
  if to_regclass('public.contractors') is null or to_regclass('public.escrow_projects') is null then
    return;
  end if;
  if p_contractor is null or p_property is null then
    return;
  end if;

  execute $q$
    insert into public.contractors (
      org_id, user_id, kind, company_name, contact_name, email, phone, trade,
      license_number, license_state, coi_expires_on, w9_status, status
    ) values (
      $1, $2, 'general', 'River City Builders', 'Casey Nguyen',
      'contractor@demo.timelesscarat.example', '314-555-0194', 'general',
      'MO-GC-44021', 'MO', (current_date + 180), 'received', 'active'
    )
    returning id
  $q$ into v_cid using p_org, p_contractor;

  execute $q$
    insert into public.escrow_projects (
      org_id, property_id, unit_id, gc_contractor_id, title, kind, scope,
      contract_cents, retainage_bps, funding_mode, status, starts_on, target_completion_on, created_by
    ) values (
      $1, $2, $3, $4,
      'Unit B kitchen turnover (demo)',
      'turnover',
      'Sample escrow project for the Timeless Carat demo: cabinet refinish, appliance swap and paint in Hortense Court Unit B. Funds are labeled demo and never move in live Stripe.',
      1850000, 1000, 'per_milestone', 'active',
      (current_date - 21), (current_date + 35), $5
    )
    returning id
  $q$ into v_pid using p_org, p_property, p_unit, v_cid, p_landlord;

  if to_regclass('public.project_members') is not null then
    execute $q$
      insert into public.project_members (project_id, contractor_id, org_id, role, added_by)
      values ($1, $2, $3, 'gc', $4)
    $q$ using v_pid, v_cid, p_org, p_landlord;
  end if;

  execute $q$
    insert into public.milestones (org_id, project_id, position, title, description, amount_cents, due_on, status, requires_photos, requires_lien_waiver, requires_inspection, approved_at, approved_by, released_at)
    values ($1, $2, 1, 'Demo deposit and mobilization', 'Sample milestone already released.', 450000, (current_date - 14), 'released', false, false, false, now() - interval '14 days', $3, now() - interval '14 days')
    returning id
  $q$ into v_m1 using p_org, v_pid, p_landlord;

  execute $q$
    insert into public.milestones (org_id, project_id, position, title, description, amount_cents, due_on, status, requires_photos, requires_lien_waiver, requires_inspection, approved_at, approved_by)
    values ($1, $2, 2, 'Cabinets and countertops', 'Sample milestone awaiting release after landlord review.', 800000, (current_date + 7), 'submitted', false, false, false, null, null)
    returning id
  $q$ into v_m2 using p_org, v_pid;

  execute $q$
    insert into public.milestones (org_id, project_id, position, title, description, amount_cents, due_on, status, requires_photos, requires_lien_waiver, requires_inspection)
    values ($1, $2, 3, 'Appliances, paint and punch list', 'Sample final milestone, not yet submitted.', 600000, (current_date + 28), 'pending', false, false, false)
    returning id
  $q$ into v_m3 using p_org, v_pid;

  if to_regclass('public.escrow_ledger') is not null then
    execute $q$
      insert into public.escrow_ledger (org_id, project_id, milestone_id, contractor_id, entry_type, debit_account, credit_account, amount_cents, memo, method, idempotency_key, created_by)
      values
        ($1, $2, $3, null, 'funded', 'escrow_clearing', 'owner_funding', 450000, 'Demo funding (simulated, no live money movement)', 'manual', 'demo-escrow-funded-m1', $4),
        ($1, $2, $3, null, 'held', 'escrow_held', 'escrow_clearing', 450000, 'Demo hold', 'manual', 'demo-escrow-held-m1', $4),
        ($1, $2, $3, $5, 'released', 'contractor_payout', 'escrow_held', 405000, 'Demo release net of retainage', 'manual', 'demo-escrow-released-m1', $4),
        ($1, $2, $3, $5, 'retained', 'retainage_held', 'escrow_held', 45000, 'Demo retainage 10%', 'manual', 'demo-escrow-retained-m1', $4),
        ($1, $2, $6, null, 'funded', 'escrow_clearing', 'owner_funding', 800000, 'Demo funding for cabinets milestone', 'manual', 'demo-escrow-funded-m2', $4),
        ($1, $2, $6, null, 'held', 'escrow_held', 'escrow_clearing', 800000, 'Demo hold for cabinets milestone', 'manual', 'demo-escrow-held-m2', $4)
    $q$ using p_org, v_pid, v_m1, p_landlord, v_cid, v_m2;
  end if;
exception
  when others then
    raise warning 'seed_demo_escrow skipped: %', sqlerrm;
end;
$$;

create or replace function private.seed_demo_reviews(p_org uuid, p_landlord uuid, p_tenant uuid, p_lease bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if to_regclass('public.reviews') is null or p_landlord is null or p_tenant is null or p_lease is null then
    return;
  end if;

  if to_regclass('public.renter_profiles') is not null then
    execute $q$
      insert into public.renter_profiles (user_id, headline, about, visibility, show_rental_history, show_income_ratio, show_references, is_sample)
      values (
        $1,
        'Reliable renter in the Tower Grove demo lease',
        'Sample renter profile generated for the Timeless Carat demo. Landlords in this sample organization can review it; it is not a real person.',
        'applications', true, true, true, true
      )
      on conflict (user_id) do update
        set headline = excluded.headline, about = excluded.about, is_sample = true, updated_at = now()
    $q$ using p_tenant;
  end if;

  execute $q$
    insert into public.reviews (
      org_id, lease_id, subject_kind, subject_id, reviewer_id,
      reviewer_label, subject_label, lease_period,
      payment_timeliness, property_care, lease_compliance,
      communication, body, status, is_sample, moderated_at
    ) values (
      $1, $2, 'tenant', $3, $4,
      'A previous landlord', 'Jordan Reyes', '2025–2026 demo lease',
      5, 4, 5,
      5, 'Sample landlord-to-tenant review for the Timeless Carat demo. Payments arrived on time and the unit was well kept.',
      'published', true, now()
    )
    on conflict (reviewer_id, lease_id, subject_kind) do nothing
  $q$ using p_org, p_lease, p_tenant, p_landlord;

  execute $q$
    insert into public.reviews (
      org_id, lease_id, subject_kind, subject_id, reviewer_id,
      reviewer_label, subject_label, lease_period,
      responsiveness, maintenance, fairness,
      communication, body, status, is_sample, moderated_at
    ) values (
      $1, $2, 'landlord', $4, $3,
      'A previous tenant', 'Morgan Hale', '2025–2026 demo lease',
      5, 4, 5,
      4, 'Sample tenant-to-landlord review for the Timeless Carat demo. Repairs were handled promptly and the lease terms were clear.',
      'published', true, now()
    )
    on conflict (reviewer_id, lease_id, subject_kind) do nothing
  $q$ using p_org, p_lease, p_tenant, p_landlord;
exception
  when others then
    raise warning 'seed_demo_reviews skipped: %', sqlerrm;
end;
$$;

create or replace function private.seed_demo_workflows(p_org uuid, p_landlord uuid, p_tenant_row bigint, p_property uuid, p_work_order bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run uuid := 'aaaaaaaa-0001-4000-8000-000000000031';
  v_run2 uuid := 'aaaaaaaa-0001-4000-8000-000000000032';
  v_hash text := '9c4e1c8a0f3b7d6a2e5c1b8d0a7f6e3c2b1a9d8c7b6a5f4e3d2c1b0a9f8e7d60'; -- sha256 of a fixed demo label
begin
  if to_regclass('public.workflow_runs') is null then
    return;
  end if;

  execute $q$
    insert into public.workflow_runs (
      id, org_id, property_id, workflow, trigger, idempotency_key, subject_table, subject_id,
      status, attempts, input, output, finished_at
    ) values (
      $1, $2, $3, 'maintenance_triage', 'app', 'demo-maintenance-triage',
      'work_orders', $4::text, 'succeeded', 1,
      '{"source":"demo"}'::jsonb,
      '{"summary":"Sample triage: dripping kitchen faucet, normal priority, assigned to a plumber."}'::jsonb,
      now() - interval '2 days'
    )
    on conflict (workflow, idempotency_key) do nothing
  $q$ using v_run, p_org, p_property, p_work_order;

  execute $q$
    insert into public.workflow_runs (
      id, org_id, property_id, workflow, trigger, idempotency_key, subject_table, subject_id,
      status, attempts, input, output, finished_at
    ) values (
      $1, $2, $3, 'rent_collection', 'cron', 'demo-rent-delinquency',
      'tenants', $4::text, 'succeeded', 1,
      '{"source":"demo"}'::jsonb,
      '{"summary":"Sample delinquency draft held for review. Demo mode never sends email or SMS."}'::jsonb,
      now() - interval '6 hours'
    )
    on conflict (workflow, idempotency_key) do nothing
  $q$ using v_run2, p_org, p_property, p_tenant_row;

  if to_regclass('public.workflow_steps') is not null then
    execute $q$
      insert into public.workflow_steps (run_id, org_id, name, status, output, finished_at)
      values
        ($1, $3, 'classify', 'succeeded', '{"priority":"normal"}'::jsonb, now() - interval '2 days'),
        ($1, $3, 'assign', 'succeeded', '{"vendor":"Gateway Plumbing"}'::jsonb, now() - interval '2 days'),
        ($2, $3, 'draft_notice', 'succeeded', '{"held":true}'::jsonb, now() - interval '6 hours')
      on conflict (run_id, name) do nothing
    $q$ using v_run, v_run2, p_org;
  end if;

  if to_regclass('public.human_review_queue') is not null then
    execute $q$
      insert into public.human_review_queue (
        org_id, property_id, tenant_id, kind, status, priority, title, reason, channel,
        draft_subject, draft_body, subject_table, subject_id, context, run_id, requested_by
      ) values (
        $1, $2, $3, 'formal_notice', 'pending', 'normal',
        'Sample rent reminder (held)',
        'Demo workflow draft. Not sent: the demo never delivers email or SMS.',
        'in_app',
        'Friendly reminder about this month''s rent (demo)',
        'This is a sample notice for the Timeless Carat demo review queue. Approving it will not send a real message.',
        'tenants', $3::text, '{"demo":true}'::jsonb, $4, $5
      )
    $q$ using p_org, p_property, p_tenant_row, v_run2, p_landlord;
  end if;

  if to_regclass('public.ai_runs') is not null then
    execute $q$
      insert into public.ai_runs (
        org_id, run_id, property_id, workflow, purpose, provider, model, input_sha256, output, status, confidence
      ) values (
        $1, $2, $3, 'maintenance_triage', 'classify_ticket', 'demo', 'demo-model',
        $4, '{"label":"plumbing"}'::jsonb, 'ok', 0.82
      )
    $q$ using p_org, v_run, p_property, v_hash;
  end if;

  if to_regclass('public.communications') is not null then
    execute $q$
      insert into public.communications (
        org_id, property_id, tenant_id, recipient_kind, to_masked, direction, channel, purpose,
        subject, body, status, provider, error
      ) values (
        $1, $2, $3, 'tenant', 'j***@demo.timelesscarat.example', 'outbound', 'email', 'rent_reminder',
        'Friendly reminder about this month''s rent (demo)',
        'Sample message held in the demo. The demo never sends real email or SMS.',
        'cancelled', 'demo', 'Demo mode does not send email or SMS'
      )
    $q$ using p_org, p_property, p_tenant_row;
  end if;
exception
  when others then
    raise warning 'seed_demo_workflows skipped: %', sqlerrm;
end;
$$;

create or replace function private.seed_demo_property_data(p_org uuid, p_property uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if to_regclass('public.property_data_cache') is null or p_property is null then
    return;
  end if;
  execute $q$
    delete from public.property_data_cache where org_id = $1
  $q$ using p_org;
  execute $q$
    insert into public.property_data_cache (
      org_id, property_id, provider, cache_key, payload, is_sample, fetched_at, expires_at
    ) values (
      $1, $2, 'rentcast_rent', 'demo:tower-grove-rent',
      jsonb_build_object(
        'source', 'demo',
        'note', 'Sample rent comparable cache for the Timeless Carat demo. Not live market data.',
        'rent_cents', 165000,
        'city', 'St. Louis',
        'state', 'MO'
      ),
      true, now(), now() + interval '30 days'
    )
    on conflict (org_id, provider, cache_key) do update
      set payload = excluded.payload, is_sample = true, fetched_at = now(), expires_at = excluded.expires_at, property_id = excluded.property_id
  $q$ using p_org, p_property;
exception
  when others then
    raise warning 'seed_demo_property_data skipped: %', sqlerrm;
end;
$$;

--------------------------------------------------------------------------------
-- Reset + seed
--------------------------------------------------------------------------------
create or replace function private.delete_sample_org_rows(p_org uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_table text;
  v_tables text[] := array[
    'document_shares', 'document_versions',
    'milestone_evidence', 'milestone_submissions', 'milestone_splits',
    'dispute_messages', 'disputes', 'lien_waivers', 'change_orders',
    'milestones', 'project_members', 'escrow_projects', 'contractors',
    'workflow_steps', 'ai_runs', 'communications', 'human_review_queue', 'workflow_runs',
    'document_chunks', 'prescreens', 'showings', 'contact_consents', 'asset_warranties',
    'automation_settings', 'screening_criteria',
    'review_disputes', 'review_responses', 'reviews', 'application_documents', 'bank_accounts',
    'work_order_events', 'work_orders',
    'payment_attempts', 'payments', 'rent_charges',
    'leases', 'applications', 'crm_activities', 'crm_leads',
    'notifications', 'messages', 'documents',
    'vendors', 'units', 'tenants', 'properties'
  ];
begin
  -- The escrow ledger is append-only even for service_role; disable its triggers only for this cleanup.
  if to_regclass('public.escrow_ledger') is not null then
    begin
      execute 'alter table public.escrow_ledger disable trigger escrow_ledger_no_update';
      execute 'alter table public.escrow_ledger disable trigger escrow_ledger_no_truncate';
      execute 'delete from public.escrow_ledger where org_id = $1' using p_org;
      execute 'alter table public.escrow_ledger enable trigger escrow_ledger_no_update';
      execute 'alter table public.escrow_ledger enable trigger escrow_ledger_no_truncate';
    exception when others then
      execute 'alter table public.escrow_ledger enable trigger escrow_ledger_no_update';
      execute 'alter table public.escrow_ledger enable trigger escrow_ledger_no_truncate';
      raise;
    end;
  end if;

  foreach v_table in array v_tables loop
    if to_regclass('public.' || v_table) is not null then
      execute format('delete from public.%I where org_id = $1', v_table) using p_org;
    end if;
  end loop;

  if to_regclass('public.renter_profiles') is not null then
    delete from public.renter_profiles
     where is_sample
        or user_id in (select u.id from auth.users u join private.demo_personas d on lower(d.email) = lower(u.email));
  end if;

  delete from public.bookmarks b
   where b.property_id in (select p.id from public.properties p where p.org_id = p_org)
      or b.user_id in (select u.id from auth.users u join private.demo_personas d on lower(d.email) = lower(u.email));

  delete from public.memberships m where m.org_id = p_org;

  -- Hosted Storage forbids direct DELETEs on storage.objects. Sample files fall back to
  -- /samples/sample-document.pdf; a later cron/storage pass can remove orphans via the Storage API.
  null;
end;
$$;

create or replace function public.reset_demo_data()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := 'aaaaaaaa-0001-4000-8000-000000000001';
  v_prop_hort uuid := 'aaaaaaaa-0001-4000-8000-000000000011';
  v_prop_tower uuid := 'aaaaaaaa-0001-4000-8000-000000000012';
  v_prop_cherokee uuid := 'aaaaaaaa-0001-4000-8000-000000000013';
  v_doc_lease uuid := 'aaaaaaaa-0001-4000-8000-000000000021';
  v_doc_receipt uuid := 'aaaaaaaa-0001-4000-8000-000000000022';
  v_doc_app uuid := 'aaaaaaaa-0001-4000-8000-000000000023';
  v_doc_coi uuid := 'aaaaaaaa-0001-4000-8000-000000000024';
  v_doc_wo uuid := 'aaaaaaaa-0001-4000-8000-000000000025';
  v_doc_insp uuid := 'aaaaaaaa-0001-4000-8000-000000000026';
  v_landlord uuid;
  v_tenant uuid;
  v_contractor uuid;
  v_unit_a bigint;
  v_unit_b bigint;
  v_unit_main bigint;
  v_unit_loft bigint;
  v_tenant_jordan bigint;
  v_tenant_sam bigint;
  v_lease_jordan bigint;
  v_lease_sam bigint;
  v_charge_open bigint;
  v_charge_paid bigint;
  v_wo_open bigint;
  v_wo_done bigint;
  v_pay bigint;
  v_pw text;
  v_period_now text := to_char(current_date, 'YYYY-MM');
  v_period_prev text := to_char(current_date - interval '1 month', 'YYYY-MM');
  v_period_old text := to_char(current_date - interval '2 months', 'YYYY-MM');
  v_due_now date := date_trunc('month', current_date)::date + 0;
  v_due_prev date := (date_trunc('month', current_date) - interval '1 month')::date;
  v_due_old date := (date_trunc('month', current_date) - interval '2 months')::date;
begin

  -- Reuse the existing sample organization when one is already present (e.g. escrow seed).
  select o.id into v_org from public.organizations o where o.is_sample limit 1;
  if v_org is null then
    select o.id into v_org from public.organizations o where o.slug in ('timeless-carat-demo', 'timeless-carat-sample') limit 1;
  end if;
  if v_org is null then
    v_org := 'aaaaaaaa-0001-4000-8000-000000000001';
    insert into public.organizations (id, name, slug, is_sample)
    values (v_org, 'Timeless Carat Demo', 'timeless-carat-demo', true);
  else
    update public.organizations
       set is_sample = true, updated_at = now()
     where id = v_org;
  end if;

  perform private.delete_sample_org_rows(v_org);

  v_pw := private.demo_user_password();
  if v_pw is not null then
    perform private.set_demo_password(v_pw);
  end if;

  select u.id into v_landlord from auth.users u where lower(u.email) = 'landlord@demo.timelesscarat.example';
  select u.id into v_tenant from auth.users u where lower(u.email) = 'tenant@demo.timelesscarat.example';
  select u.id into v_contractor from auth.users u where lower(u.email) = 'contractor@demo.timelesscarat.example';

  if v_landlord is not null then
    insert into public.memberships (org_id, user_id, role) values (v_org, v_landlord, 'admin')
    on conflict (org_id, user_id) do update set role = 'admin';
  end if;
  if v_tenant is not null then
    insert into public.memberships (org_id, user_id, role) values (v_org, v_tenant, 'tenant')
    on conflict (org_id, user_id) do update set role = 'tenant';
  end if;
  if v_contractor is not null then
    insert into public.memberships (org_id, user_id, role) values (v_org, v_contractor, 'contractor')
    on conflict (org_id, user_id) do update set role = 'contractor';
  end if;

  perform set_config('app.org_id', v_org::text, true);

  if v_landlord is null then
    return jsonb_build_object('ok', true, 'org_id', v_org, 'seeded', false, 'reason', 'demo auth users are not provisioned yet');
  end if;

  insert into public.properties (
    id, org_id, owner, name, type, description, street, city, state, zipcode,
    beds, baths, square_feet, amenities, rate_monthly, seller_name, seller_email, seller_phone,
    images, is_featured, listing_status
  ) values
    (
      v_prop_hort, v_org, v_landlord,
      'Hortense Court', 'Apartment',
      'Sample listing for the Timeless Carat demo: a four-family brick walk-up in the Central West End area of St. Louis. Not a real vacancy.',
      '2147 Hortense Pl', 'St. Louis', 'MO', '63108',
      2, 1, 850, '["Wifi","Washer / Dryer","Air Conditioning","Hardwood Floors"]'::jsonb, 1450,
      'Morgan Hale', 'landlord@demo.timelesscarat.example', '314-555-0142',
      '["/images/properties/a1.jpg","/images/properties/a2.jpg","/images/properties/a3.jpg"]'::jsonb,
      true, 'published'
    ),
    (
      v_prop_tower, v_org, v_landlord,
      'Tower Grove Cottage', 'House',
      'Sample listing for the Timeless Carat demo: a two-bedroom cottage near Tower Grove Park, currently leased to the demo tenant. Not a real vacancy.',
      '3801 Utah St', 'St. Louis', 'MO', '63116',
      2, 1, 1120, '["Wifi","Yard","Washer / Dryer","Parking"]'::jsonb, 1650,
      'Morgan Hale', 'landlord@demo.timelesscarat.example', '314-555-0142',
      '["/images/properties/b1.jpg","/images/properties/b2.jpg","/images/properties/b3.jpg"]'::jsonb,
      false, 'published'
    ),
    (
      v_prop_cherokee, v_org, v_landlord,
      'Cherokee Loft', 'Condo',
      'Sample listing for the Timeless Carat demo: a vacant loft on Cherokee Street, used for the demo rental application. Not a real vacancy.',
      '2712 Cherokee St', 'St. Louis', 'MO', '63118',
      1, 1, 740, '["Wifi","Air Conditioning","Downtown View"]'::jsonb, 1250,
      'Morgan Hale', 'landlord@demo.timelesscarat.example', '314-555-0142',
      '["/images/properties/c1.jpg","/images/properties/c2.jpg"]'::jsonb,
      false, 'published'
    );

  insert into public.units (org_id, property_id, name, bedrooms, bathrooms, sqft, market_rent_cents, status, notes)
  values (v_org, v_prop_hort, 'Unit A', 2, 1, 850, 145000, 'occupied', 'Sample occupied unit.')
  returning id into v_unit_a;
  insert into public.units (org_id, property_id, name, bedrooms, bathrooms, sqft, market_rent_cents, status, notes)
  values (v_org, v_prop_hort, 'Unit B', 1, 1, 720, 125000, 'turnover', 'Sample unit in turnover with a contractor escrow project.')
  returning id into v_unit_b;
  insert into public.units (org_id, property_id, name, bedrooms, bathrooms, sqft, market_rent_cents, status, notes)
  values (v_org, v_prop_tower, 'Main residence', 2, 1, 1120, 165000, 'occupied', 'Demo tenant lease.')
  returning id into v_unit_main;
  insert into public.units (org_id, property_id, name, bedrooms, bathrooms, sqft, market_rent_cents, status, notes)
  values (v_org, v_prop_cherokee, 'Loft', 1, 1, 740, 125000, 'vacant', 'Open for the demo application.')
  returning id into v_unit_loft;

  insert into public.tenants (
    org_id, user_id, first_name, last_name, email, phone, emergency_contact, employer, monthly_income_cents, notes
  ) values (
    v_org, v_tenant, 'Jordan', 'Reyes', 'tenant@demo.timelesscarat.example', '314-555-0168',
    'Alex Reyes 314-555-0169', 'Harbor Logistics', 620000,
    'Sample demo tenant. Not a real person.'
  ) returning id into v_tenant_jordan;

  insert into public.tenants (
    org_id, user_id, first_name, last_name, email, phone, emergency_contact, employer, monthly_income_cents, notes
  ) values (
    v_org, null, 'Sam', 'Okonkwo', 'sam.okonkwo@demo.timelesscarat.example', '314-555-0177',
    'Pat Okonkwo 314-555-0178', 'Northside Clinic', 540000,
    'Sample supporting tenant in Hortense Court Unit A. No demo login.'
  ) returning id into v_tenant_sam;

  insert into public.leases (
    org_id, unit_id, tenant_id, start_date, end_date, rent_cents, deposit_cents, due_day, late_fee_cents, status, notes
  ) values (
    v_org, v_unit_main, v_tenant_jordan, (current_date - interval '8 months')::date, (current_date + interval '4 months')::date,
    165000, 165000, 1, 5000, 'active', 'Sample active lease for the demo tenant.'
  ) returning id into v_lease_jordan;

  insert into public.leases (
    org_id, unit_id, tenant_id, start_date, end_date, rent_cents, deposit_cents, due_day, late_fee_cents, status, notes
  ) values (
    v_org, v_unit_a, v_tenant_sam, (current_date - interval '14 months')::date, (current_date + interval '10 months')::date,
    145000, 145000, 1, 5000, 'active', 'Sample supporting lease.'
  ) returning id into v_lease_sam;

  insert into public.rent_charges (org_id, lease_id, period, due_date, amount_cents, waived, notes)
  values
    (v_org, v_lease_jordan, v_period_old, v_due_old, 165000, false, 'Sample charge, paid.'),
    (v_org, v_lease_jordan, v_period_prev, v_due_prev, 165000, false, 'Sample charge, paid.'),
    (v_org, v_lease_jordan, v_period_now, v_due_now, 165000, false, 'Sample open charge for the current month.'),
    (v_org, v_lease_sam, v_period_old, v_due_old, 145000, false, 'Sample charge, paid.'),
    (v_org, v_lease_sam, v_period_prev, v_due_prev, 145000, false, 'Sample charge, paid.'),
    (v_org, v_lease_sam, v_period_now, v_due_now, 145000, false, 'Sample charge, paid.');

  select c.id into v_charge_paid from public.rent_charges c
   where c.lease_id = v_lease_jordan and c.period = v_period_prev;
  select c.id into v_charge_open from public.rent_charges c
   where c.lease_id = v_lease_jordan and c.period = v_period_now;

  insert into public.payments (org_id, charge_id, paid_on, amount_cents, method, reference)
  select v_org, c.id, c.due_date + 2, c.amount_cents, 'ach', 'DEMO-PAID-' || c.period
    from public.rent_charges c
   where c.org_id = v_org and c.id <> v_charge_open;

  insert into public.payment_attempts (
    org_id, charge_id, profile_id, amount_cents, status, stripe_checkout_session_id, payment_method_type, failure_message
  ) values (
    v_org, v_charge_open, v_tenant, 165000, 'pending', 'demo-open-' || v_charge_open::text,
    'simulated', 'Open sample charge. Pay in the demo to record a simulated payment — no real money moves.'
  );

  insert into public.vendors (org_id, name, category, phone, email)
  values
    (v_org, 'Gateway Plumbing', 'plumber', '314-555-0108', 'jobs@gatewayplumbing.example'),
    (v_org, 'Laclede HVAC', 'hvac', '314-555-0112', 'dispatch@lacledehvac.example');

  insert into public.work_orders (
    org_id, unit_id, tenant_id, vendor_id, title, description, priority, status, cost_cents, scheduled_for, completed_at
  )
  select v_org, v_unit_main, v_tenant_jordan, v.id,
         'Kitchen faucet drip',
         'Sample ticket: the kitchen faucet drips after it is turned off. Demo tenant reported it.',
         'normal', 'in_progress', 0, current_date + 1, null
    from public.vendors v where v.org_id = v_org and v.name = 'Gateway Plumbing'
  returning id into v_wo_open;

  insert into public.work_orders (
    org_id, unit_id, tenant_id, vendor_id, title, description, priority, status, cost_cents, scheduled_for, completed_at
  )
  select v_org, v_unit_main, v_tenant_jordan, v.id,
         'Furnace filter replaced',
         'Sample completed ticket from last month.',
         'low', 'completed', 8500, (current_date - 40), (now() - interval '38 days')
    from public.vendors v where v.org_id = v_org and v.name = 'Laclede HVAC'
  returning id into v_wo_done;

  insert into public.work_order_events (org_id, work_order_id, author_role, author_name, kind, body, internal)
  values
    (v_org, v_wo_open, 'renter', 'Jordan Reyes', 'comment', 'Sample note: the drip is worse at night.', false),
    (v_org, v_wo_open, 'landlord', 'Morgan Hale', 'comment', 'Sample note: Gateway Plumbing is scheduled for tomorrow.', false),
    (v_org, v_wo_done, 'system', 'System', 'status', 'Sample work order marked completed.', true);

  insert into public.applications (
    org_id, unit_id, first_name, last_name, email, phone, employer, monthly_income_cents, desired_move_in,
    status, tenant_id, notes, submitted_by, idv_status, income_status, income_verified_cents, decision_note, decided_at
  ) values (
    v_org, v_unit_main, 'Jordan', 'Reyes', 'tenant@demo.timelesscarat.example', '314-555-0168',
    'Harbor Logistics', 620000, (current_date - interval '8 months')::date,
    'approved', v_tenant_jordan, 'Sample approved application that became the demo lease.',
    v_tenant, 'passed_demo', 'passed_demo', 620000, 'Approved in the sample data set.', now() - interval '8 months'
  );

  insert into public.applications (
    org_id, unit_id, first_name, last_name, email, phone, employer, monthly_income_cents, desired_move_in,
    status, notes, idv_status, income_status, income_verified_cents
  ) values (
    v_org, v_unit_loft, 'Priya', 'Natarajan', 'priya.natarajan@demo.timelesscarat.example', '314-555-0188',
    'Brightline Studio', 510000, (current_date + 14),
    'screening', 'Sample application awaiting landlord review. Identity and income are labeled as demo sandbox results.',
    'passed_demo', 'passed_demo', 510000
  );

  insert into public.crm_leads (
    org_id, first_name, last_name, email, phone, source, stage, unit_id, budget_cents, desired_move_in, notes, follow_up_on
  ) values (
    v_org, 'Priya', 'Natarajan', 'priya.natarajan@demo.timelesscarat.example', '314-555-0188',
    'website', 'applied', v_unit_loft, 130000, (current_date + 14),
    'Sample lead tied to the pending Cherokee Loft application.', current_date + 3
  );

  if v_landlord is not null and v_tenant is not null then
    insert into public.messages (org_id, sender, recipient, property, name, email, phone, body, read, created_at, updated_at)
    values
      (
        v_org, v_tenant, v_landlord, v_prop_tower, 'Jordan Reyes', 'tenant@demo.timelesscarat.example', '314-555-0168',
        'Hi — the kitchen faucet has started dripping again. I filed a maintenance request in the demo. Thanks!',
        false, now() - interval '3 hours', now() - interval '3 hours'
      ),
      (
        v_org, v_tenant, v_landlord, v_prop_tower, 'Jordan Reyes', 'tenant@demo.timelesscarat.example', '314-555-0168',
        'Thanks for scheduling the plumber. I will be home after 3 tomorrow.',
        true, now() - interval '26 hours', now() - interval '26 hours'
      );
  end if;

  if v_tenant is not null then
    insert into public.bookmarks (user_id, property_id, created_at)
    values (v_tenant, v_prop_cherokee, now())
    on conflict do nothing;
  end if;

  if v_tenant is not null then
    insert into public.notifications (org_id, user_id, kind, title, body, link, dedupe_key)
    values
      (v_org, v_tenant, 'rent', 'Rent is due', 'Sample notice: this month''s rent is open on your demo lease.', '/renter', 'demo-rent-due-' || v_period_now),
      (v_org, v_tenant, 'maintenance', 'Plumber scheduled', 'Sample notice: Gateway Plumbing is on the calendar for your faucet ticket.', '/renter', 'demo-wo-scheduled');
  end if;
  if v_landlord is not null then
    insert into public.notifications (org_id, user_id, kind, title, body, link, dedupe_key)
    values
      (v_org, v_landlord, 'application', 'New sample application', 'Priya Natarajan applied for Cherokee Loft (demo).', '/admin/applications', 'demo-app-priya'),
      (v_org, v_landlord, 'escrow', 'Milestone ready for review', 'Cabinets and countertops is waiting on a review in the sample escrow project.', '/admin', 'demo-escrow-m2');
  end if;
  if v_contractor is not null then
    insert into public.notifications (org_id, user_id, kind, title, body, link, dedupe_key)
    values
      (v_org, v_contractor, 'escrow', 'Submit the next milestone', 'Sample reminder: the cabinets milestone is in progress on the Hortense turnover.', '/contractor', 'demo-escrow-contractor');
  end if;

  -- Documents: metadata points at a stable path. The app falls back to /samples/sample-document.pdf
  -- when the private storage object is missing.
  if v_landlord is not null then
    insert into public.documents (
      id, org_id, owner_user_id, category, title, tags, property_id, unit_id, lease_id,
      storage_path, mime_type, size_bytes, sha256, current_version, is_sample
    ) values (
      v_doc_lease, v_org, v_landlord, 'lease', 'Jordan Reyes lease (sample)', 'demo,lease',
      v_prop_tower, v_unit_main, v_lease_jordan,
      v_org::text || '/' || v_doc_lease::text || '/1/sample-document.pdf',
      'application/pdf', 2500, repeat('a', 64), 1, true
    );
    insert into public.documents (
      id, org_id, owner_user_id, category, title, tags, property_id, unit_id, lease_id, payment_id,
      storage_path, mime_type, size_bytes, sha256, current_version,
      vendor_name, amount_cents, receipt_date, tax_category, payment_method, is_sample
    )
    select v_doc_receipt, v_org, v_landlord, 'receipt', 'November rent receipt (sample)', 'demo,receipt',
           v_prop_tower, v_unit_main, v_lease_jordan, p.id,
           v_org::text || '/' || v_doc_receipt::text || '/1/sample-document.pdf',
           'application/pdf', 2500, repeat('b', 64), 1,
           'Jordan Reyes', 165000, p.paid_on, 'rent', 'ach', true
      from public.payments p where p.charge_id = v_charge_paid limit 1;

    insert into public.documents (
      id, org_id, owner_user_id, category, title, tags, property_id, unit_id,
      storage_path, mime_type, size_bytes, sha256, current_version, is_sample
    ) values (
      v_doc_app, v_org, v_landlord, 'application', 'Priya Natarajan application (sample)', 'demo,application',
      v_prop_cherokee, v_unit_loft,
      v_org::text || '/' || v_doc_app::text || '/1/sample-document.pdf',
      'application/pdf', 2500, repeat('c', 64), 1, true
    );
    insert into public.documents (
      id, org_id, owner_user_id, category, title, tags, property_id, unit_id,
      storage_path, mime_type, size_bytes, sha256, current_version, expires_on, is_sample
    ) values (
      v_doc_coi, v_org, coalesce(v_contractor, v_landlord), 'insurance_coi', 'River City Builders certificate of insurance (sample)', 'demo,insurance',
      v_prop_hort, v_unit_b,
      v_org::text || '/' || v_doc_coi::text || '/1/sample-document.pdf',
      'application/pdf', 2500, repeat('d', 64), 1, current_date + 180, true
    );
    insert into public.documents (
      id, org_id, owner_user_id, category, title, tags, property_id, unit_id, work_order_id,
      storage_path, mime_type, size_bytes, sha256, current_version,
      vendor_name, amount_cents, receipt_date, tax_category, payment_method, is_sample
    ) values (
      v_doc_wo, v_org, v_landlord, 'receipt', 'Laclede HVAC invoice (sample)', 'demo,receipt,hvac',
      v_prop_tower, v_unit_main, v_wo_done,
      v_org::text || '/' || v_doc_wo::text || '/1/sample-document.pdf',
      'application/pdf', 2500, repeat('e', 64), 1,
      'Laclede HVAC', 8500, (current_date - 38), 'repairs', 'card', true
    );
    insert into public.documents (
      id, org_id, owner_user_id, category, title, tags, property_id, unit_id,
      storage_path, mime_type, size_bytes, sha256, current_version, is_sample
    ) values (
      v_doc_insp, v_org, v_landlord, 'inspection', 'Move-in inspection, Tower Grove Cottage (sample)', 'demo,inspection',
      v_prop_tower, v_unit_main,
      v_org::text || '/' || v_doc_insp::text || '/1/sample-document.pdf',
      'application/pdf', 2500, repeat('f', 64), 1, true
    );

    insert into public.document_versions (
      org_id, document_id, version, storage_path, mime_type, size_bytes, sha256, original_filename, uploaded_by
    )
    select d.org_id, d.id, 1, d.storage_path, d.mime_type, d.size_bytes, d.sha256, 'sample-document.pdf', d.owner_user_id
      from public.documents d where d.org_id = v_org;
  end if;

  perform private.seed_demo_escrow(v_org, v_landlord, v_contractor, v_prop_hort, v_unit_b);
  perform private.seed_demo_reviews(v_org, v_landlord, v_tenant, v_lease_jordan);
  perform private.seed_demo_workflows(v_org, v_landlord, v_tenant_jordan, v_prop_tower, v_wo_open);
  perform private.seed_demo_property_data(v_org, v_prop_tower);

  return jsonb_build_object(
    'ok', true,
    'org_id', v_org,
    'landlord', v_landlord,
    'tenant', v_tenant,
    'contractor', v_contractor,
    'reset_at', now()
  );
end;
$$;

-- Also callable as private.reset_demo_data() so grants stay consistent with other helpers.
create or replace function private.reset_demo_data()
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select public.reset_demo_data();
$$;

--------------------------------------------------------------------------------
-- Privileges
--------------------------------------------------------------------------------
revoke all on table private.demo_personas from public, anon, authenticated;
grant all on table private.demo_personas to service_role;

revoke all on function
  private.protect_org_sample_flag(),
  private.protect_demo_membership(),
  private.ensure_demo_auth_user(text, text, text, text),
  private.set_demo_password(text),
  private.demo_user_password(),
  private.seed_demo_escrow(uuid, uuid, uuid, uuid, bigint),
  private.seed_demo_reviews(uuid, uuid, uuid, bigint),
  private.seed_demo_workflows(uuid, uuid, bigint, uuid, bigint),
  private.seed_demo_property_data(uuid, uuid),
  private.delete_sample_org_rows(uuid),
  private.reset_demo_data(),
  public.reset_demo_data()
from public, anon, authenticated;

grant execute on function
  private.org_is_sample(uuid),
  private.user_is_demo(uuid),
  private.is_demo_user(),
  private.can_access_org(uuid)
to anon, authenticated, service_role;

grant execute on function
  private.ensure_demo_auth_user(text, text, text, text),
  private.set_demo_password(text),
  private.demo_user_password(),
  private.seed_demo_escrow(uuid, uuid, uuid, uuid, bigint),
  private.seed_demo_reviews(uuid, uuid, uuid, bigint),
  private.seed_demo_workflows(uuid, uuid, bigint, uuid, bigint),
  private.seed_demo_property_data(uuid, uuid),
  private.delete_sample_org_rows(uuid),
  private.reset_demo_data(),
  public.reset_demo_data()
to service_role;

revoke all on function
  private.org_is_sample(uuid),
  private.user_is_demo(uuid),
  private.is_demo_user(),
  private.can_access_org(uuid)
from public;

-- Provision the three demo auth users. The password is generated and stored in Vault only.
-- It can later be overridden with DEMO_LOGIN_PASSWORD / DEMO_USER_PASSWORD. The sample
-- organization is seeded at the end of the later demo_mode follow-up migrations.
select private.set_demo_password();
