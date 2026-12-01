-- AI operations workflows (in-app engine + ElevenLabs agent tools).
--
--   * workflow_runs / workflow_steps: a durable job layer for lib/workflows/* (status, retries with backoff,
--     idempotency keys, per-step results so a retried run resumes after its last finished step).
--   * ai_runs: every model call (input hash only, model, validated output, confidence, latency, cost).
--   * human_review_queue: drafted replies and formal notices waiting for a landlord's approval.
--   * communications: every outbound/inbound message (email, SMS, voice, in-app) with consent decisions.
--   * contact_consents: SMS (TCPA) / voice consent and opt-outs per tenant.
--   * automation_settings: per-organization switches (auto-send formal notices, quiet hours, alerts).
--   * screening_criteria, prescreens, showings: Fair Housing-safe prescreen and tour booking.
--   * asset_warranties: warranty enrichment for maintenance triage.
--   * document_chunks (pgvector): lease and building-rule passages for retrieval under RLS.
--   * vendors.on_call (+ contractors.on_call when the escrow schema is present).
--
-- Service account: the engine runs as the dedicated NOLOGIN role workflow_engine (switched to by the app
-- server, like service_role), which has only the table privileges and RLS policies granted below: no
-- BYPASSRLS, no access to private.* tables, Vault, Plaid items, applicant checks or the audit log, and no
-- DELETE anywhere. Its writes are attributed in audit_log.db_role = 'workflow_engine'.
-- Tenant-facing assistant tools keep running as the signed-in user (role authenticated) under RLS.

create extension if not exists vector with schema extensions;

-------------------------------------------------------------------------------
-- Service role for the workflow engine
-------------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'workflow_engine') then
    create role workflow_engine nologin noinherit;
  end if;
end $$;
-- The app connects as postgres (DATABASE_URL) and switches role per transaction, as it does for service_role.
do $$
begin
  execute 'grant workflow_engine to ' || quote_ident(current_user);
  if current_user <> 'postgres' and exists (select 1 from pg_roles where rolname = 'postgres') then
    execute 'grant workflow_engine to postgres';
  end if;
exception when others then
  raise notice 'grant workflow_engine to the app login failed (%); grant it manually', sqlerrm;
end $$;
alter role workflow_engine set statement_timeout = '20s';
alter role workflow_engine set idle_in_transaction_session_timeout = '30s';
grant usage on schema public to workflow_engine;
grant usage on schema extensions to workflow_engine;
-- Supabase already grants this; explicit so the vector type and match_document_chunks() resolve for signed-in users.
grant usage on schema extensions to authenticated, service_role;
-- RLS policies on tables the engine reads call these attribute helpers.
grant usage on schema private to workflow_engine;


-------------------------------------------------------------------------------
-- Org stamping: the workflow engine (like service_role) supplies org_id explicitly for root rows it files
-- (e.g. website inquiries -> crm_leads). Same function as in the initial schema plus that one role.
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
    case when coalesce(current_setting('role', true), 'none') in ('service_role', 'workflow_engine', 'none') then new.org_id end);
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

-------------------------------------------------------------------------------
-- Extra attribute helpers
-------------------------------------------------------------------------------
create or replace function private.my_lease_ids()
returns setof bigint language sql stable security definer set search_path = '' as $$
  select l.id from public.leases l where l.tenant_id in (select private.my_tenant_ids())
$$;

create or replace function private.my_property_ids()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select u.property_id from public.units u where u.id in (select private.my_unit_ids())
$$;

-------------------------------------------------------------------------------
-- Per-organization automation settings
-------------------------------------------------------------------------------
create table public.automation_settings (
  org_id uuid primary key references public.organizations (id) on delete cascade,
  timezone text not null default 'America/Chicago' check (char_length(timezone) <= 60),
  -- false (default): day-5+ formal rent notices wait in the review queue for a landlord's approval.
  formal_notice_auto_send boolean not null default false,
  quiet_hours_start time not null default '21:00',
  quiet_hours_end time not null default '08:00',
  sms_enabled boolean not null default true,
  email_enabled boolean not null default true,
  -- Outbound ElevenLabs voice calls for emergencies (only to people with voice consent).
  voice_alerts_enabled boolean not null default false,
  pm_alert_email text check (pm_alert_email is null or (char_length(pm_alert_email) <= 320 and pm_alert_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  pm_alert_phone text check (pm_alert_phone is null or pm_alert_phone ~ '^\+[1-9][0-9]{6,14}$'),
  teams_alerts boolean not null default false,
  -- Where local law bans source-of-income discrimination, vouchers/benefits count toward income (default on).
  count_all_lawful_income boolean not null default true,
  gas_utility_phone text check (gas_utility_phone is null or char_length(gas_utility_phone) <= 40),
  reminder_days integer[] not null default '{1,3}' check (cardinality(reminder_days) <= 10),
  formal_days integer[] not null default '{5,10}' check (cardinality(formal_days) <= 10),
  last_rent_run_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-------------------------------------------------------------------------------
-- Consent (TCPA) and opt-outs
-------------------------------------------------------------------------------
create table public.contact_consents (
  tenant_id bigint primary key references public.tenants (id) on delete cascade,
  org_id uuid not null references public.organizations (id) on delete cascade,
  sms_consent_at timestamptz,
  sms_consent_source text check (sms_consent_source is null or char_length(sms_consent_source) <= 200),
  sms_opt_out_at timestamptz,
  email_opt_out_at timestamptz,
  voice_consent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index contact_consents_org_idx on public.contact_consents (org_id);

-------------------------------------------------------------------------------
-- Fair Housing-safe screening criteria (published per property, applied identically to every applicant)
-------------------------------------------------------------------------------
create table public.screening_criteria (
  property_id uuid primary key references public.properties (id) on delete cascade,
  org_id uuid not null references public.organizations (id) on delete cascade,
  min_income_to_rent numeric(4, 2) not null default 3.00 check (min_income_to_rent between 0 and 10),
  occupants_per_bedroom integer not null default 2 check (occupants_per_bedroom between 1 and 6),
  extra_occupants integer not null default 1 check (extra_occupants between 0 and 4),
  pet_policy text not null default 'cats_and_dogs' check (pet_policy in ('none', 'cats', 'dogs', 'cats_and_dogs', 'all')),
  max_pets integer not null default 2 check (max_pets between 0 and 10),
  max_move_in_days integer not null default 90 check (max_move_in_days between 0 and 365),
  notes text check (notes is null or char_length(notes) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index screening_criteria_org_idx on public.screening_criteria (org_id);

create table public.prescreens (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid references public.properties (id) on delete set null,
  unit_id bigint references public.units (id) on delete set null,
  lead_id bigint references public.crm_leads (id) on delete set null,
  profile_id uuid references public.profiles (id) on delete set null,
  source text not null default 'web' check (source in ('web', 'chat', 'voice', 'listing', 'sms')),
  -- Only these answers are ever collected: move-in date, monthly income, pets, occupant count.
  answers jsonb not null,
  criteria_snapshot jsonb not null,
  result text not null check (result in ('qualified', 'not_qualified')),
  reasons text[] not null default '{}',
  created_at timestamptz not null default now(),
  check (answers ?& array['move_in_date', 'monthly_income_cents', 'pets', 'occupants']
    and (answers - array['move_in_date', 'monthly_income_cents', 'pets', 'occupants', 'assistance_cents']) = '{}'::jsonb)
);
create index prescreens_org_idx on public.prescreens (org_id, created_at desc);
create index prescreens_property_idx on public.prescreens (property_id);
create index prescreens_unit_idx on public.prescreens (unit_id);
create index prescreens_lead_idx on public.prescreens (lead_id);
create index prescreens_profile_idx on public.prescreens (profile_id);

create table public.showings (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  unit_id bigint references public.units (id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'open' check (status in ('open', 'booked', 'cancelled', 'completed', 'no_show')),
  prescreen_id bigint references public.prescreens (id) on delete set null,
  booked_by uuid references public.profiles (id) on delete set null,
  booked_name text check (booked_name is null or char_length(booked_name) <= 120),
  booked_at timestamptz,
  calendar_event_id text check (calendar_event_id is null or char_length(calendar_event_id) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index showings_org_time_idx on public.showings (org_id, starts_at);
create index showings_property_idx on public.showings (property_id, status, starts_at);
create index showings_unit_idx on public.showings (unit_id);
create index showings_prescreen_idx on public.showings (prescreen_id);
create index showings_booked_by_idx on public.showings (booked_by);

-------------------------------------------------------------------------------
-- Warranties (maintenance enrichment) and on-call contractors
-------------------------------------------------------------------------------
create table public.asset_warranties (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  unit_id bigint references public.units (id) on delete cascade,
  category text not null check (category in ('plumbing', 'electrical', 'hvac', 'appliance', 'roofing', 'structural', 'pest', 'other')),
  item text not null check (char_length(item) between 1 and 120),
  provider text check (provider is null or char_length(provider) <= 120),
  provider_phone text check (provider_phone is null or char_length(provider_phone) <= 40),
  expires_on date,
  notes text check (notes is null or char_length(notes) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index asset_warranties_property_idx on public.asset_warranties (property_id, category);
create index asset_warranties_unit_idx on public.asset_warranties (unit_id);
create index asset_warranties_org_idx on public.asset_warranties (org_id);

alter table public.vendors add column if not exists on_call boolean not null default false;
alter table public.vendors add column if not exists on_call_rank integer not null default 100;
create index if not exists vendors_on_call_idx on public.vendors (org_id, category, on_call_rank) where on_call;

-- The escrow schema (public.contractors) may land before or after this migration; whichever runs second
-- adds the column. If escrow is applied later, run this statement once more (it is idempotent).
do $$
begin
  if to_regclass('public.contractors') is not null then
    alter table public.contractors add column if not exists on_call boolean not null default false;
    alter table public.contractors add column if not exists on_call_rank integer not null default 100;
    create index if not exists contractors_on_call_idx on public.contractors (org_id, trade, on_call_rank) where on_call;
  end if;
end $$;

-------------------------------------------------------------------------------
-- Retrieval corpus (pgvector)
-------------------------------------------------------------------------------
create table public.document_chunks (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid references public.properties (id) on delete cascade,   -- null = organization-wide
  lease_id bigint references public.leases (id) on delete cascade,        -- set = only that lease's tenants
  document_id uuid,                                                       -- public.documents.id (no FK: separate branch)
  source_kind text not null check (source_kind in ('lease', 'building_rules', 'faq', 'policy')),
  title text not null check (char_length(title) between 1 and 200),
  section text check (section is null or char_length(section) <= 200),
  chunk_index integer not null check (chunk_index >= 0),
  content text not null check (char_length(content) between 1 and 8000),
  content_sha256 text not null check (content_sha256 ~ '^[a-f0-9]{64}$'),
  embedding extensions.vector(1536) not null,
  embedding_model text not null check (char_length(embedding_model) <= 100),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  check (source_kind <> 'lease' or lease_id is not null)
);
create index document_chunks_scope_idx on public.document_chunks (org_id, property_id, lease_id);
create index document_chunks_lease_idx on public.document_chunks (lease_id);
create index document_chunks_property_idx on public.document_chunks (property_id);
create index document_chunks_document_idx on public.document_chunks (document_id);
create unique index document_chunks_dedupe_key on public.document_chunks
  (org_id, coalesce(property_id, '00000000-0000-0000-0000-000000000000'::uuid), coalesce(lease_id, 0), content_sha256);
create index document_chunks_embedding_idx on public.document_chunks
  using hnsw (embedding extensions.vector_cosine_ops);

-------------------------------------------------------------------------------
-- Durable job layer
-------------------------------------------------------------------------------
create table public.workflow_runs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid references public.properties (id) on delete set null,
  workflow text not null check (workflow in ('maintenance_triage', 'rent_collection', 'rent_reminder', 'payment_received',
    'applicant_prescreen', 'document_ingest', 'post_call', 'review_send', 'sms_inbound')),
  trigger text not null check (trigger in ('db_webhook', 'cron', 'agent_tool', 'post_call', 'sms', 'app', 'manual')),
  idempotency_key text not null check (char_length(idempotency_key) between 1 and 200),
  subject_table text check (subject_table is null or char_length(subject_table) <= 60),
  subject_id text check (subject_id is null or char_length(subject_id) <= 80),
  status text not null default 'queued' check (status in ('queued', 'running', 'succeeded', 'failed', 'cancelled')),
  attempts integer not null default 0 check (attempts >= 0),
  max_attempts integer not null default 5 check (max_attempts between 1 and 20),
  next_attempt_at timestamptz not null default now(),
  locked_at timestamptz,
  input jsonb not null default '{}'::jsonb check (pg_column_size(input) <= 16384),
  output jsonb,
  error text check (error is null or char_length(error) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  finished_at timestamptz,
  unique (workflow, idempotency_key)
);
create index workflow_runs_due_idx on public.workflow_runs (next_attempt_at) where status = 'queued';
create index workflow_runs_stuck_idx on public.workflow_runs (locked_at) where status = 'running';
create index workflow_runs_org_idx on public.workflow_runs (org_id, created_at desc);
create index workflow_runs_property_idx on public.workflow_runs (property_id);

create table public.workflow_steps (
  id bigint generated always as identity primary key,
  run_id uuid not null references public.workflow_runs (id) on delete cascade,
  org_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  status text not null check (status in ('running', 'succeeded', 'failed', 'skipped')),
  attempt integer not null default 1,
  output jsonb check (output is null or pg_column_size(output) <= 32768),
  error text check (error is null or char_length(error) <= 2000),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  unique (run_id, name)
);
create index workflow_steps_org_idx on public.workflow_steps (org_id);

create table public.ai_runs (
  id bigint generated always as identity primary key,
  org_id uuid references public.organizations (id) on delete cascade,
  run_id uuid references public.workflow_runs (id) on delete set null,
  property_id uuid references public.properties (id) on delete set null,
  workflow text not null check (char_length(workflow) <= 40),
  purpose text not null check (char_length(purpose) <= 60),
  provider text not null check (char_length(provider) <= 40),
  model text not null check (char_length(model) <= 100),
  input_sha256 text not null check (input_sha256 ~ '^[a-f0-9]{64}$'),   -- prompts are hashed, not stored
  output jsonb check (output is null or pg_column_size(output) <= 16384),
  status text not null check (status in ('ok', 'invalid_output', 'error', 'override', 'fallback')),
  attempts integer not null default 1,
  confidence numeric(4, 3) check (confidence is null or confidence between 0 and 1),
  safety_override boolean not null default false,
  latency_ms integer check (latency_ms is null or latency_ms >= 0),
  input_tokens integer,
  output_tokens integer,
  cost_usd numeric(12, 6),
  created_at timestamptz not null default now()
);
create index ai_runs_org_idx on public.ai_runs (org_id, created_at desc);
create index ai_runs_run_idx on public.ai_runs (run_id);
create index ai_runs_property_idx on public.ai_runs (property_id);

create table public.human_review_queue (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid references public.properties (id) on delete set null,
  tenant_id bigint references public.tenants (id) on delete set null,
  kind text not null check (kind in ('formal_notice', 'faq_escalation', 'maintenance_review', 'prescreen_review', 'post_call')),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'sent', 'superseded')),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  title text not null check (char_length(title) between 1 and 200),
  reason text check (reason is null or char_length(reason) <= 1000),
  channel text not null default 'email' check (channel in ('email', 'sms', 'in_app', 'none')),
  draft_subject text check (draft_subject is null or char_length(draft_subject) <= 200),
  draft_body text check (draft_body is null or char_length(draft_body) <= 5000),
  final_subject text check (final_subject is null or char_length(final_subject) <= 200),
  final_body text check (final_body is null or char_length(final_body) <= 5000),
  subject_table text check (subject_table is null or char_length(subject_table) <= 60),
  subject_id text check (subject_id is null or char_length(subject_id) <= 80),
  context jsonb not null default '{}'::jsonb check (pg_column_size(context) <= 16384),
  run_id uuid references public.workflow_runs (id) on delete set null,
  requested_by uuid references public.profiles (id) on delete set null,
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index human_review_queue_open_idx on public.human_review_queue (org_id, status, created_at desc);
create index human_review_queue_property_idx on public.human_review_queue (property_id);
create index human_review_queue_tenant_idx on public.human_review_queue (tenant_id);
create index human_review_queue_run_idx on public.human_review_queue (run_id);
create index human_review_queue_subject_idx on public.human_review_queue (subject_table, subject_id) where status = 'pending';

create table public.communications (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid references public.properties (id) on delete set null,
  tenant_id bigint references public.tenants (id) on delete set null,
  lead_id bigint references public.crm_leads (id) on delete set null,
  recipient_kind text not null check (recipient_kind in ('tenant', 'applicant', 'lead', 'manager', 'contractor')),
  to_masked text check (to_masked is null or char_length(to_masked) <= 80),   -- e.g. ***-***-1234, j***@example.com
  direction text not null default 'outbound' check (direction in ('outbound', 'inbound')),
  channel text not null check (channel in ('email', 'sms', 'voice', 'in_app', 'teams')),
  purpose text not null check (char_length(purpose) <= 60),
  subject text check (subject is null or char_length(subject) <= 200),
  body text check (body is null or char_length(body) <= 5000),
  status text not null check (status in ('queued', 'held_quiet_hours', 'blocked_no_consent', 'blocked_opt_out',
    'awaiting_approval', 'sent', 'delivered', 'failed', 'not_configured', 'received', 'cancelled')),
  provider text check (provider is null or char_length(provider) <= 40),
  provider_message_id text check (provider_message_id is null or char_length(provider_message_id) <= 120),
  error text check (error is null or char_length(error) <= 1000),
  review_id bigint references public.human_review_queue (id) on delete set null,
  run_id uuid references public.workflow_runs (id) on delete set null,
  scheduled_for timestamptz,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index communications_org_idx on public.communications (org_id, created_at desc);
create index communications_tenant_idx on public.communications (tenant_id, created_at desc);
create index communications_lead_idx on public.communications (lead_id);
create index communications_property_idx on public.communications (property_id);
create index communications_review_idx on public.communications (review_id);
create index communications_run_idx on public.communications (run_id);
create index communications_held_idx on public.communications (scheduled_for) where status = 'held_quiet_hours';

-------------------------------------------------------------------------------
-- Triggers: updated_at, same-organization checks, audit
-------------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['automation_settings', 'contact_consents', 'screening_criteria', 'showings', 'asset_warranties',
    'workflow_runs', 'human_review_queue', 'communications']
  loop
    execute format('create trigger %I before update on public.%I for each row execute function private.set_updated_at()',
      t || '_updated_at', t);
  end loop;
  foreach t in array array['automation_settings', 'contact_consents', 'screening_criteria', 'prescreens', 'showings',
    'asset_warranties', 'document_chunks', 'human_review_queue']
  loop
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function private.audit_row()',
      t || '_zz_audit', t);
  end loop;
end $$;

-- Every reference a row makes (property, unit, lease, tenant, lead) must be in the row's organization.
create or replace function private.check_automation_refs()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v jsonb := to_jsonb(new);
begin
  if tg_op = 'UPDATE' and new.org_id is distinct from old.org_id then
    raise exception 'org_id cannot change' using errcode = '42501';
  end if;
  if (v ->> 'property_id') is not null and not exists (
      select 1 from public.properties p where p.id = (v ->> 'property_id')::uuid and p.org_id = new.org_id) then
    raise exception 'Property belongs to another organization' using errcode = '42501';
  end if;
  if (v ->> 'unit_id') is not null and not exists (
      select 1 from public.units u where u.id = (v ->> 'unit_id')::bigint and u.org_id = new.org_id
        and ((v ->> 'property_id') is null or u.property_id = (v ->> 'property_id')::uuid)) then
    raise exception 'Unit belongs to another organization or property' using errcode = '42501';
  end if;
  if (v ->> 'lease_id') is not null and not exists (
      select 1 from public.leases l where l.id = (v ->> 'lease_id')::bigint and l.org_id = new.org_id) then
    raise exception 'Lease belongs to another organization' using errcode = '42501';
  end if;
  if (v ->> 'tenant_id') is not null and not exists (
      select 1 from public.tenants t where t.id = (v ->> 'tenant_id')::bigint and t.org_id = new.org_id) then
    raise exception 'Tenant belongs to another organization' using errcode = '42501';
  end if;
  if (v ->> 'lead_id') is not null and not exists (
      select 1 from public.crm_leads x where x.id = (v ->> 'lead_id')::bigint and x.org_id = new.org_id) then
    raise exception 'Lead belongs to another organization' using errcode = '42501';
  end if;
  if (v ->> 'run_id') is not null and not exists (
      select 1 from public.workflow_runs r where r.id = (v ->> 'run_id')::uuid and r.org_id = new.org_id) then
    raise exception 'Workflow run belongs to another organization' using errcode = '42501';
  end if;
  return new;
end;
$$;
do $$
declare t text;
begin
  foreach t in array array['contact_consents', 'screening_criteria', 'prescreens', 'showings', 'asset_warranties',
    'document_chunks', 'workflow_runs', 'ai_runs', 'human_review_queue', 'communications']
  loop
    execute format('create trigger %I before insert or update on public.%I for each row execute function private.check_automation_refs()',
      t || '_01_same_org', t);
  end loop;
end $$;

create or replace function private.check_workflow_step_org()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.workflow_runs r where r.id = new.run_id and r.org_id = new.org_id) then
    raise exception 'Workflow run belongs to another organization' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger workflow_steps_01_same_org before insert or update on public.workflow_steps
  for each row execute function private.check_workflow_step_org();

-- Managers may decide a review item, but not rewrite what the AI drafted or why it was queued.
create or replace function private.protect_review_fields()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user in ('authenticated', 'anon') then
    if (to_jsonb(new) - 'status' - 'final_subject' - 'final_body' - 'decided_by' - 'decided_at' - 'updated_at')
       <> (to_jsonb(old) - 'status' - 'final_subject' - 'final_body' - 'decided_by' - 'decided_at' - 'updated_at') then
      raise exception 'Only the decision fields of a review item can change' using errcode = '42501';
    end if;
    if old.status <> 'pending' then
      raise exception 'This review item was already decided' using errcode = '42501';
    end if;
    new.decided_by := auth.uid();
    new.decided_at := now();
  end if;
  return new;
end;
$$;
create trigger human_review_queue_protect before update on public.human_review_queue
  for each row execute function private.protect_review_fields();

-------------------------------------------------------------------------------
-- Row Level Security
-------------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['automation_settings', 'contact_consents', 'screening_criteria', 'prescreens', 'showings',
    'asset_warranties', 'document_chunks', 'workflow_runs', 'workflow_steps', 'ai_runs', 'human_review_queue', 'communications']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    -- The engine's own policy; what it may actually do is limited by the grants further down.
    execute format('create policy %I on public.%I for all to workflow_engine using (true) with check (true)', t || ': workflow engine', t);
  end loop;
end $$;

-- Managed scope used below: admins -> whole current organization; landlords -> managed properties.
create policy "automation_settings: admins manage" on public.automation_settings for all to authenticated
  using (org_id = (select private.current_org_id()) and (select private.is_org_admin()))
  with check (org_id = (select private.current_org_id()) and (select private.is_org_admin()));
create policy "automation_settings: managers read" on public.automation_settings for select to authenticated
  using (org_id = (select private.current_org_id()) and (select private.is_org_manager()));

create policy "contact_consents: tenant manages own" on public.contact_consents for all to authenticated
  using (tenant_id in (select private.my_tenant_ids()))
  with check (tenant_id in (select private.my_tenant_ids()) and org_id = (select private.current_org_id()));
create policy "contact_consents: managers read" on public.contact_consents for select to authenticated
  using (org_id = (select private.current_org_id())
    and ((select private.is_org_admin()) or tenant_id in (select private.managed_tenant_ids())));

create policy "screening_criteria: public for published listings" on public.screening_criteria for select to anon, authenticated
  using (property_id in (select p.id from public.properties p where p.listing_status = 'published'));
create policy "screening_criteria: managers" on public.screening_criteria for all to authenticated
  using (property_id in (select private.managed_property_ids()))
  with check (org_id = (select private.current_org_id()) and property_id in (select private.managed_property_ids()));

create policy "prescreens: managers read" on public.prescreens for select to authenticated
  using (org_id = (select private.current_org_id())
    and ((select private.is_org_admin()) or property_id in (select private.managed_property_ids())));
create policy "prescreens: applicant reads own" on public.prescreens for select to authenticated
  using (profile_id = (select auth.uid()));

create policy "showings: managers" on public.showings for all to authenticated
  using (property_id in (select private.managed_property_ids()))
  with check (org_id = (select private.current_org_id()) and property_id in (select private.managed_property_ids()));
create policy "showings: visitor reads own" on public.showings for select to authenticated
  using (booked_by = (select auth.uid()));

create policy "asset_warranties: managers" on public.asset_warranties for all to authenticated
  using (property_id in (select private.managed_property_ids()))
  with check (org_id = (select private.current_org_id()) and property_id in (select private.managed_property_ids()));

-- Retrieval: tenants see only their own lease's passages plus organization/property-wide rules for the
-- properties they rent; landlords see their managed properties; admins the whole organization.
create policy "document_chunks: managers" on public.document_chunks for all to authenticated
  using (org_id = (select private.current_org_id())
    and ((select private.is_org_admin()) or property_id in (select private.managed_property_ids())))
  with check (org_id = (select private.current_org_id())
    and ((select private.is_org_admin()) or property_id in (select private.managed_property_ids())));
create policy "document_chunks: tenant reads own scope" on public.document_chunks for select to authenticated
  using (org_id = (select private.current_org_id()) and (
    lease_id in (select private.my_lease_ids())
    or (lease_id is null and source_kind <> 'lease'
        and (property_id is null or property_id in (select private.my_property_ids()))
        and exists (select 1 from private.my_tenant_ids()))
  ));

create policy "workflow_runs: managers read" on public.workflow_runs for select to authenticated
  using (org_id = (select private.current_org_id())
    and ((select private.is_org_admin()) or ((select private.is_org_manager()) and property_id in (select private.managed_property_ids()))));
create policy "workflow_steps: managers read" on public.workflow_steps for select to authenticated
  using (run_id in (select r.id from public.workflow_runs r));
create policy "ai_runs: managers read" on public.ai_runs for select to authenticated
  using (org_id = (select private.current_org_id())
    and ((select private.is_org_admin()) or ((select private.is_org_manager()) and property_id in (select private.managed_property_ids()))));
-- The signed-in assistant logs its own model calls (lease Q&A) as the user.
create policy "ai_runs: signed-in user logs own" on public.ai_runs for insert to authenticated
  with check (org_id = (select private.current_org_id()) and run_id is null);

create policy "human_review_queue: managers read" on public.human_review_queue for select to authenticated
  using (org_id = (select private.current_org_id())
    and ((select private.is_org_admin()) or ((select private.is_org_manager()) and property_id in (select private.managed_property_ids()))));
create policy "human_review_queue: managers decide" on public.human_review_queue for update to authenticated
  using (org_id = (select private.current_org_id())
    and ((select private.is_org_admin()) or ((select private.is_org_manager()) and property_id in (select private.managed_property_ids()))))
  with check (org_id = (select private.current_org_id()));
-- A tenant's assistant conversation can hand a question to a person (never read the queue back).
create policy "human_review_queue: tenant escalates" on public.human_review_queue for insert to authenticated
  with check (org_id = (select private.current_org_id()) and kind = 'faq_escalation' and status = 'pending'
    and requested_by = (select auth.uid()) and tenant_id in (select private.my_tenant_ids()));

create policy "communications: managers read" on public.communications for select to authenticated
  using (org_id = (select private.current_org_id())
    and ((select private.is_org_admin()) or ((select private.is_org_manager()) and property_id in (select private.managed_property_ids()))));
create policy "communications: tenant reads own" on public.communications for select to authenticated
  using (tenant_id in (select private.my_tenant_ids()) and direction = 'outbound' and status in ('sent', 'delivered'));

-- Existing tables the engine works with: read-only except where it files or updates tickets and notices.
do $$
declare t text;
begin
  foreach t in array array['organizations', 'memberships', 'profiles', 'properties', 'units', 'tenants', 'leases',
    'rent_charges', 'payments', 'payment_attempts', 'vendors', 'work_orders', 'work_order_events', 'crm_leads', 'notifications']
  loop
    execute format('create policy %I on public.%I for select to workflow_engine using (true)', t || ': workflow engine reads', t);
  end loop;
end $$;
create policy "work_orders: workflow engine triages" on public.work_orders for update to workflow_engine using (true) with check (true);
create policy "work_orders: workflow engine files" on public.work_orders for insert to workflow_engine with check (true);
create policy "work_order_events: workflow engine writes" on public.work_order_events for insert to workflow_engine with check (true);
create policy "notifications: workflow engine writes" on public.notifications for insert to workflow_engine with check (true);
create policy "crm_leads: workflow engine writes" on public.crm_leads for insert to workflow_engine with check (true);
create policy "crm_leads: workflow engine updates" on public.crm_leads for update to workflow_engine using (true) with check (true);
create policy "crm_activities: workflow engine writes" on public.crm_activities for insert to workflow_engine with check (true);
do $$
begin
  if to_regclass('public.contractors') is not null then
    execute 'create policy "contractors: workflow engine reads" on public.contractors for select to workflow_engine using (true)';
    execute 'grant select on public.contractors to workflow_engine';
  end if;
  if to_regclass('public.documents') is not null then
    execute 'create policy "documents: workflow engine reads" on public.documents for select to workflow_engine using (true)';
    execute 'grant select on public.documents to workflow_engine';
  end if;
end $$;

-------------------------------------------------------------------------------
-- Grants
-------------------------------------------------------------------------------
grant select on public.screening_criteria to anon;
grant select, insert, update, delete on public.automation_settings, public.screening_criteria, public.showings,
  public.asset_warranties to authenticated;
grant select, insert, update on public.contact_consents to authenticated;
grant select, insert, delete on public.document_chunks to authenticated;
grant select on public.prescreens, public.workflow_runs, public.workflow_steps, public.communications to authenticated;
grant select, insert on public.ai_runs to authenticated;
grant select, insert, update (status, final_subject, final_body, decided_by, decided_at, updated_at) on public.human_review_queue to authenticated;

grant select on public.organizations, public.memberships, public.profiles, public.properties, public.units, public.tenants,
  public.leases, public.rent_charges, public.payments, public.payment_attempts, public.vendors, public.work_orders,
  public.work_order_events, public.crm_leads, public.notifications to workflow_engine;
grant insert, update (priority, status, vendor_id, scheduled_for, updated_at) on public.work_orders to workflow_engine;
grant insert on public.work_order_events, public.notifications, public.crm_activities to workflow_engine;
grant insert, update (stage, notes, last_contacted_at, follow_up_on, updated_at) on public.crm_leads to workflow_engine;
grant select, insert, update on public.automation_settings, public.contact_consents, public.prescreens, public.showings,
  public.workflow_runs, public.workflow_steps, public.ai_runs, public.human_review_queue, public.communications,
  public.document_chunks to workflow_engine;
grant select on public.screening_criteria, public.asset_warranties to workflow_engine;
grant usage, select on all sequences in schema public to workflow_engine, authenticated;
grant all on public.automation_settings, public.contact_consents, public.screening_criteria, public.prescreens,
  public.showings, public.asset_warranties, public.document_chunks, public.workflow_runs, public.workflow_steps,
  public.ai_runs, public.human_review_queue, public.communications to service_role;
grant execute on function private.current_org_id(), private.org_role(), private.is_org_admin(), private.is_org_manager(),
  private.managed_property_ids(), private.managed_unit_ids(), private.my_tenant_ids(), private.my_unit_ids(),
  private.managed_tenant_ids() to workflow_engine;
revoke all on function private.my_lease_ids(), private.my_property_ids(), private.check_automation_refs(),
  private.check_workflow_step_org(), private.protect_review_fields() from public, anon;
grant execute on function private.my_lease_ids(), private.my_property_ids() to authenticated, workflow_engine, service_role;

-------------------------------------------------------------------------------
-- RPC: retrieval under the caller's RLS (SECURITY INVOKER on purpose)
-------------------------------------------------------------------------------
create or replace function public.match_document_chunks(
  p_query extensions.vector(1536),
  p_property uuid default null,
  p_lease bigint default null,
  p_count integer default 6,
  p_min_similarity double precision default 0.2
)
returns table (id bigint, title text, section text, source_kind text, lease_id bigint, property_id uuid,
  content text, similarity double precision)
language sql stable security invoker set search_path = '' as $$
  select c.id, c.title, c.section, c.source_kind, c.lease_id, c.property_id, c.content,
         1 - (c.embedding operator(extensions.<=>) p_query) as similarity
  from public.document_chunks c
  where (p_property is null or c.property_id = p_property or c.property_id is null)
    and (p_lease is null or c.lease_id = p_lease or c.lease_id is null)
    and 1 - (c.embedding operator(extensions.<=>) p_query) >= p_min_similarity
  order by c.embedding operator(extensions.<=>) p_query
  limit least(greatest(p_count, 1), 12)
$$;
revoke all on function public.match_document_chunks(extensions.vector, uuid, bigint, integer, double precision) from public, anon;
grant execute on function public.match_document_chunks(extensions.vector, uuid, bigint, integer, double precision)
  to authenticated, workflow_engine, service_role;

-------------------------------------------------------------------------------
-- Private maintenance photos: "<auth uid>/<work order id>/<file>". The uploader and the ticket's managers
-- (via work_orders RLS) can read them; nobody can list other folders.
-------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('maintenance-photos', 'maintenance-photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'image/heic'])
on conflict (id) do update
  set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy "maintenance-photos: upload to own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'maintenance-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "maintenance-photos: uploader or ticket managers read" on storage.objects for select to authenticated
  using (bucket_id = 'maintenance-photos' and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or ((storage.foldername(name))[2] ~ '^[0-9]{1,18}$'
        and (storage.foldername(name))[2]::bigint in (select w.id from public.work_orders w where w.unit_id in (select private.managed_unit_ids())))
  ));

-------------------------------------------------------------------------------
-- Scheduler: every 5 minutes pg_cron POSTs a signed "tick" to the app (drain queued runs, send messages held
-- for quiet hours, and run rent collection once a day at 9:00 in each organization's time zone). It uses the
-- same Vault secrets as the database webhooks and stays inert until they exist.
-------------------------------------------------------------------------------
create or replace function private.automation_tick()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_url text;
  v_secret text;
  v_body jsonb;
begin
  select d.decrypted_secret into v_url from vault.decrypted_secrets d where d.name = 'app_webhook_url';
  select d.decrypted_secret into v_secret from vault.decrypted_secrets d where d.name = 'app_webhook_secret';
  if v_url is null or v_secret is null then
    return;
  end if;
  v_url := regexp_replace(v_url, '/api/webhooks/supabase/?$', '/api/automation/cron');
  v_body := jsonb_build_object('id', gen_random_uuid(), 'type', 'TICK', 'table', 'automation',
    'sent_at', extract(epoch from now())::bigint, 'record', '{}'::jsonb);
  perform net.http_post(
    url := v_url,
    body := v_body,
    headers := jsonb_build_object('Content-Type', 'application/json',
      'X-Webhook-Signature', encode(extensions.hmac(convert_to(v_body::text, 'utf8'), convert_to(v_secret, 'utf8'), 'sha256'), 'hex')),
    timeout_milliseconds := 5000
  );
exception when others then
  raise warning 'automation_tick failed: %', sqlerrm;
end;
$$;
revoke all on function private.automation_tick() from public, anon, authenticated;
grant execute on function private.automation_tick() to service_role;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('automation-tick', '*/5 * * * *', 'select private.automation_tick()');
  end if;
