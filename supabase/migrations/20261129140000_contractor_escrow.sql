-- Contractor escrow / milestone payments.
--
-- A landlord (org admin/landlord) opens a project on a property they manage, invites a general contractor
-- (GC), and the GC brings subcontractors. Money moves milestone by milestone: the landlord funds the project,
-- the contractor submits a milestone with evidence, the landlord (and an inspector when required) approves,
-- and the server releases the milestone net of retainage, with optional pass-through splits to subs. A
-- conditional lien waiver must be on file before a release; retainage is released at final completion.
--
-- Same patterns as the rest of the schema: org_id stamped from the parent and immutable, RLS default deny
-- and FORCE RLS, (select ...) wrapped security-definer helpers, an index on every foreign key, audit
-- triggers on every table, pinned search_path, no PUBLIC execute. The ledger is append-only double entry.
--
-- Runs after the document library (20261129130600): evidence and lien waivers reference documents rows.
--
-- Not legal advice: holding third-party funds can require money-transmitter or escrow licensing. See
-- MAINTENANCE_LOG.md (Known issues) and docs/ESCROW.md.

-------------------------------------------------------------------------------
-- Roles: contractors and inspectors are members of the landlord's organization with no management rights.
-------------------------------------------------------------------------------
-- The document library (20261129130600) already added 'contractor' and 'subcontractor'; escrow adds
-- 'inspector'. Membership role for a linked contractor: 'contractor' (GC), 'subcontractor' (sub) or
-- 'inspector' (inspection trade); see private.link_contractor_accounts.
alter table public.memberships drop constraint if exists memberships_role_check;
alter table public.memberships add constraint memberships_role_check
  check (role in ('admin', 'landlord', 'tenant', 'auditor', 'contractor', 'subcontractor', 'inspector'));