exception when others then
  raise notice 'automation-tick not scheduled (%); use the Vercel cron in vercel.json instead', sqlerrm;
end $$;

-- Retention for the new logs (SRG data minimization).
insert into private.retention_policy (name, keep) values
  ('ai_runs', interval '1 year'),
  ('workflow_runs', interval '1 year'),
  ('communications', interval '3 years')
on conflict (name) do nothing;

create or replace function private.purge_automation_expired()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v jsonb := '{}'::jsonb;
  n integer;
begin
  delete from public.ai_runs where created_at < now() - private.keep('ai_runs');
  get diagnostics n = row_count; v := v || jsonb_build_object('ai_runs', n);
  delete from public.workflow_runs where status in ('succeeded', 'failed', 'cancelled')
    and coalesce(finished_at, updated_at) < now() - private.keep('workflow_runs');
  get diagnostics n = row_count; v := v || jsonb_build_object('workflow_runs', n);
  delete from public.communications where created_at < now() - private.keep('communications');
  get diagnostics n = row_count; v := v || jsonb_build_object('communications', n);
  insert into public.audit_log (db_role, action, table_name, detail)
  values (coalesce(nullif(current_setting('role', true), 'none'), session_user), 'PURGE', 'retention:automation', v);
  return v;
end;
$$;
revoke all on function private.purge_automation_expired() from public, anon, authenticated;
grant execute on function private.purge_automation_expired() to service_role;
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('purge-automation-expired', '27 8 * * *', 'select private.purge_automation_expired()');
  end if;
exception when others then
  raise notice 'purge-automation-expired not scheduled: %', sqlerrm;
end $$;