-- Contractors and inspectors do not get the org-wide member directory (tenants' names and emails).
drop policy "profiles: self or same org" on public.profiles;
create policy "profiles: self or same org" on public.profiles for select to authenticated
  using (
    id = (select auth.uid())
    or (
      coalesce((select private.org_role()), '') not in ('contractor', 'subcontractor', 'inspector')
      and id in (select m.user_id from public.memberships m where m.org_id = (select private.current_org_id()))
    )
  );

-------------------------------------------------------------------------------
-- Tables
-------------------------------------------------------------------------------
create table public.contractors (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid references public.profiles (id) on delete set null,          -- the contractor's login, once linked
  parent_id bigint references public.contractors (id) on delete set null,   -- subs: the GC that brought them
  kind text not null default 'general' check (kind in ('general', 'sub')),
  company_name text not null check (char_length(company_name) between 1 and 120),
  contact_name text check (char_length(contact_name) <= 120),
  email text check (email is null or (char_length(email) <= 254 and email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  phone text check (char_length(phone) <= 40),
  trade text not null default 'general' check (trade in ('general', 'carpentry', 'electrical', 'plumbing', 'hvac',
    'roofing', 'painting', 'flooring', 'drywall', 'concrete', 'landscaping', 'demolition', 'cleaning', 'inspection')),
  license_number text check (char_length(license_number) <= 60),
  license_state text check (license_state is null or license_state ~ '^[A-Z]{2}$'),
  coi_expires_on date,                                                       -- certificate of insurance
  w9_status text not null default 'missing' check (w9_status in ('missing', 'requested', 'received')),
  stripe_account_id text unique check (stripe_account_id is null or stripe_account_id ~ '^acct_[A-Za-z0-9]+$'),
  payouts_enabled boolean not null default false,
  status text not null default 'invited' check (status in ('invited', 'active', 'inactive')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (kind = 'sub' or parent_id is null)
);
create index contractors_org_idx on public.contractors (org_id, company_name);
create index contractors_user_idx on public.contractors (user_id);
create index contractors_parent_idx on public.contractors (parent_id);
create unique index contractors_org_email_key on public.contractors (org_id, lower(email)) where email is not null;

create table public.escrow_projects (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete restrict,
  unit_id bigint references public.units (id) on delete set null,
  gc_contractor_id bigint references public.contractors (id) on delete restrict,
  title text not null check (char_length(title) between 1 and 140),
  kind text not null default 'renovation' check (kind in ('renovation', 'turnover', 'repair', 'capex')),
  scope text check (char_length(scope) <= 8000),
  contract_cents bigint not null check (contract_cents > 0 and contract_cents <= 100000000000),
  retainage_bps integer not null default 1000 check (retainage_bps between 0 and 2000),   -- 10% = 1000
  funding_mode text not null default 'per_milestone' check (funding_mode in ('full', 'per_milestone')),
  status text not null default 'draft' check (status in ('draft', 'active', 'on_hold', 'completed', 'cancelled')),
  starts_on date,
  target_completion_on date,
  substantial_completion_on date,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (target_completion_on is null or starts_on is null or target_completion_on >= starts_on)
);
create index escrow_projects_org_idx on public.escrow_projects (org_id, status, created_at desc);
create index escrow_projects_property_idx on public.escrow_projects (property_id);
create index escrow_projects_unit_idx on public.escrow_projects (unit_id);
create index escrow_projects_gc_idx on public.escrow_projects (gc_contractor_id);
create index escrow_projects_created_by_idx on public.escrow_projects (created_by);

create table public.project_members (
  project_id bigint not null references public.escrow_projects (id) on delete cascade,
  contractor_id bigint not null references public.contractors (id) on delete cascade,
  org_id uuid not null references public.organizations (id) on delete cascade,
  role text not null check (role in ('gc', 'sub', 'inspector')),
  added_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (project_id, contractor_id)
);
create index project_members_contractor_idx on public.project_members (contractor_id);
create index project_members_org_idx on public.project_members (org_id);
create index project_members_added_by_idx on public.project_members (added_by);
create unique index project_members_one_gc on public.project_members (project_id) where role = 'gc';

create table public.milestones (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations (id) on delete cascade,
  project_id bigint not null references public.escrow_projects (id) on delete cascade,
  position smallint not null default 1 check (position between 1 and 100),
  title text not null check (char_length(title) between 1 and 140),
  description text check (char_length(description) <= 4000),
  amount_cents bigint not null check (amount_cents >= 0 and amount_cents <= 100000000000),
  retainage_bps integer check (retainage_bps between 0 and 2000),            -- null = project default
  due_on date,
  assignee_contractor_id bigint references public.contractors (id) on delete set null,   -- sub scope; null = GC
  requires_photos boolean not null default true,
  requires_inspection boolean not null default false,
  requires_lien_waiver boolean not null default true,
  requires_inspector_approval boolean not null default false,
  status text not null default 'pending'
    check (status in ('pending', 'submitted', 'approved', 'disputed', 'released', 'cancelled')),
  approved_at timestamptz,
  approved_by uuid references public.profiles (id) on delete set null,
  inspector_approved_at timestamptz,
  inspector_approved_by uuid references public.profiles (id) on delete set null,
  released_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index milestones_project_idx on public.milestones (project_id, position);
create index milestones_org_status_idx on public.milestones (org_id, status, due_on);
create index milestones_assignee_idx on public.milestones (assignee_contractor_id);
create index milestones_approved_by_idx on public.milestones (approved_by);
create index milestones_inspector_idx on public.milestones (inspector_approved_by);

-- Joint-check style pass-through: part of a milestone's release goes straight to a sub.
create table public.milestone_splits (
  milestone_id bigint not null references public.milestones (id) on delete cascade,
  contractor_id bigint not null references public.contractors (id) on delete restrict,
  org_id uuid not null references public.organizations (id) on delete cascade,
  amount_cents bigint not null check (amount_cents > 0),
  created_at timestamptz not null default now(),
  primary key (milestone_id, contractor_id)
);
create index milestone_splits_contractor_idx on public.milestone_splits (contractor_id);
create index milestone_splits_org_idx on public.milestone_splits (org_id);

create table public.milestone_submissions (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations (id) on delete cascade,
  milestone_id bigint not null references public.milestones (id) on delete cascade,
  contractor_id bigint not null references public.contractors (id) on delete restrict,
  submitted_by uuid default auth.uid() references public.profiles (id) on delete set null,
  notes text check (char_length(notes) <= 4000),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'superseded')),
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  decision_note text check (char_length(decision_note) <= 2000),
  created_at timestamptz not null default now()
);
create index milestone_submissions_milestone_idx on public.milestone_submissions (milestone_id, created_at desc);
create index milestone_submissions_contractor_idx on public.milestone_submissions (contractor_id);
create index milestone_submissions_org_idx on public.milestone_submissions (org_id, status);
create index milestone_submissions_submitted_by_idx on public.milestone_submissions (submitted_by);
create index milestone_submissions_decided_by_idx on public.milestone_submissions (decided_by);

-- Evidence points at the document library (documents.id, added when that migration lands) or a link.
create table public.milestone_evidence (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations (id) on delete cascade,
  submission_id bigint not null references public.milestone_submissions (id) on delete cascade,
  kind text not null check (kind in ('photo', 'inspection', 'lien_waiver', 'invoice', 'other')),
  label text not null check (char_length(label) between 1 and 200),
  document_id uuid,
  url text check (url is null or (char_length(url) <= 1000 and url ~ '^https://')),
  uploaded_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index milestone_evidence_submission_idx on public.milestone_evidence (submission_id);
create index milestone_evidence_org_idx on public.milestone_evidence (org_id);
create index milestone_evidence_document_idx on public.milestone_evidence (document_id);
create index milestone_evidence_uploaded_by_idx on public.milestone_evidence (uploaded_by);

create table public.change_orders (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations (id) on delete cascade,
  project_id bigint not null references public.escrow_projects (id) on delete cascade,
  milestone_id bigint references public.milestones (id) on delete set null,
  title text not null check (char_length(title) between 1 and 140),
  reason text check (char_length(reason) <= 4000),
  amount_delta_cents bigint not null check (amount_delta_cents between -100000000000 and 100000000000),
  days_delta integer not null default 0 check (days_delta between -365 and 365),
  status text not null default 'proposed' check (status in ('proposed', 'approved', 'rejected')),
  requested_by_contractor_id bigint references public.contractors (id) on delete set null,
  requested_by uuid default auth.uid() references public.profiles (id) on delete set null,
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index change_orders_project_idx on public.change_orders (project_id, created_at desc);
create index change_orders_org_idx on public.change_orders (org_id, status);
create index change_orders_milestone_idx on public.change_orders (milestone_id);
create index change_orders_contractor_idx on public.change_orders (requested_by_contractor_id);
create index change_orders_requested_by_idx on public.change_orders (requested_by);
create index change_orders_decided_by_idx on public.change_orders (decided_by);

create table public.lien_waivers (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations (id) on delete cascade,
  project_id bigint not null references public.escrow_projects (id) on delete cascade,
  milestone_id bigint references public.milestones (id) on delete set null,   -- null = final (retainage) waiver
  contractor_id bigint not null references public.contractors (id) on delete restrict,
  kind text not null check (kind in ('conditional', 'unconditional')),
  scope text not null default 'progress' check (scope in ('progress', 'final')),
  through_amount_cents bigint not null check (through_amount_cents >= 0),
  signed_on date not null,
  document_id uuid,
  recorded_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index lien_waivers_project_idx on public.lien_waivers (project_id, milestone_id);
create index lien_waivers_milestone_idx on public.lien_waivers (milestone_id, contractor_id, kind);
create index lien_waivers_contractor_idx on public.lien_waivers (contractor_id);
create index lien_waivers_org_idx on public.lien_waivers (org_id);
create index lien_waivers_document_idx on public.lien_waivers (document_id);
create index lien_waivers_recorded_by_idx on public.lien_waivers (recorded_by);

create table public.disputes (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations (id) on delete cascade,
  project_id bigint not null references public.escrow_projects (id) on delete cascade,
  milestone_id bigint references public.milestones (id) on delete set null,
  opened_by uuid default auth.uid() references public.profiles (id) on delete set null,
  opened_by_role text not null check (opened_by_role in ('landlord', 'contractor', 'inspector')),
  reason text not null check (char_length(reason) between 1 and 4000),
  status text not null default 'open' check (status in ('open', 'resolved', 'withdrawn')),
  resolution text check (char_length(resolution) <= 4000),
  resolved_by uuid references public.profiles (id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);
create index disputes_project_idx on public.disputes (project_id, status);
create index disputes_milestone_idx on public.disputes (milestone_id);
create index disputes_org_idx on public.disputes (org_id, status);
create index disputes_opened_by_idx on public.disputes (opened_by);
create index disputes_resolved_by_idx on public.disputes (resolved_by);
create unique index disputes_one_open_per_milestone on public.disputes (milestone_id) where status = 'open';

create table public.dispute_messages (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations (id) on delete cascade,
  dispute_id bigint not null references public.disputes (id) on delete cascade,
  author uuid default auth.uid() references public.profiles (id) on delete set null,
  author_role text not null check (author_role in ('landlord', 'contractor', 'inspector', 'system')),
  body text not null check (char_length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index dispute_messages_dispute_idx on public.dispute_messages (dispute_id, created_at);
create index dispute_messages_org_idx on public.dispute_messages (org_id);
create index dispute_messages_author_idx on public.dispute_messages (author);

-- Append-only double entry. Every row moves amount_cents from credit_account to debit_account:
--   funded             escrow_clearing  <- owner_funding     (landlord payment initiated; ACH may still settle)
--   held               escrow_held      <- escrow_clearing   (funds settled and held for the project)
--   released           contractor_payout <- escrow_held      (milestone net of retainage, per payee)
--   retained           retainage_held   <- escrow_held       (retainage withheld at a milestone release)
--   retainage_released contractor_payout <- retainage_held   (final completion)
--   refunded           owner_funding    <- escrow_held | escrow_clearing  (returned / failed funding)
--   reversed           escrow_held      <- contractor_payout (a Stripe transfer was reversed)
create table public.escrow_ledger (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations (id) on delete cascade,
  project_id bigint not null references public.escrow_projects (id) on delete restrict,
  milestone_id bigint references public.milestones (id) on delete restrict,
  contractor_id bigint references public.contractors (id) on delete restrict,
  entry_type text not null check (entry_type in ('funded', 'held', 'released', 'retained', 'retainage_released', 'refunded', 'reversed')),
  debit_account text not null check (debit_account in ('owner_funding', 'escrow_clearing', 'escrow_held', 'retainage_held', 'contractor_payout')),
  credit_account text not null check (credit_account in ('owner_funding', 'escrow_clearing', 'escrow_held', 'retainage_held', 'contractor_payout')),
  amount_cents bigint not null check (amount_cents > 0 and amount_cents <= 100000000000),
  memo text check (char_length(memo) <= 500),
  method text not null default 'manual' check (method in ('manual', 'stripe')),
  stripe_object_id text check (stripe_object_id is null or stripe_object_id ~ '^(pi|tr|trr|re|ch|py)_[A-Za-z0-9]+$'),
  idempotency_key text unique check (char_length(idempotency_key) <= 200),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  check (debit_account <> credit_account),
  check (
    (entry_type = 'funded' and debit_account = 'escrow_clearing' and credit_account = 'owner_funding')
    or (entry_type = 'held' and debit_account = 'escrow_held' and credit_account = 'escrow_clearing')
    or (entry_type = 'released' and debit_account = 'contractor_payout' and credit_account = 'escrow_held')
    or (entry_type = 'retained' and debit_account = 'retainage_held' and credit_account = 'escrow_held')
    or (entry_type = 'retainage_released' and debit_account = 'contractor_payout' and credit_account = 'retainage_held')
    or (entry_type = 'refunded' and debit_account = 'owner_funding' and credit_account in ('escrow_held', 'escrow_clearing'))
    or (entry_type = 'reversed' and debit_account = 'escrow_held' and credit_account = 'contractor_payout')
  ),
  check (entry_type not in ('released', 'retainage_released', 'reversed') or contractor_id is not null)
);
create index escrow_ledger_project_idx on public.escrow_ledger (project_id, created_at);
create index escrow_ledger_org_idx on public.escrow_ledger (org_id, entry_type);
create index escrow_ledger_milestone_idx on public.escrow_ledger (milestone_id);
create index escrow_ledger_contractor_idx on public.escrow_ledger (contractor_id);
create index escrow_ledger_created_by_idx on public.escrow_ledger (created_by);

-------------------------------------------------------------------------------
-- Attribute helpers (security definer, stable; wrapped as (select ...) in policies)
-------------------------------------------------------------------------------
-- Contractor records linked to the caller in the current organization.
create or replace function private.my_contractor_ids()
returns setof bigint language sql stable security definer set search_path = '' as $$
  select c.id from public.contractors c
  where c.user_id = (select auth.uid())
    and c.org_id = nullif(current_setting('app.org_id', true), '')::uuid
$$;

-- Projects the caller manages (property in managed_property_ids()).
create or replace function private.managed_project_ids()
returns setof bigint language sql stable security definer set search_path = '' as $$
  select p.id from public.escrow_projects p where p.property_id in (select private.managed_property_ids())
$$;

-- Projects the caller works on as a contractor or inspector, and in which role.
-- Replaces the document library's placeholder (setof uuid via to_regclass) with the real membership lookup.
drop function if exists private.my_project_ids();
create or replace function private.my_project_ids()
returns setof bigint language sql stable security definer set search_path = '' as $$
  select pm.project_id from public.project_members pm where pm.contractor_id in (select private.my_contractor_ids())
$$;

create or replace function private.my_inspector_project_ids()
returns setof bigint language sql stable security definer set search_path = '' as $$
  select pm.project_id from public.project_members pm
  where pm.contractor_id in (select private.my_contractor_ids()) and pm.role = 'inspector'
$$;

-- Projects where the caller is the general contractor.
create or replace function private.my_gc_role_project_ids()
returns setof bigint language sql stable security definer set search_path = '' as $$
  select pm.project_id from public.project_members pm
  where pm.contractor_id in (select private.my_contractor_ids()) and pm.role = 'gc'
$$;

create or replace function private.my_gc_project_ids()
returns setof bigint language sql stable security definer set search_path = '' as $$
  select pm.project_id from public.project_members pm
  where pm.contractor_id in (select private.my_contractor_ids()) and pm.role in ('gc', 'inspector')
$$;

-- Milestones a contractor may see: GC and inspector see the whole project; a sub sees only milestones in
-- its scope (assigned to it, or with a pass-through split to it).
create or replace function private.my_milestone_ids()
returns setof bigint language sql stable security definer set search_path = '' as $$
  select m.id from public.milestones m where m.project_id in (select private.my_gc_project_ids())
  union
  select m.id from public.milestones m
  where m.project_id in (select private.my_project_ids())
    and (m.assignee_contractor_id in (select private.my_contractor_ids())
         or m.id in (select s.milestone_id from public.milestone_splits s where s.contractor_id in (select private.my_contractor_ids())))
$$;

-- Contractors visible to a contractor: themselves, subs they brought, and the other members of their projects.
create or replace function private.visible_contractor_ids()
returns setof bigint language sql stable security definer set search_path = '' as $$
  select id from public.contractors where id in (select private.my_contractor_ids())
  union select c.id from public.contractors c where c.parent_id in (select private.my_contractor_ids())
  union select pm.contractor_id from public.project_members pm where pm.project_id in (select private.my_gc_project_ids())
  union select pm.contractor_id from public.project_members pm where pm.role = 'gc' and pm.project_id in (select private.my_project_ids())
$$;

create or replace function private.my_project_property_ids()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select p.property_id from public.escrow_projects p where p.id in (select private.my_project_ids())
$$;

-------------------------------------------------------------------------------
-- Org stamping for the escrow tables (from the parent row) and same-org checks on every reference.
-------------------------------------------------------------------------------
create or replace function private.stamp_escrow_org()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v jsonb := to_jsonb(new);
  v_org uuid;
  v_ref bigint;
begin
  if tg_op = 'UPDATE' and new.org_id is distinct from old.org_id then
    raise exception 'org_id cannot change' using errcode = '42501';
  end if;
  v_org := case tg_table_name
    when 'escrow_projects' then (select p.org_id from public.properties p where p.id = (v ->> 'property_id')::uuid)
    when 'project_members' then (select p.org_id from public.escrow_projects p where p.id = (v ->> 'project_id')::bigint)
    when 'milestones' then (select p.org_id from public.escrow_projects p where p.id = (v ->> 'project_id')::bigint)
    when 'change_orders' then (select p.org_id from public.escrow_projects p where p.id = (v ->> 'project_id')::bigint)
    when 'lien_waivers' then (select p.org_id from public.escrow_projects p where p.id = (v ->> 'project_id')::bigint)
    when 'disputes' then (select p.org_id from public.escrow_projects p where p.id = (v ->> 'project_id')::bigint)
    when 'escrow_ledger' then (select p.org_id from public.escrow_projects p where p.id = (v ->> 'project_id')::bigint)
    when 'milestone_splits' then (select m.org_id from public.milestones m where m.id = (v ->> 'milestone_id')::bigint)
    when 'milestone_submissions' then (select m.org_id from public.milestones m where m.id = (v ->> 'milestone_id')::bigint)
    when 'milestone_evidence' then (select s.org_id from public.milestone_submissions s where s.id = (v ->> 'submission_id')::bigint)
    when 'dispute_messages' then (select d.org_id from public.disputes d where d.id = (v ->> 'dispute_id')::bigint)
    else null
  end;
  if tg_table_name = 'contractors' then
    v_org := coalesce(
      (select c.org_id from public.contractors c where c.id = (v ->> 'parent_id')::bigint),
      private.current_org_id(),
      case when coalesce(current_setting('role', true), 'none') in ('service_role', 'none') then new.org_id end);
  end if;
  if tg_op = 'UPDATE' then v_org := old.org_id; end if;
  if v_org is null then
    raise exception 'No organization for this record' using errcode = '42501';
  end if;
  if new.org_id is not null and new.org_id is distinct from v_org then
    raise exception 'Record does not belong to your organization' using errcode = '42501';
  end if;
  new.org_id := v_org;

  -- Every contractor / unit / milestone reference must stay inside the same organization.
  foreach v_ref in array array[(v ->> 'contractor_id')::bigint, (v ->> 'gc_contractor_id')::bigint,
    (v ->> 'assignee_contractor_id')::bigint, (v ->> 'requested_by_contractor_id')::bigint]
  loop
    if v_ref is not null and not exists (select 1 from public.contractors c where c.id = v_ref and c.org_id = v_org) then
      raise exception 'Contractor belongs to another organization' using errcode = '42501';
    end if;
  end loop;
  if tg_table_name = 'escrow_projects' and (v ->> 'unit_id') is not null
     and not exists (select 1 from public.units u where u.id = (v ->> 'unit_id')::bigint
                     and u.property_id = (v ->> 'property_id')::uuid) then
    raise exception 'Unit is not part of this property' using errcode = '42501';
  end if;
  if tg_table_name in ('change_orders', 'lien_waivers', 'disputes', 'escrow_ledger') and (v ->> 'milestone_id') is not null
     and not exists (select 1 from public.milestones m where m.id = (v ->> 'milestone_id')::bigint
                     and m.project_id = (v ->> 'project_id')::bigint) then
    raise exception 'Milestone is not part of this project' using errcode = '42501';
  end if;
  return new;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['contractors', 'escrow_projects', 'project_members', 'milestones', 'milestone_splits',
    'milestone_submissions', 'milestone_evidence', 'change_orders', 'lien_waivers', 'disputes', 'dispute_messages',
    'escrow_ledger']
  loop
    execute format('create trigger %I before insert or update on public.%I for each row execute function private.stamp_escrow_org()',
      t || '_00_stamp_org', t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function private.audit_row()',
      t || '_zz_audit', t);
  end loop;
  foreach t in array array['contractors', 'escrow_projects', 'milestones']
  loop
    execute format('create trigger %I before update on public.%I for each row execute function private.set_updated_at()',
      t || '_updated_at', t);
  end loop;
end $$;

-------------------------------------------------------------------------------
-- Business invariants enforced in the database (the server computes amounts; these are the backstop).
-------------------------------------------------------------------------------
create or replace function private.escrow_balance(p_project bigint, p_account text)
returns bigint language sql stable security definer set search_path = '' as $$
  select coalesce(sum(case when debit_account = p_account then amount_cents else 0 end), 0)
       - coalesce(sum(case when credit_account = p_account then amount_cents else 0 end), 0)
  from public.escrow_ledger where project_id = p_project
$$;

-- Ledger rows can never change or disappear (append-only), not even through the service role.
create or replace function private.escrow_ledger_immutable()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'The escrow ledger is append-only; post a reversing entry instead' using errcode = '42501';
end;
$$;
create trigger escrow_ledger_no_update before update or delete on public.escrow_ledger
  for each row execute function private.escrow_ledger_immutable();
create trigger escrow_ledger_no_truncate before truncate on public.escrow_ledger
  for each statement execute function private.escrow_ledger_immutable();

-- Before a ledger row: releases need an approved milestone (inspector too, when required) and a
-- conditional lien waiver from the payee; nothing may overdraw the held or retainage balances or pay a
-- milestone more than its amount; retainage is released only after every milestone is released.
create or replace function private.escrow_ledger_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  m public.milestones;
  v_paid bigint;
begin
  if new.entry_type in ('released', 'retained') then
    select * into m from public.milestones where id = new.milestone_id;
    if m.id is null then raise exception 'A release needs a milestone' using errcode = '23514'; end if;
    if m.status not in ('approved', 'released') then
      raise exception 'Milestone % is not approved', m.id using errcode = '23514';
    end if;
    if m.requires_inspector_approval and m.inspector_approved_at is null then
      raise exception 'Milestone % needs inspector approval first', m.id using errcode = '23514';
    end if;
    if exists (select 1 from public.disputes d where d.milestone_id = m.id and d.status = 'open') then
      raise exception 'Milestone % is in dispute', m.id using errcode = '23514';
    end if;
    if new.entry_type = 'released' and m.requires_lien_waiver and not exists (
      select 1 from public.lien_waivers w
      where w.milestone_id = m.id and w.contractor_id = new.contractor_id and w.kind = 'conditional'
        and w.through_amount_cents >= new.amount_cents) then
      raise exception 'A conditional lien waiver from the payee is required before release' using errcode = '23514';
    end if;
    select coalesce(sum(amount_cents), 0) into v_paid from public.escrow_ledger
    where milestone_id = m.id and entry_type in ('released', 'retained');
    if v_paid + new.amount_cents > m.amount_cents then
      raise exception 'Release exceeds the milestone amount' using errcode = '23514';
    end if;
  end if;
  if new.entry_type = 'retainage_released' and exists (
    select 1 from public.milestones x where x.project_id = new.project_id and x.status not in ('released', 'cancelled')) then
    raise exception 'Retainage is released only after every milestone is released' using errcode = '23514';
  end if;
  if new.credit_account in ('escrow_held', 'retainage_held', 'escrow_clearing', 'contractor_payout')
     and private.escrow_balance(new.project_id, new.credit_account) < new.amount_cents then
    raise exception 'Insufficient % balance for this project', new.credit_account using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger escrow_ledger_01_guard before insert on public.escrow_ledger
  for each row execute function private.escrow_ledger_guard();

-- Milestone state machine. Contractors never update milestones directly (no policy); a submission moves the
-- milestone to 'submitted'. Managers approve / dispute / cancel; 'released' only once the ledger covers it.
create or replace function private.milestone_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_paid bigint;
begin
  if tg_op = 'UPDATE' then
    if old.status = 'released' and (new.amount_cents <> old.amount_cents or new.status <> 'released') then
      raise exception 'A released milestone cannot change' using errcode = '23514';
    end if;
    if new.status = 'released' and old.status <> 'released' then
      select coalesce(sum(amount_cents), 0) into v_paid from public.escrow_ledger
      where milestone_id = new.id and entry_type in ('released', 'retained');
      if v_paid < new.amount_cents then
        raise exception 'Milestone is not fully paid out in the ledger' using errcode = '23514';
      end if;
      new.released_at := coalesce(new.released_at, now());
    end if;
    if new.status = 'approved' and old.status <> 'approved' then
      new.approved_at := now();
      new.approved_by := coalesce(auth.uid(), new.approved_by);
    end if;
  end if;
  if exists (select 1 from public.milestone_splits s where s.milestone_id = new.id
             group by s.milestone_id having sum(s.amount_cents) > new.amount_cents) then
    raise exception 'Splits exceed the milestone amount' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger milestones_01_guard before insert or update on public.milestones
  for each row execute function private.milestone_guard();

create or replace function private.milestone_splits_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select sum(amount_cents) from public.milestone_splits where milestone_id = new.milestone_id)
     > (select amount_cents from public.milestones where id = new.milestone_id) then
    raise exception 'Splits exceed the milestone amount' using errcode = '23514';
  end if;
  if exists (select 1 from public.milestones where id = new.milestone_id and status = 'released') then
    raise exception 'A released milestone cannot change' using errcode = '23514';
  end if;
  return null;
end;
$$;
create constraint trigger milestone_splits_10_guard after insert or update on public.milestone_splits
  deferrable initially immediate for each row execute function private.milestone_splits_guard();

-- A submission puts the milestone in review; the submitter must be on the project and the milestone in scope.
create or replace function private.milestone_submission_apply()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    update public.milestone_submissions set status = 'superseded'
    where milestone_id = new.milestone_id and status = 'pending' and id <> new.id;
    update public.milestones set status = 'submitted'
    where id = new.milestone_id and status in ('pending', 'submitted');
  end if;
  return null;
end;
$$;
create trigger milestone_submissions_10_apply after insert on public.milestone_submissions
  for each row execute function private.milestone_submission_apply();

-- Client-side guards. SECURITY INVOKER on purpose: current_user is then the caller's role, so statements
-- issued by the security-definer triggers above (current_user = owner) and by the server's service role are
-- trusted, while a direct statement from an authenticated client is checked.
create or replace function private.is_client_statement()
returns boolean language sql stable set search_path = '' as $$
  select current_user in ('authenticated', 'anon')
$$;

-- Contractors propose change orders and submit work; only managers decide.
create or replace function private.protect_escrow_decisions()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if not private.is_client_statement() or (select private.is_org_manager()) then
    return new;
  end if;
  if tg_table_name = 'change_orders' then
    if new.status <> 'proposed' then
      raise exception 'Change orders start as proposed' using errcode = '42501';
    end if;
    new.decided_by := null; new.decided_at := null; new.requested_by := auth.uid();
  elsif tg_table_name = 'milestone_submissions' then
    if new.status <> 'pending' then raise exception 'Only the landlord decides submissions' using errcode = '42501'; end if;
    new.decided_by := null; new.decided_at := null; new.decision_note := null;
    new.submitted_by := auth.uid();
  elsif tg_table_name = 'milestones' then
    -- The only change a non-manager (the project's inspector) may make is the inspection sign-off.
    if (to_jsonb(new) - array['inspector_approved_at', 'inspector_approved_by', 'updated_at'])
       is distinct from (to_jsonb(old) - array['inspector_approved_at', 'inspector_approved_by', 'updated_at']) then
      raise exception 'Only the landlord changes milestones' using errcode = '42501';
    end if;
    new.inspector_approved_by := auth.uid();
    new.inspector_approved_at := coalesce(new.inspector_approved_at, now());
  elsif tg_table_name = 'disputes' and tg_op = 'UPDATE' then
    raise exception 'Only the landlord resolves disputes' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger change_orders_02_protect before insert or update on public.change_orders
  for each row execute function private.protect_escrow_decisions();
create trigger milestone_submissions_02_protect before insert or update on public.milestone_submissions
  for each row execute function private.protect_escrow_decisions();
create trigger milestones_02_protect before update on public.milestones
  for each row execute function private.protect_escrow_decisions();

-- Opening a dispute pauses the milestone (contractors cannot update milestones themselves).
create or replace function private.dispute_apply()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'open' and new.milestone_id is not null then
    update public.milestones set status = 'disputed'
    where id = new.milestone_id and status not in ('released', 'cancelled', 'disputed');
  end if;
  return null;
end;
$$;
create trigger disputes_10_apply after insert on public.disputes
  for each row execute function private.dispute_apply();

-- Payout fields on contractors are written only by the server (Stripe account.updated), never by clients.
create or replace function private.protect_contractor_payouts()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if not private.is_client_statement() then return new; end if;
  if tg_op = 'INSERT' then
    new.stripe_account_id := null; new.payouts_enabled := false;
    if not (select private.is_org_manager()) then new.user_id := null; end if;
  else
    new.stripe_account_id := old.stripe_account_id; new.payouts_enabled := old.payouts_enabled;
    if not (select private.is_org_manager()) then
      -- Compliance fields are verified by the landlord, not self-declared.
      new.user_id := old.user_id; new.kind := old.kind; new.parent_id := old.parent_id;
      new.status := old.status; new.w9_status := old.w9_status;
    end if;
  end if;
  return new;
end;
$$;
create trigger contractors_02_protect before insert or update on public.contractors
  for each row execute function private.protect_contractor_payouts();

-- Links invited contractor records to the account that signs in with the same confirmed email and gives
-- that account a contractor membership in the inviting organization. Called by the server at sign-in.
create or replace function private.link_contractor_accounts(p_user uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_email text;
  n integer;
begin
  select lower(u.email) into v_email from auth.users u where u.id = p_user and u.email_confirmed_at is not null;
  if v_email is null then return 0; end if;
  update public.contractors c set user_id = p_user, status = case when c.status = 'invited' then 'active' else c.status end
  where lower(c.email) = v_email and c.user_id is null;
  get diagnostics n = row_count;
  insert into public.memberships (org_id, user_id, role)
  select distinct on (c.org_id) c.org_id, p_user,
    case when c.trade = 'inspection' then 'inspector' when c.kind = 'sub' then 'subcontractor' else 'contractor' end
  from public.contractors c where c.user_id = p_user
  order by c.org_id, case c.kind when 'general' then 0 else 1 end
  on conflict (org_id, user_id) do nothing;
  return n;
end;
$$;

-------------------------------------------------------------------------------
-- Row Level Security
-------------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['contractors', 'escrow_projects', 'project_members', 'milestones', 'milestone_splits',
    'milestone_submissions', 'milestone_evidence', 'change_orders', 'lien_waivers', 'disputes', 'dispute_messages',
    'escrow_ledger']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
  end loop;
end $$;

-- contractors: managers manage the org directory; a contractor reads itself, its subs and its project
-- members; a GC adds and edits its own subs.
create policy "contractors: managers" on public.contractors for all to authenticated
  using (org_id = (select private.current_org_id()) and (select private.is_org_manager()))
  with check (org_id = (select private.current_org_id()) and (select private.is_org_manager()));
create policy "contractors: visible to contractors" on public.contractors for select to authenticated
  using (id in (select private.visible_contractor_ids()));
-- Row-level test (not a lookup) so a GC can read back the sub it just inserted (INSERT ... RETURNING).
create policy "contractors: gc reads own subs" on public.contractors for select to authenticated
  using (kind = 'sub' and parent_id in (select private.my_contractor_ids()));
create policy "contractors: gc adds subs" on public.contractors for insert to authenticated
  with check (kind = 'sub' and parent_id in (select private.my_contractor_ids()) and user_id is null);
create policy "contractors: gc edits subs" on public.contractors for update to authenticated
  using (kind = 'sub' and parent_id in (select private.my_contractor_ids()))
  with check (kind = 'sub' and parent_id in (select private.my_contractor_ids()));
create policy "contractors: self edits profile" on public.contractors for update to authenticated
  using (id in (select private.my_contractor_ids())) with check (id in (select private.my_contractor_ids()));

-- properties / units: contractors can read the address of the properties they work on.
create policy "properties: project contractors read" on public.properties for select to authenticated
  using (id in (select private.my_project_property_ids()));

create policy "escrow_projects: managed" on public.escrow_projects for all to authenticated
  using (property_id in (select private.managed_property_ids()))
  with check (property_id in (select private.managed_property_ids()));
create policy "escrow_projects: members read" on public.escrow_projects for select to authenticated
  using (id in (select private.my_project_ids()));

create policy "project_members: managed" on public.project_members for all to authenticated
  using (project_id in (select private.managed_project_ids()))
  with check (project_id in (select private.managed_project_ids()));
create policy "project_members: gc reads project" on public.project_members for select to authenticated
  using (project_id in (select private.my_gc_project_ids()) or contractor_id in (select private.my_contractor_ids()));
create policy "project_members: gc adds own subs" on public.project_members for insert to authenticated
  with check (
    role = 'sub'
    and project_id in (select private.my_gc_role_project_ids())
    and contractor_id in (select c.id from public.contractors c where c.parent_id in (select private.my_contractor_ids()))
  );

create policy "milestones: managed" on public.milestones for all to authenticated
  using (project_id in (select private.managed_project_ids()))
  with check (project_id in (select private.managed_project_ids()));
create policy "milestones: contractors read scope" on public.milestones for select to authenticated
  using (id in (select private.my_milestone_ids()));
-- Inspectors may record their sign-off (milestones_02_protect allows no other change).
create policy "milestones: inspector signs off" on public.milestones for update to authenticated
  using (project_id in (select private.my_inspector_project_ids()))
  with check (project_id in (select private.my_inspector_project_ids()));

create policy "milestone_splits: managed" on public.milestone_splits for all to authenticated
  using (milestone_id in (select m.id from public.milestones m where m.project_id in (select private.managed_project_ids())))
  with check (milestone_id in (select m.id from public.milestones m where m.project_id in (select private.managed_project_ids())));
create policy "milestone_splits: contractors read scope" on public.milestone_splits for select to authenticated
  using (milestone_id in (select private.my_milestone_ids())
         and (contractor_id in (select private.my_contractor_ids())
              or milestone_id in (select m.id from public.milestones m where m.project_id in (select private.my_gc_project_ids()))));

create policy "milestone_submissions: managed" on public.milestone_submissions for all to authenticated
  using (milestone_id in (select m.id from public.milestones m where m.project_id in (select private.managed_project_ids())))
  with check (milestone_id in (select m.id from public.milestones m where m.project_id in (select private.managed_project_ids())));
create policy "milestone_submissions: contractors read scope" on public.milestone_submissions for select to authenticated
  using (milestone_id in (select private.my_milestone_ids()));
create policy "milestone_submissions: contractors submit" on public.milestone_submissions for insert to authenticated
  with check (milestone_id in (select private.my_milestone_ids()) and contractor_id in (select private.my_contractor_ids())
              and status = 'pending');

create policy "milestone_evidence: managed" on public.milestone_evidence for all to authenticated
  using (submission_id in (select s.id from public.milestone_submissions s join public.milestones m on m.id = s.milestone_id
                           where m.project_id in (select private.managed_project_ids())))
  with check (submission_id in (select s.id from public.milestone_submissions s join public.milestones m on m.id = s.milestone_id
                                where m.project_id in (select private.managed_project_ids())));
create policy "milestone_evidence: contractors read scope" on public.milestone_evidence for select to authenticated
  using (submission_id in (select s.id from public.milestone_submissions s where s.milestone_id in (select private.my_milestone_ids())));
create policy "milestone_evidence: submitter attaches" on public.milestone_evidence for insert to authenticated
  with check (submission_id in (select s.id from public.milestone_submissions s
                                where s.contractor_id in (select private.my_contractor_ids()) and s.status = 'pending'));

create policy "change_orders: managed" on public.change_orders for all to authenticated
  using (project_id in (select private.managed_project_ids()))
  with check (project_id in (select private.managed_project_ids()));
create policy "change_orders: gc reads and proposes" on public.change_orders for select to authenticated
  using (project_id in (select private.my_gc_project_ids()));
create policy "change_orders: gc proposes" on public.change_orders for insert to authenticated
  with check (project_id in (select private.my_gc_role_project_ids())
              and requested_by_contractor_id in (select private.my_contractor_ids()) and status = 'proposed');

create policy "lien_waivers: managed" on public.lien_waivers for all to authenticated
  using (project_id in (select private.managed_project_ids()))
  with check (project_id in (select private.managed_project_ids()));
create policy "lien_waivers: contractors read" on public.lien_waivers for select to authenticated
  using (contractor_id in (select private.my_contractor_ids()) or project_id in (select private.my_gc_project_ids()));
create policy "lien_waivers: contractor signs own" on public.lien_waivers for insert to authenticated
  with check (contractor_id in (select private.my_contractor_ids()) and project_id in (select private.my_project_ids())
              and (milestone_id is null or milestone_id in (select private.my_milestone_ids())));

create policy "disputes: managed" on public.disputes for all to authenticated
  using (project_id in (select private.managed_project_ids()))
  with check (project_id in (select private.managed_project_ids()));
create policy "disputes: contractors read scope" on public.disputes for select to authenticated
  using (project_id in (select private.my_gc_project_ids()) or milestone_id in (select private.my_milestone_ids()));
create policy "disputes: contractors open" on public.disputes for insert to authenticated
  with check (milestone_id in (select private.my_milestone_ids()) and opened_by_role in ('contractor', 'inspector')
              and status = 'open');

create policy "dispute_messages: managed" on public.dispute_messages for all to authenticated
  using (dispute_id in (select d.id from public.disputes d where d.project_id in (select private.managed_project_ids())))
  with check (dispute_id in (select d.id from public.disputes d where d.project_id in (select private.managed_project_ids())));
create policy "dispute_messages: participants" on public.dispute_messages for select to authenticated
  using (dispute_id in (select d.id from public.disputes d
                        where d.project_id in (select private.my_gc_project_ids()) or d.milestone_id in (select private.my_milestone_ids())));
create policy "dispute_messages: participants post" on public.dispute_messages for insert to authenticated
  with check (author = (select auth.uid()) and author_role in ('contractor', 'inspector')
              and dispute_id in (select d.id from public.disputes d where d.status = 'open' and
                                 (d.project_id in (select private.my_gc_project_ids()) or d.milestone_id in (select private.my_milestone_ids()))));

-- Ledger: managers read and post (manual releases); Stripe-confirmed rows are posted by the server.
-- GC/inspector read the project's ledger; a sub reads only the rows paid to it.
create policy "escrow_ledger: managers read" on public.escrow_ledger for select to authenticated
  using (project_id in (select private.managed_project_ids()));
create policy "escrow_ledger: managers post" on public.escrow_ledger for insert to authenticated
  with check (project_id in (select private.managed_project_ids()) and method = 'manual' and created_by = (select auth.uid()));
create policy "escrow_ledger: contractors read" on public.escrow_ledger for select to authenticated
  using (project_id in (select private.my_gc_project_ids()) or contractor_id in (select private.my_contractor_ids()));

-------------------------------------------------------------------------------
-- Grants (least privilege) and function execute rights
-------------------------------------------------------------------------------
grant select, insert, update, delete on public.contractors, public.escrow_projects, public.project_members,
  public.milestones, public.milestone_splits, public.change_orders, public.lien_waivers, public.disputes
  to authenticated;
grant select, insert, update on public.milestone_submissions to authenticated;
grant select, insert on public.milestone_evidence, public.dispute_messages, public.escrow_ledger to authenticated;
revoke update, delete, truncate on public.escrow_ledger from authenticated, service_role;
grant select, insert on public.escrow_ledger to service_role;
grant all on public.contractors, public.escrow_projects, public.project_members, public.milestones,
  public.milestone_splits, public.milestone_submissions, public.milestone_evidence, public.change_orders,
  public.lien_waivers, public.disputes, public.dispute_messages to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;

revoke all on function private.my_contractor_ids(), private.managed_project_ids(), private.my_project_ids(),
  private.my_gc_project_ids(), private.my_gc_role_project_ids(), private.my_inspector_project_ids(), private.my_milestone_ids(), private.visible_contractor_ids(),
  private.my_project_property_ids(), private.escrow_balance(bigint, text), private.stamp_escrow_org(), private.dispute_apply(),
  private.escrow_ledger_immutable(), private.escrow_ledger_guard(), private.milestone_guard(),
  private.milestone_submission_apply(), private.milestone_splits_guard(), private.protect_escrow_decisions(), private.protect_contractor_payouts(),
  private.is_client_statement(),
  private.link_contractor_accounts(uuid)
  from public, anon, authenticated;
grant execute on function private.my_contractor_ids(), private.managed_project_ids(), private.my_project_ids(),
  private.my_gc_project_ids(), private.my_gc_role_project_ids(), private.my_inspector_project_ids(), private.my_milestone_ids(), private.is_client_statement(), private.visible_contractor_ids(),
  private.my_project_property_ids(), private.escrow_balance(bigint, text)
  to authenticated, service_role;
grant execute on function private.link_contractor_accounts(uuid) to service_role;

-------------------------------------------------------------------------------
-- Document library integration (20261129130600_document_library.sql)
-------------------------------------------------------------------------------
-- documents.project_id / milestone_id were placeholders (uuid, no FK); escrow ids are bigint identities.
-- They held no escrow references before this migration, so the conversion drops nothing meaningful.
alter table public.documents alter column project_id type bigint using null::bigint;
alter table public.documents alter column milestone_id type bigint using null::bigint;
alter table public.documents
  add constraint documents_project_fk foreign key (project_id) references public.escrow_projects (id) on delete set null,
  add constraint documents_milestone_fk foreign key (milestone_id) references public.milestones (id) on delete set null;
-- Evidence and lien waivers are documents rows (the file, versions and shares live in the library);
-- the escrow rows keep the decision data. Restrict deletes so an audited release keeps its paperwork.
alter table public.milestone_evidence
  add constraint milestone_evidence_document_fk foreign key (document_id) references public.documents (id) on delete restrict;
alter table public.lien_waivers
  add constraint lien_waivers_document_fk foreign key (document_id) references public.documents (id) on delete restrict;
alter table public.document_shares drop constraint if exists document_shares_grantee_role_check;
alter table public.document_shares add constraint document_shares_grantee_role_check
  check (grantee_role in ('admin', 'landlord', 'tenant', 'auditor', 'contractor', 'subcontractor', 'inspector'));

-- A document attached as evidence or a waiver must belong to the same organization and project.
create or replace function private.escrow_document_link_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_project bigint;
  v_doc public.documents;
begin
  if new.document_id is null then return new; end if;
  if tg_table_name = 'milestone_evidence' then
    select m.project_id into v_project from public.milestone_submissions s join public.milestones m on m.id = s.milestone_id
    where s.id = new.submission_id;
  else
    v_project := new.project_id;
  end if;
  select d.* into v_doc from public.documents d where d.id = new.document_id;
  if v_doc.id is null or v_doc.org_id <> new.org_id or v_doc.deleted_at is not null
     or (v_doc.project_id is not null and v_doc.project_id <> v_project) then
    raise exception 'That document is not part of this project' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger milestone_evidence_10_document before insert or update of document_id on public.milestone_evidence
  for each row execute function private.escrow_document_link_guard();
create trigger lien_waivers_10_document before insert or update of document_id on public.lien_waivers
  for each row execute function private.escrow_document_link_guard();
revoke all on function private.escrow_document_link_guard() from public, anon, authenticated;

-- Escrow-aware versions of the library's visibility helpers.
create or replace function private.is_contractor()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select private.org_role()) in ('contractor', 'subcontractor', 'inspector'), false)
$$;

create or replace function private.document_is_visible(p_doc public.documents)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    p_doc.org_id is not null
    and p_doc.org_id = (select private.current_org_id())
    and (
      p_doc.deleted_at is null
      or (select private.is_org_manager())
      or p_doc.owner_user_id = (select auth.uid())
    )
    and (
      (select private.is_org_admin())
      or (
        (select private.org_role()) = 'landlord'
        and (
          p_doc.owner_user_id = (select auth.uid())
          or p_doc.property_id in (select private.managed_property_ids())
          or p_doc.unit_id in (select private.managed_unit_ids())
          or p_doc.lease_id in (select l.id from public.leases l where l.unit_id in (select private.managed_unit_ids()))
          or p_doc.work_order_id in (select w.id from public.work_orders w where w.unit_id in (select private.managed_unit_ids()))
          or p_doc.payment_id in (
            select p.id from public.payments p
            join public.rent_charges c on c.id = p.charge_id
            join public.leases l on l.id = c.lease_id
            where l.unit_id in (select private.managed_unit_ids())
          )
          or p_doc.project_id in (select private.managed_project_ids())
        )
      )
      or (
        (select private.org_role()) = 'tenant'
        and (
          p_doc.owner_user_id = (select auth.uid())
          or p_doc.unit_id in (select private.my_unit_ids())
          or p_doc.lease_id in (select l.id from public.leases l where l.tenant_id in (select private.my_tenant_ids()))
          or p_doc.property_id in (select u.property_id from public.units u where u.id in (select private.my_unit_ids()))
          or p_doc.work_order_id in (select private.my_work_order_ids())
          or p_doc.payment_id in (select p.id from public.payments p where p.charge_id in (select private.my_charge_ids()))
        )
      )
      or (
        (select private.is_contractor())
        and (
          p_doc.owner_user_id = (select auth.uid())
          -- GCs and inspectors see the whole project's files; subs only files on milestones in their scope.
          or p_doc.project_id in (select private.my_gc_project_ids())
          or p_doc.milestone_id in (select private.my_milestone_ids())
        )
      )
      or exists (
        select 1 from public.document_shares s
        where s.document_id = p_doc.id
          and (
            s.grantee_user_id = (select auth.uid())
            or s.grantee_role = (select private.org_role())
          )
      )
    )
$$;

create or replace function private.document_can_insert(p_doc public.documents)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    p_doc.org_id = (select private.current_org_id())
    and p_doc.owner_user_id = (select auth.uid())
    and (
      (select private.is_org_manager())
      or (
        (select private.org_role()) = 'tenant'
        and p_doc.project_id is null
        and (p_doc.unit_id is null or p_doc.unit_id in (select private.my_unit_ids()))
        and (p_doc.lease_id is null or p_doc.lease_id in (select l.id from public.leases l where l.tenant_id in (select private.my_tenant_ids())))
        and (p_doc.property_id is null or p_doc.property_id in (select u.property_id from public.units u where u.id in (select private.my_unit_ids())))
        and (p_doc.work_order_id is null or p_doc.work_order_id in (select private.my_work_order_ids()))
        and (p_doc.payment_id is null or p_doc.payment_id in (select p.id from public.payments p where p.charge_id in (select private.my_charge_ids())))
      )
      or (
        (select private.is_contractor())
        and (p_doc.project_id is null or p_doc.project_id in (select private.my_project_ids()))
        and (p_doc.milestone_id is null or p_doc.milestone_id in (select private.my_milestone_ids()))
        and (p_doc.milestone_id is null or p_doc.project_id = (select m.project_id from public.milestones m where m.id = p_doc.milestone_id))
      )
    )
$$;

revoke all on function private.my_project_ids(), private.is_contractor(), private.document_is_visible(public.documents),
  private.document_can_insert(public.documents) from public, anon;
grant execute on function private.my_project_ids(), private.is_contractor(), private.document_is_visible(public.documents),
  private.document_can_insert(public.documents) to authenticated, service_role;
