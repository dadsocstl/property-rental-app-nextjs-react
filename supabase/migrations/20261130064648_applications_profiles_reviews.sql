-- Rental applications (multi-step drafts, KYC + bank verification), renter profiles and two-way reviews.
--
-- Same patterns as the rest of the schema: RLS default deny and FORCE RLS, security-definer helpers wrapped in
-- (select ...), org_id stamped by the database, field encryption of applicant PII, audit triggers on every new
-- table, pinned search_path, no PUBLIC execute, indexes on foreign keys and policy columns.
--
-- Application status codes (kept for compatibility with existing code) and what the app shows:
--   draft -> Draft | new -> Submitted | screening -> Under review | approved -> Approved | declined -> Denied |
--   withdrawn -> Withdrawn
--
-- Visibility rules (also in docs/APPLICATIONS_AND_REVIEWS.md):
--   * Drafts are visible to the applicant only. Landlords/admins see submitted applications for units they
--     manage (unchanged ABAC: admin = whole org, landlord = owned or assigned properties).
--   * A renter profile is visible to the renter, and to an admin/landlord who manages a unit the renter has
--     applied to (and consented to share the profile with on that application), or a unit the renter
--     leases or leased. No one can list or browse renters.
--   * Reviews ABOUT tenants: the reviewer, the reviewed tenant (published only), platform moderators, and
--     landlords/admins who could see that tenant's profile (applicant or tenant of theirs). Other tenants never.
--   * Reviews ABOUT landlords: the reviewer, the reviewed landlord (published only), moderators, and renters
--     (tenant membership or a submitted application). Landlords who are not renters never.
--   * A review needs a real lease between the two people: an ended lease, or an active one at least
--     private.review_min_lease_days() days old.
--   * Bank account and routing numbers are never stored: Plaid access tokens stay in Vault (sealed by the app);
--     tables keep institution, account type, the last 2-4 digits and the verification status only.

-------------------------------------------------------------------------------
-- Applications: draft workflow, multi-step details, consent + e-signature, bank summary, decision reason.
-------------------------------------------------------------------------------
alter table public.applications drop constraint applications_status_check;
alter table public.applications add constraint applications_status_check
  check (status in ('draft', 'new', 'screening', 'approved', 'declined', 'withdrawn'));

alter table public.applications
  add column current_step smallint not null default 1 check (current_step between 1 and 9),
  -- Rental history, employment, co-applicants/occupants, pets/vehicles, references. Encrypted by trigger
  -- (stored as a "pgp:j:..." JSON string) and decrypted by the server only for rows the caller can read.
  add column details jsonb not null default '{}'::jsonb,
  -- Per-application consent: show my renter profile to this landlord.
  add column share_profile boolean not null default false,
  add column consent_screening_at timestamptz,
  add column esign_name text check (esign_name is null or char_length(esign_name) between 2 and 200),
  add column esign_at timestamptz,
  add column esign_ip_hash text check (esign_ip_hash is null or esign_ip_hash ~ '^[0-9a-f]{16,64}$'),
  add column submitted_at timestamptz,
  add column bank_status text not null default 'not_started'
    check (bank_status in ('not_started', 'verified', 'pending', 'failed', 'expired')),
  add column bank_institution text check (bank_institution is null or char_length(bank_institution) <= 120),
  add column bank_account_subtype text check (bank_account_subtype is null or char_length(bank_account_subtype) <= 40),
  add column bank_mask text check (bank_mask is null or bank_mask ~ '^[0-9A-Za-z]{2,4}$'),
  add column bank_name_match text check (bank_name_match is null or bank_name_match in ('match', 'partial', 'mismatch', 'unknown')),
  add column bank_checked_at timestamptz,
  add column decision_reason text check (decision_reason is null or decision_reason in
    ('income', 'rental_history', 'identity', 'incomplete', 'screening_report', 'unit_unavailable', 'other')),
  -- True when a denial relied on screening information (FCRA adverse action notice needed).
  add column adverse_action_required boolean not null default false,
  add column adverse_action_sent_at timestamptz,
  add column is_sample boolean not null default false;

create index applications_draft_owner_idx on public.applications (submitted_by, unit_id, status);
create index applications_sample_idx on public.applications (is_sample) where is_sample;

-- Encrypt applications.details alongside the existing PII columns (same function, one more column).
create or replace function private.encrypt_pii_fields()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v jsonb := to_jsonb(new);
  v_text text;
begin
  if tg_table_name = 'tenants' then
    v_text := v ->> 'emergency_contact';
    if v_text is not null and v_text not like 'pgp:t:%' then
      if char_length(v_text) > 300 then raise exception 'Emergency contact is too long' using errcode = '23514'; end if;
      new.emergency_contact := private.encrypt_pii(v_text, 't');
    end if;
  elsif tg_table_name = 'applications' then
    if new.idv_json is not null and not (jsonb_typeof(new.idv_json) = 'string' and new.idv_json #>> '{}' like 'pgp:j:%') then
      new.idv_json := to_jsonb(private.encrypt_pii(new.idv_json::text, 'j'));
    end if;
    if new.income_json is not null and not (jsonb_typeof(new.income_json) = 'string' and new.income_json #>> '{}' like 'pgp:j:%') then
      new.income_json := to_jsonb(private.encrypt_pii(new.income_json::text, 'j'));
    end if;
    if new.details is not null and not (jsonb_typeof(new.details) = 'string' and new.details #>> '{}' like 'pgp:j:%') then
      if jsonb_typeof(new.details) <> 'object' then
        raise exception 'Application details must be an object' using errcode = '23514';
      end if;
      if octet_length(new.details::text) > 30000 then
        raise exception 'Application details are too long' using errcode = '23514';
      end if;
      new.details := to_jsonb(private.encrypt_pii(new.details::text, 'j'));
    end if;
  elsif tg_table_name = 'crm_leads' then
    if new.verification_json is not null and not (jsonb_typeof(new.verification_json) = 'string' and new.verification_json #>> '{}' like 'pgp:j:%') then
      new.verification_json := to_jsonb(private.encrypt_pii(new.verification_json::text, 'j'));
    end if;
  end if;
  return new;
end;
$$;

-- Plaintext of an encrypted jsonb column (server-side helpers only).
create or replace function private.decrypt_json(p_value jsonb)
returns jsonb language sql stable security definer set search_path = '' as $$
  select case
    when p_value is null then null
    when jsonb_typeof(p_value) = 'string' and p_value #>> '{}' like 'pgp:j:%'
      then extensions.pgp_sym_decrypt(decode(substr(p_value #>> '{}', 7), 'base64'), private.pii_key())::jsonb
    else p_value
  end
$$;

create or replace function private.unit_open_for_application(p_unit bigint)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.units u join public.properties p on p.id = u.property_id
    where u.id = p_unit and u.status in ('vacant', 'turnover') and p.listing_status = 'published'
  )
$$;

-- Applicants fill in and submit their own application; only management (of the application's organization)
-- decides, and only the server writes verification results.
create or replace function private.protect_application_fields()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_api boolean := current_user in ('authenticated', 'anon');
  v_manager boolean;
  v_diff jsonb;
  v_applicant_cols text[] := array['first_name', 'last_name', 'email', 'phone', 'employer', 'monthly_income_cents',
    'desired_move_in', 'notes', 'current_step', 'details', 'share_profile', 'consent_screening_at', 'esign_name',
    'esign_at', 'esign_ip_hash', 'status', 'updated_at'];
  v_key text;
begin
  if not v_api then
    return new;  -- service role / owner (server flows that already verified the caller)
  end if;
  v_manager := private.is_org_manager() and new.org_id = private.current_org_id()
    and (tg_op = 'INSERT' or new.submitted_by is distinct from auth.uid());

  if v_manager then
    if new.status = 'draft' then
      raise exception 'Management cannot create or edit draft applications' using errcode = '42501';
    end if;
    if tg_op = 'UPDATE' then
      if old.status = 'draft' then
        raise exception 'Draft applications belong to the applicant' using errcode = '42501';
      end if;
      -- What the applicant supplied and signed stays as they supplied and signed it.
      if new.details is distinct from old.details or new.esign_name is distinct from old.esign_name
         or new.esign_at is distinct from old.esign_at or new.consent_screening_at is distinct from old.consent_screening_at
         or new.share_profile is distinct from old.share_profile or new.submitted_by is distinct from old.submitted_by
         or new.submitted_at is distinct from old.submitted_at or new.is_sample is distinct from old.is_sample then
        raise exception 'Only the applicant can change their application answers' using errcode = '42501';
      end if;
      -- Online applications: the answers the applicant signed (staff-entered ones stay editable by staff).
      if old.submitted_by is not null and (
           new.first_name is distinct from old.first_name or new.last_name is distinct from old.last_name
           or new.email is distinct from old.email or new.phone is distinct from old.phone
           or new.employer is distinct from old.employer or new.monthly_income_cents is distinct from old.monthly_income_cents
           or new.desired_move_in is distinct from old.desired_move_in or new.unit_id is distinct from old.unit_id) then
        raise exception 'Only the applicant can change their application answers' using errcode = '42501';
      end if;
      if new.status = 'declined' and new.decision_reason in ('screening_report', 'identity', 'income', 'rental_history') then
        new.adverse_action_required := true;
      elsif new.status <> 'declined' then
        new.adverse_action_required := false;
      end if;
    end if;
    return new;
  end if;

  -- Applicants.
  if tg_op = 'INSERT' then
    if new.submitted_by is distinct from auth.uid() then
      raise exception 'Applications are created for yourself' using errcode = '42501';
    end if;
    if new.unit_id is null or not private.unit_open_for_application(new.unit_id) then
      raise exception 'That unit is not open for applications' using errcode = '42501';
    end if;
    if exists (select 1 from public.applications a where a.submitted_by = auth.uid() and a.unit_id = new.unit_id
               and a.status in ('draft', 'new', 'screening')) then
      raise exception 'You already have an open application for this unit' using errcode = '23505';
    end if;
    new.status := 'draft';
    new.tenant_id := null;
    new.idv_status := 'not_started'; new.idv_json := null; new.idv_checked_at := null;
    new.income_status := 'not_started'; new.income_verified_cents := null; new.income_json := null; new.income_checked_at := null;
    new.bank_status := 'not_started'; new.bank_institution := null; new.bank_account_subtype := null;
    new.bank_mask := null; new.bank_name_match := null; new.bank_checked_at := null;
    new.decision_note := null; new.decided_at := null; new.decision_reason := null;
    new.adverse_action_required := false; new.adverse_action_sent_at := null;
    new.submitted_at := null; new.is_sample := false;
    return new;
  end if;

  -- UPDATE by the applicant.
  if old.submitted_by is distinct from auth.uid() or new.submitted_by is distinct from old.submitted_by then
    raise exception 'Only management can change this application' using errcode = '42501';
  end if;
  v_diff := (select coalesce(jsonb_object_agg(n.key, n.value), '{}'::jsonb)
             from jsonb_each(to_jsonb(new)) n where n.value is distinct from to_jsonb(old) -> n.key);

  if old.status = 'draft' then
    -- submitted_at is stamped here on submission; whatever the client sent is ignored.
    new.submitted_at := old.submitted_at;
    v_diff := v_diff - 'submitted_at';
    for v_key in select jsonb_object_keys(v_diff) loop
      if not v_key = any (v_applicant_cols) then
        raise exception 'Only management can change %', v_key using errcode = '42501';
      end if;
    end loop;
    if new.status not in ('draft', 'new', 'withdrawn') then
      raise exception 'Only management can change this application' using errcode = '42501';
    end if;
    if new.status = 'new' then
      -- Submission gate: identity checked by the server, screening consent and e-signature present, unit open.
      if new.idv_status not in ('verified', 'review') then
        raise exception 'Verify your identity before submitting' using errcode = '42501';
      end if;
      if new.consent_screening_at is null or new.esign_name is null or new.esign_at is null then
        raise exception 'Agree to screening and sign the application before submitting' using errcode = '42501';
      end if;
      if not private.unit_open_for_application(new.unit_id) then
        raise exception 'That unit is no longer available' using errcode = '42501';
      end if;
      new.submitted_at := now();
    end if;
    return new;
  end if;

  -- Submitted applications: the applicant may withdraw, or change whether their profile is shared.
  if old.status in ('new', 'screening') and new.status in (old.status, 'withdrawn')
     and (v_diff - 'status' - 'share_profile' - 'updated_at') = '{}'::jsonb then
    return new;
  end if;
  if old.status in ('approved', 'declined') and new.status = old.status
     and (v_diff - 'share_profile' - 'updated_at') = '{}'::jsonb then
    return new;
  end if;
  raise exception 'Only management can change this application' using errcode = '42501';
end;
$$;

-- Leads move to "applied" when an application is submitted (not when a draft is started).
create or replace function private.link_application_to_lead()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_lead bigint;
begin
  if new.status <> 'new' or new.email is null or new.submitted_by is null then return new; end if;
  if tg_op = 'UPDATE' and old.status <> 'draft' then return new; end if;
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
drop trigger applications_link_lead on public.applications;
create trigger applications_link_lead after insert or update of status on public.applications
  for each row execute function private.link_application_to_lead();

-- Webhooks: a draft is not news for the landlord; submission is.
drop trigger if exists applications_webhook_insert on public.applications;
create trigger applications_webhook_insert after insert on public.applications
  for each row when (new.status <> 'draft') execute function private.notify_app();

-- Applications the caller submitted, and applications the caller may manage (never drafts).
create or replace function private.my_application_ids()
returns setof bigint language sql stable security definer set search_path = '' as $$
  select a.id from public.applications a where a.submitted_by = (select auth.uid())
$$;

create or replace function private.managed_application_ids()
returns setof bigint language sql stable security definer set search_path = '' as $$
  select a.id from public.applications a
  where a.org_id = (select private.current_org_id()) and a.status <> 'draft'
    and ((select private.is_org_admin()) or a.unit_id in (select private.managed_unit_ids()))
$$;

drop policy "applications: managed" on public.applications;
create policy "applications: managed" on public.applications for all to authenticated
  using (
    org_id = (select private.current_org_id()) and status <> 'draft'
    and ((select private.is_org_admin()) or unit_id in (select private.managed_unit_ids()))
  )
  with check (
    org_id = (select private.current_org_id()) and status <> 'draft'
    and ((select private.is_org_admin()) or unit_id in (select private.managed_unit_ids()))
  );
drop policy "applications: applicant withdraws" on public.applications;
create policy "applications: applicant edits own" on public.applications for update to authenticated
  using (submitted_by = (select auth.uid())) with check (submitted_by = (select auth.uid()));
create policy "applications: applicant discards draft" on public.applications for delete to authenticated
  using (submitted_by = (select auth.uid()) and status = 'draft');

-- Drafts nobody has touched in 90 days are removed (data minimization).
insert into private.retention_policy (name, keep) values ('application_drafts', interval '90 days')
  on conflict (name) do nothing;
create or replace function private.purge_stale_drafts()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  n integer;
begin
  delete from public.applications where status = 'draft' and updated_at < now() - private.keep('application_drafts');
  get diagnostics n = row_count;
  insert into public.audit_log (db_role, action, table_name, detail)
  values (coalesce(nullif(current_setting('role', true), 'none'), session_user), 'PURGE', 'retention:application_drafts',
          jsonb_build_object('applications', n));
  return n;
end;
$$;
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('purge-stale-application-drafts', '27 8 * * *', 'select private.purge_stale_drafts()');
  end if;
exception when others then
  raise notice 'purge-stale-application-drafts not scheduled: %', sqlerrm;
end $$;

-------------------------------------------------------------------------------
-- Supporting documents for an application. document_id points at public.documents (document-library branch);
-- the foreign key is added when both branches are merged.
-------------------------------------------------------------------------------
create table public.application_documents (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations (id) on delete cascade,
  application_id bigint not null references public.applications (id) on delete cascade,
  document_id uuid,
  kind text not null check (kind in ('pay_stub', 'offer_letter', 'bank_statement', 'tax_return', 'reference_letter',
    'pet_record', 'other')),
  file_name text not null check (char_length(file_name) between 1 and 200),
  added_by uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index application_documents_app_idx on public.application_documents (application_id);
create index application_documents_org_idx on public.application_documents (org_id);
create index application_documents_added_by_idx on public.application_documents (added_by);
create index application_documents_document_idx on public.application_documents (document_id);

create or replace function private.stamp_application_child()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and (new.org_id is distinct from old.org_id or new.application_id is distinct from old.application_id) then
    raise exception 'Supporting documents cannot move between applications' using errcode = '42501';
  end if;
  select a.org_id into new.org_id from public.applications a where a.id = new.application_id;
  if new.org_id is null then
    raise exception 'Application not found' using errcode = '42501';
  end if;
  if coalesce(current_setting('role', true), 'none') in ('authenticated', 'anon') then
    new.added_by := auth.uid();
  end if;
  return new;
end;
$$;
create trigger application_documents_00_stamp before insert or update on public.application_documents
  for each row execute function private.stamp_application_child();

-------------------------------------------------------------------------------
-- Verified bank accounts (Plaid Auth). Only display-safe fields; plaid_account_id and stripe_bank_ref are
-- server-only columns (not granted to API roles). No account or routing numbers anywhere.
-------------------------------------------------------------------------------
create table public.bank_accounts (
  id bigint generated always as identity primary key,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  application_id bigint references public.applications (id) on delete set null,
  plaid_item_ref bigint references private.plaid_items (id) on delete set null,
  plaid_account_id text check (plaid_account_id is null or char_length(plaid_account_id) <= 100),
  institution_name text check (institution_name is null or char_length(institution_name) <= 120),
  account_name text check (account_name is null or char_length(account_name) <= 120),
  account_subtype text check (account_subtype is null or char_length(account_subtype) <= 40),
  mask text check (mask is null or mask ~ '^[0-9A-Za-z]{2,4}$'),
  verification_status text not null check (verification_status in ('verified', 'pending', 'failed', 'expired')),
  verification_method text check (verification_method is null or char_length(verification_method) <= 40),
  name_match text check (name_match is null or name_match in ('match', 'partial', 'mismatch', 'unknown')),
  stripe_bank_ref text check (stripe_bank_ref is null or stripe_bank_ref ~ '^(ba|src|pm)_[A-Za-z0-9]+$'),
  verified_at timestamptz,
  removed_at timestamptz,
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index bank_accounts_profile_idx on public.bank_accounts (profile_id, created_at desc);
create index bank_accounts_application_idx on public.bank_accounts (application_id);
create index bank_accounts_item_idx on public.bank_accounts (plaid_item_ref);
create unique index bank_accounts_account_key on public.bank_accounts (plaid_account_id)
  where plaid_account_id is not null and removed_at is null;
create trigger bank_accounts_updated_at before update on public.bank_accounts
  for each row execute function private.set_updated_at();

-------------------------------------------------------------------------------
-- Renter profiles: the renter's own settings; everything else is computed by private.renter_profile().
-------------------------------------------------------------------------------
create table public.renter_profiles (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  headline text check (headline is null or char_length(headline) <= 160),
  about text check (about is null or char_length(about) <= 1000),
  -- applications: landlords I apply to (when I share it on that application) and my landlords;
  -- landlords_only: only landlords I rent or rented from.
  visibility text not null default 'applications' check (visibility in ('applications', 'landlords_only')),
  show_rental_history boolean not null default true,
  show_income_ratio boolean not null default true,
  show_references boolean not null default true,
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger renter_profiles_updated_at before update on public.renter_profiles
  for each row execute function private.set_updated_at();

-------------------------------------------------------------------------------
-- Platform moderators (review moderation queue). Written by the server only (ADMIN_EMAILS bootstrap).
-------------------------------------------------------------------------------
create table public.platform_moderators (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);

-------------------------------------------------------------------------------
-- Reviews, responses and disputes.
-------------------------------------------------------------------------------
create table public.reviews (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations (id) on delete cascade,
  lease_id bigint not null references public.leases (id) on delete cascade,
  subject_kind text not null check (subject_kind in ('tenant', 'landlord')),
  subject_id uuid not null references public.profiles (id) on delete cascade,
  reviewer_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  -- Display labels written by the database (no names or contact details of the reviewer).
  reviewer_label text,
  subject_label text,
  lease_period text,
  -- About tenants
  payment_timeliness smallint check (payment_timeliness between 1 and 5),
  property_care smallint check (property_care between 1 and 5),
  lease_compliance smallint check (lease_compliance between 1 and 5),
  -- About landlords
  responsiveness smallint check (responsiveness between 1 and 5),
  maintenance smallint check (maintenance between 1 and 5),
  fairness smallint check (fairness between 1 and 5),
  -- Both
  communication smallint not null check (communication between 1 and 5),
  body text check (body is null or char_length(body) between 1 and 2000),
  status text not null default 'pending' check (status in ('pending', 'published', 'rejected', 'removed')),
  flagged_terms text[] not null default '{}',
  moderation_note text check (moderation_note is null or char_length(moderation_note) <= 500),
  moderated_by uuid references public.profiles (id) on delete set null,
  moderated_at timestamptz,
  dispute_status text check (dispute_status is null or dispute_status in ('open', 'upheld', 'rejected')),
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (reviewer_id, lease_id, subject_kind),
  check (reviewer_id <> subject_id),
  check (
    (subject_kind = 'tenant' and payment_timeliness is not null and property_care is not null and lease_compliance is not null
      and responsiveness is null and maintenance is null and fairness is null)
    or
    (subject_kind = 'landlord' and responsiveness is not null and maintenance is not null and fairness is not null
      and payment_timeliness is null and property_care is null and lease_compliance is null)
  )
);
create index reviews_subject_idx on public.reviews (subject_id, subject_kind, status);
create index reviews_reviewer_idx on public.reviews (reviewer_id);
create index reviews_lease_idx on public.reviews (lease_id);
create index reviews_org_idx on public.reviews (org_id);
create index reviews_moderation_idx on public.reviews (status, created_at) where status = 'pending';
create index reviews_moderated_by_idx on public.reviews (moderated_by);
create trigger reviews_updated_at before update on public.reviews
  for each row execute function private.set_updated_at();

create table public.review_responses (
  id bigint generated always as identity primary key,
  review_id bigint not null unique references public.reviews (id) on delete cascade,
  author_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 1000),
  status text not null default 'pending' check (status in ('pending', 'published', 'rejected')),
  flagged_terms text[] not null default '{}',
  moderation_note text check (moderation_note is null or char_length(moderation_note) <= 500),
  moderated_by uuid references public.profiles (id) on delete set null,
  moderated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index review_responses_author_idx on public.review_responses (author_id);
create index review_responses_moderated_by_idx on public.review_responses (moderated_by);
create index review_responses_pending_idx on public.review_responses (status, created_at) where status = 'pending';
create trigger review_responses_updated_at before update on public.review_responses
  for each row execute function private.set_updated_at();

create table public.review_disputes (
  id bigint generated always as identity primary key,
  review_id bigint not null references public.reviews (id) on delete cascade,
  opened_by uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  reason text not null check (reason in ('inaccurate', 'not_my_tenancy', 'identity_mixup', 'discriminatory', 'retaliatory', 'other')),
  details text check (details is null or char_length(details) <= 2000),
  status text not null default 'open' check (status in ('open', 'upheld', 'rejected')),
  resolution_note text check (resolution_note is null or char_length(resolution_note) <= 1000),
  resolved_by uuid references public.profiles (id) on delete set null,
  resolved_at timestamptz,
  -- Reinvestigation target (FCRA gives consumer reporting agencies 30 days).
  respond_by date not null default (current_date + 30),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index review_disputes_review_idx on public.review_disputes (review_id);
create index review_disputes_opened_by_idx on public.review_disputes (opened_by);
create index review_disputes_resolved_by_idx on public.review_disputes (resolved_by);
create index review_disputes_open_idx on public.review_disputes (status, respond_by) where status = 'open';
create unique index review_disputes_one_open on public.review_disputes (review_id) where status = 'open';
create trigger review_disputes_updated_at before update on public.review_disputes
  for each row execute function private.set_updated_at();

-------------------------------------------------------------------------------
-- Text screening: profanity is refused; protected characteristics (Fair Housing Act and common state/local
-- additions) are refused; ambiguous words are flagged for the moderator. Mirrored in lib/review-screen.js
-- (keep both lists in step).
-------------------------------------------------------------------------------
create table private.review_terms (
  term text primary key check (term = lower(term) and term ~ '^[a-z0-9 ]+$'),
  kind text not null check (kind in ('profanity', 'protected', 'protected_ambiguous')),
  category text not null,
  match text not null default 'word' check (match in ('word', 'prefix'))
);
alter table private.review_terms enable row level security;
alter table private.review_terms force row level security;
insert into private.review_terms (term, kind, category, match) values
  ('fuck', 'profanity', 'profanity', 'prefix'), ('shit', 'profanity', 'profanity', 'prefix'),
  ('bitch', 'profanity', 'profanity', 'prefix'), ('bastard', 'profanity', 'profanity', 'prefix'),
  ('asshole', 'profanity', 'profanity', 'prefix'), ('cunt', 'profanity', 'profanity', 'prefix'),
  ('dick', 'profanity', 'profanity', 'word'), ('dickhead', 'profanity', 'profanity', 'word'),
  ('slut', 'profanity', 'profanity', 'prefix'), ('whore', 'profanity', 'profanity', 'prefix'),
  ('retard', 'profanity', 'slur', 'prefix'),
  ('race', 'protected', 'race or color', 'word'), ('racial', 'protected', 'race or color', 'word'),
  ('ethnicity', 'protected', 'national origin', 'word'), ('ethnic', 'protected', 'national origin', 'word'),
  ('hispanic', 'protected', 'national origin', 'word'), ('latino', 'protected', 'national origin', 'word'),
  ('latina', 'protected', 'national origin', 'word'), ('mexican', 'protected', 'national origin', 'word'),
  ('asian', 'protected', 'race or color', 'word'), ('african', 'protected', 'race or color', 'word'),
  ('immigrant', 'protected', 'national origin', 'prefix'), ('foreigner', 'protected', 'national origin', 'prefix'),
  ('national origin', 'protected', 'national origin', 'word'), ('nationality', 'protected', 'national origin', 'word'),
  ('citizenship', 'protected', 'national origin', 'word'), ('illegal alien', 'protected', 'national origin', 'word'),
  ('accent', 'protected_ambiguous', 'national origin', 'word'),
  ('black', 'protected_ambiguous', 'race or color', 'word'), ('white', 'protected_ambiguous', 'race or color', 'word'),
  ('religion', 'protected', 'religion', 'word'), ('religious', 'protected', 'religion', 'word'),
  ('christian', 'protected', 'religion', 'prefix'), ('muslim', 'protected', 'religion', 'prefix'),
  ('islam', 'protected', 'religion', 'prefix'), ('jewish', 'protected', 'religion', 'word'), ('jew', 'protected', 'religion', 'word'),
  ('hindu', 'protected', 'religion', 'prefix'), ('sikh', 'protected', 'religion', 'prefix'), ('atheist', 'protected', 'religion', 'prefix'),
  ('mosque', 'protected', 'religion', 'word'), ('synagogue', 'protected', 'religion', 'word'),
  ('church', 'protected_ambiguous', 'religion', 'word'),
  ('gay', 'protected', 'sex or sexual orientation', 'word'), ('lesbian', 'protected', 'sex or sexual orientation', 'word'),
  ('homosexual', 'protected', 'sex or sexual orientation', 'word'), ('transgender', 'protected', 'sex or gender identity', 'word'),
  ('pregnant', 'protected', 'familial status', 'word'), ('pregnancy', 'protected', 'familial status', 'word'),
  ('single mom', 'protected', 'familial status', 'word'), ('single mother', 'protected', 'familial status', 'word'),
  ('single dad', 'protected', 'familial status', 'word'), ('kids', 'protected_ambiguous', 'familial status', 'word'),
  ('children', 'protected_ambiguous', 'familial status', 'word'), ('baby', 'protected_ambiguous', 'familial status', 'word'),
  ('toddler', 'protected_ambiguous', 'familial status', 'word'),
  ('disabled', 'protected', 'disability', 'word'), ('disability', 'protected', 'disability', 'word'),
  ('handicap', 'protected', 'disability', 'prefix'), ('wheelchair', 'protected', 'disability', 'word'),
  ('mental illness', 'protected', 'disability', 'word'), ('mentally ill', 'protected', 'disability', 'word'),
  ('autistic', 'protected', 'disability', 'word'), ('service animal', 'protected', 'disability', 'word'),
  ('emotional support', 'protected', 'disability', 'word'),
  ('section 8', 'protected', 'source of income', 'word'), ('housing voucher', 'protected', 'source of income', 'word'),
  ('welfare', 'protected', 'source of income', 'word'), ('food stamps', 'protected', 'source of income', 'word'),
  ('too old', 'protected', 'age', 'word'), ('elderly', 'protected', 'age', 'word'),
  ('divorced', 'protected_ambiguous', 'marital status', 'word');

create or replace function private.screen_text(p_text text)
returns table (kind text, category text, term text)
language sql stable security definer set search_path = '' as $$
  select t.kind, t.category, t.term from private.review_terms t
  where p_text is not null
    and lower(p_text) ~ ('\m' || replace(t.term, ' ', '\s+') || case t.match when 'word' then '\M' else '' end)
$$;

-- Raises for profanity or protected characteristics; returns ambiguous terms for the moderator.
create or replace function private.check_text(p_text text, p_what text)
returns text[] language plpgsql stable security definer set search_path = '' as $$
declare
  v_profane boolean;
  v_protected text;
  v_flagged text[];
begin
  if p_text is null then return '{}'; end if;
  select bool_or(s.kind = 'profanity'), min(s.category) filter (where s.kind = 'protected'),
         coalesce(array_agg(distinct s.term) filter (where s.kind = 'protected_ambiguous'), '{}')
    into v_profane, v_protected, v_flagged
  from private.screen_text(p_text) s;
  if v_profane then
    raise exception '% cannot contain profanity or slurs', p_what using errcode = '23514';
  end if;
  if v_protected is not null then
    raise exception '% cannot mention protected characteristics (%). Fair housing law bars using them in housing decisions; describe the tenancy instead.', p_what, v_protected
      using errcode = '23514';
  end if;
  return coalesce(v_flagged, '{}');
end;
$$;

-------------------------------------------------------------------------------
-- Role and relationship helpers (security definer; read memberships/leases without recursing through RLS)
-------------------------------------------------------------------------------
create or replace function private.review_min_lease_days()
returns integer language sql immutable set search_path = '' as $$ select 60 $$;

create or replace function private.is_moderator()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.platform_moderators pm where pm.user_id = (select auth.uid()))
$$;

-- "Landlord role": admin or landlord membership in any organization on the platform.
create or replace function private.is_platform_landlord()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.memberships m where m.user_id = (select auth.uid()) and m.role in ('admin', 'landlord'))
$$;

-- "Tenant role": a tenant membership anywhere, or a submitted application (a renter shopping for a home).
create or replace function private.is_platform_renter()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.memberships m where m.user_id = (select auth.uid()) and m.role = 'tenant')
      or exists (select 1 from public.applications a where a.submitted_by = (select auth.uid()) and a.status not in ('draft', 'withdrawn'))
$$;

-- True when the caller may manage this property (admin of its org, or owner/assigned landlord), in any of the
-- caller's organizations (not only the current one).
create or replace function private.caller_manages_property(p_property uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.properties p
    join public.memberships m on m.org_id = p.org_id and m.user_id = (select auth.uid())
    where p.id = p_property
      and (m.role = 'admin' or (m.role = 'landlord' and (p.owner = m.user_id or p.id = any (m.property_ids))))
  )
$$;

-- May the caller see this renter's profile (and the reviews about them)?
create or replace function private.can_view_renter(p_renter uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_renter is not null and (
    p_renter = (select auth.uid())
    or exists (
      select 1 from public.applications a join public.units u on u.id = a.unit_id
      where a.submitted_by = p_renter and a.status in ('new', 'screening', 'approved', 'declined') and a.share_profile
        and coalesce((select rp.visibility from public.renter_profiles rp where rp.user_id = p_renter), 'applications') = 'applications'
        and private.caller_manages_property(u.property_id)
    )
    or exists (
      select 1 from public.tenants t join public.leases l on l.tenant_id = t.id join public.units u on u.id = l.unit_id
      where t.user_id = p_renter and private.caller_manages_property(u.property_id)
    )
  )
$$;

-- Leases the caller may review now: as landlord (tenant review) or as tenant (landlord review).
create or replace function private.reviewable_leases()
returns table (lease_id bigint, subject_kind text, subject_id uuid, subject_label text, property_name text,
               lease_period text, lease_status text, already_reviewed boolean)
language sql stable security definer set search_path = '' as $$
  with eligible as (
    select l.id, l.start_date, l.end_date, l.status, u.property_id, p.name as property_name, p.owner,
           t.user_id as tenant_user, t.first_name, left(t.last_name, 1) as last_initial
    from public.leases l
    join public.units u on u.id = l.unit_id
    join public.properties p on p.id = u.property_id
    join public.tenants t on t.id = l.tenant_id
    where t.user_id is not null
      and (l.status = 'ended' or (l.status = 'active' and l.start_date <= current_date - private.review_min_lease_days()))
  )
  select e.id, 'tenant'::text, e.tenant_user, e.first_name || ' ' || e.last_initial || '.', e.property_name,
         to_char(e.start_date, 'Mon YYYY') || ' – ' || case when e.status = 'ended' then to_char(e.end_date, 'Mon YYYY') else 'present' end,
         e.status,
         exists (select 1 from public.reviews r where r.reviewer_id = (select auth.uid()) and r.lease_id = e.id and r.subject_kind = 'tenant')
  from eligible e
  where e.tenant_user <> (select auth.uid()) and private.caller_manages_property(e.property_id)
  union all
  select e.id, 'landlord'::text, e.owner, e.property_name, e.property_name,
         to_char(e.start_date, 'Mon YYYY') || ' – ' || case when e.status = 'ended' then to_char(e.end_date, 'Mon YYYY') else 'present' end,
         e.status,
         exists (select 1 from public.reviews r where r.reviewer_id = (select auth.uid()) and r.lease_id = e.id and r.subject_kind = 'landlord')
  from eligible e
  where e.tenant_user = (select auth.uid()) and e.owner <> (select auth.uid())
$$;

create or replace function private.can_review(p_lease bigint, p_kind text, p_subject uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from private.reviewable_leases() r
    where r.lease_id = p_lease and r.subject_kind = p_kind and r.subject_id = p_subject
  )
$$;

-------------------------------------------------------------------------------
-- Review triggers: who may write what, labels, screening, moderation, disputes.
-------------------------------------------------------------------------------
create or replace function private.prepare_review()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_api boolean := coalesce(current_setting('role', true), 'none') in ('authenticated', 'anon');
  v_lease record;
  v_content_changed boolean;
begin
  -- API users cannot write is_sample (column grants), so a sample row comes from a privileged seed function
  -- (e.g. the demo-mode seeder, SECURITY DEFINER, which still runs with role = authenticated).
  if tg_op = 'INSERT' and new.is_sample then
    v_api := false;
  end if;
  if tg_op = 'INSERT' then
    select l.org_id, l.start_date, l.end_date, l.status, p.city, p.state, p.name
      into v_lease
    from public.leases l join public.units u on u.id = l.unit_id join public.properties p on p.id = u.property_id
    where l.id = new.lease_id;
    if not found then raise exception 'Lease not found' using errcode = '42501'; end if;
    if v_api then
      new.reviewer_id := auth.uid();
      if not private.can_review(new.lease_id, new.subject_kind, new.subject_id) then
        raise exception 'You can only review someone you had a lease with (ended, or active for at least % days)',
          private.review_min_lease_days() using errcode = '42501';
      end if;
      new.status := 'pending';
      new.moderated_by := null; new.moderated_at := null; new.moderation_note := null;
      new.dispute_status := null; new.is_sample := false;
    end if;
    new.org_id := v_lease.org_id;
    new.lease_period := to_char(v_lease.start_date, 'Mon YYYY') || ' – '
      || case when v_lease.status = 'ended' then to_char(v_lease.end_date, 'Mon YYYY') else 'present' end;
    new.reviewer_label := case new.subject_kind when 'tenant' then 'Verified landlord' else 'Verified tenant' end
      || coalesce(' · ' || nullif(concat_ws(', ', v_lease.city, v_lease.state), ''), '');
    new.subject_label := case new.subject_kind
      when 'tenant' then (select t.first_name || ' ' || left(t.last_name, 1) || '.' from public.leases l
                          join public.tenants t on t.id = l.tenant_id where l.id = new.lease_id)
      else v_lease.name end;
    new.flagged_terms := private.check_text(new.body, 'Reviews');
    return new;
  end if;

  -- UPDATE
  if pg_trigger_depth() > 1 and current_setting('app.dispute_sync', true) = 'on' then
    -- private.apply_dispute_to_review(): only the dispute outcome changes.
    if (to_jsonb(new) - 'dispute_status' - 'status' - 'moderation_note' - 'updated_at')
       is distinct from (to_jsonb(old) - 'dispute_status' - 'status' - 'moderation_note' - 'updated_at') then
      raise exception 'Dispute sync may only change the dispute outcome' using errcode = '42501';
    end if;
    return new;
  end if;
  if new.lease_id is distinct from old.lease_id or new.subject_id is distinct from old.subject_id
     or new.subject_kind is distinct from old.subject_kind or new.reviewer_id is distinct from old.reviewer_id
     or new.org_id is distinct from old.org_id or new.reviewer_label is distinct from old.reviewer_label
     or new.subject_label is distinct from old.subject_label or new.lease_period is distinct from old.lease_period
     or (v_api and new.is_sample is distinct from old.is_sample) then
    raise exception 'Who and what a review is about cannot change' using errcode = '42501';
  end if;
  if v_api and new.dispute_status is distinct from old.dispute_status then
    raise exception 'Dispute status follows the dispute' using errcode = '42501';
  end if;
  v_content_changed := (to_jsonb(new) - 'status' - 'moderation_note' - 'moderated_by' - 'moderated_at' - 'updated_at'
    - 'flagged_terms' - 'dispute_status') is distinct from (to_jsonb(old) - 'status' - 'moderation_note' - 'moderated_by'
    - 'moderated_at' - 'updated_at' - 'flagged_terms' - 'dispute_status');
  if not v_api then
    if v_content_changed then new.flagged_terms := private.check_text(new.body, 'Reviews'); end if;
    return new;
  end if;
  if old.reviewer_id = auth.uid() then
    if not v_content_changed then
      raise exception 'Only a moderator can publish a review' using errcode = '42501';
    end if;
    -- The author edits: back to the moderation queue.
    new.flagged_terms := private.check_text(new.body, 'Reviews');
    new.status := 'pending';
    new.moderation_note := null; new.moderated_by := null; new.moderated_at := null;
    return new;
  end if;
  if private.is_moderator() and not v_content_changed then
    if new.status = 'pending' and old.status <> 'pending' then
      raise exception 'Use publish, reject or remove' using errcode = '42501';
    end if;
    new.flagged_terms := old.flagged_terms;
    new.moderated_by := auth.uid();
    new.moderated_at := now();
    return new;
  end if;
  raise exception 'Only the author can edit this review and only a moderator can publish it' using errcode = '42501';
end;
$$;
create trigger reviews_00_prepare before insert or update on public.reviews
  for each row execute function private.prepare_review();

create or replace function private.prepare_review_response()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_api boolean := coalesce(current_setting('role', true), 'none') in ('authenticated', 'anon');
begin
  if tg_op = 'UPDATE' and (new.review_id is distinct from old.review_id or new.author_id is distinct from old.author_id) then
    raise exception 'A response cannot move' using errcode = '42501';
  end if;
  if not v_api then
    new.flagged_terms := private.check_text(new.body, 'Responses');
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.author_id := auth.uid();
    if not exists (select 1 from public.reviews r where r.id = new.review_id and r.subject_id = auth.uid() and r.status = 'published') then
      raise exception 'Only the person reviewed can respond, once the review is published' using errcode = '42501';
    end if;
  end if;
  if tg_op = 'INSERT' or (old.author_id = auth.uid() and new.body is distinct from old.body) then
    new.flagged_terms := private.check_text(new.body, 'Responses');
    new.status := 'pending';
    new.moderation_note := null; new.moderated_by := null; new.moderated_at := null;
    return new;
  end if;
  if private.is_moderator() and old.author_id <> auth.uid() and new.body is not distinct from old.body then
    new.moderated_by := auth.uid();
    new.moderated_at := now();
    return new;
  end if;
  raise exception 'Only the author can edit a response and only a moderator can publish it' using errcode = '42501';
end;
$$;
create trigger review_responses_00_prepare before insert or update on public.review_responses
  for each row execute function private.prepare_review_response();

create or replace function private.prepare_review_dispute()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_api boolean := coalesce(current_setting('role', true), 'none') in ('authenticated', 'anon');
begin
  if tg_op = 'INSERT' then
    if v_api then
      new.opened_by := auth.uid();
      new.status := 'open';
      new.resolution_note := null; new.resolved_by := null; new.resolved_at := null;
      new.respond_by := current_date + 30;
      if not exists (select 1 from public.reviews r where r.id = new.review_id and r.subject_id = auth.uid()
                     and r.status = 'published') then
        raise exception 'Only the person reviewed can dispute a published review' using errcode = '42501';
      end if;
    end if;
    perform private.check_text(new.details, 'Dispute details');
    return new;
  end if;
  if new.review_id is distinct from old.review_id or new.opened_by is distinct from old.opened_by
     or new.reason is distinct from old.reason or new.details is distinct from old.details or new.respond_by is distinct from old.respond_by then
    raise exception 'A dispute cannot be rewritten; open a new one' using errcode = '42501';
  end if;
  if v_api and (not private.is_moderator() or old.opened_by = auth.uid()
                or exists (select 1 from public.reviews r where r.id = old.review_id and r.reviewer_id = auth.uid())) then
    raise exception 'Only an uninvolved moderator can resolve a dispute' using errcode = '42501';
  end if;
  if old.status <> 'open' then
    raise exception 'This dispute is already resolved' using errcode = '42501';
  end if;
  if new.status <> 'open' then
    new.resolved_by := auth.uid();
    new.resolved_at := now();
  end if;
  return new;
end;
$$;
create trigger review_disputes_00_prepare before insert or update on public.review_disputes
  for each row execute function private.prepare_review_dispute();

-- The review shows whether it is disputed; an upheld dispute removes it.
create or replace function private.apply_dispute_to_review()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform set_config('app.dispute_sync', 'on', true);
  update public.reviews r set
    dispute_status = new.status,
    status = case when new.status = 'upheld' then 'removed' else r.status end,
    moderation_note = case when new.status = 'upheld'
      then left('Removed after dispute: ' || coalesce(new.resolution_note, new.reason), 500) else r.moderation_note end
  where r.id = new.review_id;
  perform set_config('app.dispute_sync', '', true);
  return null;
end;
$$;
create trigger review_disputes_sync after insert or update of status on public.review_disputes
  for each row execute function private.apply_dispute_to_review();

-- Renter profile free text gets the same screening.
create or replace function private.screen_renter_profile()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(current_setting('role', true), 'none') in ('authenticated', 'anon') then
    new.is_sample := coalesce(case when tg_op = 'UPDATE' then old.is_sample end, false);
  end if;
  perform private.check_text(new.headline, 'Your headline');
  perform private.check_text(new.about, 'Your profile');
  return new;
end;
$$;
create trigger renter_profiles_00_screen before insert or update on public.renter_profiles
  for each row execute function private.screen_renter_profile();

-------------------------------------------------------------------------------
-- The renter profile landlords see (and the renter previews). Built only from the renter's own submitted
-- application to the viewing landlord's property (self: the given or latest application), platform leases and
-- payments, and published reviews. Never includes date of birth, SSN, ID images, bank or routing numbers,
-- contact details, occupants, pets/assistance animals or any protected-class information.
-------------------------------------------------------------------------------
create or replace function private.renter_profile(p_renter uuid, p_application bigint default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_self boolean := p_renter = (select auth.uid());
  v_settings public.renter_profiles;
  v_app record;
  v_details jsonb;
  v_result jsonb;
  v_rent integer;
  v_income integer;
  v_history boolean;
  v_ratio boolean;
  v_refs boolean;
begin
  if not private.can_view_renter(p_renter) then
    raise exception 'You can only view profiles of your applicants and tenants' using errcode = '42501';
  end if;
  select * into v_settings from public.renter_profiles where user_id = p_renter;
  v_history := coalesce(v_settings.show_rental_history, true);
  v_ratio := coalesce(v_settings.show_income_ratio, true);
  v_refs := coalesce(v_settings.show_references, true);

  select a.id, a.first_name, a.last_name, a.monthly_income_cents, a.income_verified_cents, a.income_status, a.details,
         un.market_rent_cents
    into v_app
  from public.applications a left join public.units un on un.id = a.unit_id
  where a.submitted_by = p_renter and a.status not in ('draft', 'withdrawn')
    and (p_application is null or a.id = p_application)
    and (v_self or (a.share_profile and private.caller_manages_property(un.property_id)))
  order by a.submitted_at desc nulls last, a.created_at desc
  limit 1;
  v_details := coalesce(private.decrypt_json(v_app.details), '{}'::jsonb);
  v_rent := v_app.market_rent_cents;
  v_income := coalesce(case when v_app.income_status = 'verified' then v_app.income_verified_cents end, v_app.monthly_income_cents);

  v_result := jsonb_build_object(
    'renter_id', p_renter,
    'application_id', v_app.id,
    'viewer_is_self', v_self,
    'display_name', coalesce(
      v_app.first_name || ' ' || left(v_app.last_name, 1) || '.',
      (select t.first_name || ' ' || left(t.last_name, 1) || '.' from public.tenants t where t.user_id = p_renter
       order by t.created_at desc limit 1),
      (select split_part(pr.username, ' ', 1) from public.profiles pr where pr.id = p_renter)),
    'headline', v_settings.headline,
    'about', v_settings.about,
    'member_since', (select pr.created_at from public.profiles pr where pr.id = p_renter),
    'identity_verified', exists (select 1 from public.applications a where a.submitted_by = p_renter
                                 and a.idv_status = 'verified' and a.idv_checked_at > now() - interval '1 year'),
    'identity_in_review', exists (select 1 from public.applications a where a.submitted_by = p_renter
                                  and a.idv_status = 'review' and a.idv_checked_at > now() - interval '1 year'),
    'bank_verified', exists (select 1 from public.bank_accounts b where b.profile_id = p_renter
                             and b.verification_status = 'verified' and b.removed_at is null),
    'income_to_rent', case when v_ratio and v_rent > 0 and v_income > 0 then round(v_income::numeric / v_rent, 1) end,
    'income_verified', v_ratio and coalesce(v_app.income_status = 'verified', false),
    'rental_history', case when v_history then coalesce((
        select jsonb_agg(jsonb_build_object(
          'city', left(h ->> 'city', 80), 'state', left(h ->> 'state', 40),
          'from', left(h ->> 'from', 7), 'to', coalesce(left(nullif(h ->> 'to', ''), 7), 'present')))
        from jsonb_array_elements(case when jsonb_typeof(v_details -> 'rentalHistory') = 'array'
                                       then v_details -> 'rentalHistory' else '[]'::jsonb end) h
      ), '[]'::jsonb) end,
    'platform_tenancy', (
      select jsonb_build_object(
        'leases', count(*),
        'months', coalesce(sum(greatest(0,
          (extract(year from age(least(l.end_date, current_date), l.start_date)) * 12
           + extract(month from age(least(l.end_date, current_date), l.start_date)))::int)), 0))
      from public.leases l join public.tenants t on t.id = l.tenant_id
      where t.user_id = p_renter and l.status in ('active', 'ended')),
    'payments', (
      select jsonb_build_object(
        'charges', count(*),
        'on_time', count(*) filter (where (select coalesce(sum(pm.amount_cents), 0) from public.payments pm
                                            where pm.charge_id = c.id and pm.paid_on <= c.due_date + 5) >= c.amount_cents))
      from public.rent_charges c join public.leases l on l.id = c.lease_id join public.tenants t on t.id = l.tenant_id
      where t.user_id = p_renter and not c.waived and c.due_date <= current_date),
    'references', case when v_refs then coalesce((
        select jsonb_agg(jsonb_build_object('relationship', left(r ->> 'relationship', 40)))
        from jsonb_array_elements(case when jsonb_typeof(v_details -> 'references') = 'array'
                                       then v_details -> 'references' else '[]'::jsonb end) r
      ), '[]'::jsonb) end,
    'reviews', (
      select jsonb_build_object(
        'count', count(*),
        'disputed', count(*) filter (where rv.dispute_status = 'open'),
        'payment_timeliness', round(avg(rv.payment_timeliness), 1),
        'property_care', round(avg(rv.property_care), 1),
        'communication', round(avg(rv.communication), 1),
        'lease_compliance', round(avg(rv.lease_compliance), 1))
      from public.reviews rv where rv.subject_id = p_renter and rv.subject_kind = 'tenant' and rv.status = 'published')
  );
  if not v_self then
    insert into public.audit_log (org_id, actor, db_role, action, table_name, row_id, detail)
    values (private.current_org_id(), auth.uid(), coalesce(nullif(current_setting('role', true), 'none'), session_user),
            'ACCESS', 'renter_profile', p_renter::text, jsonb_build_object('application', p_application));
  end if;
  return v_result;
end;
$$;

-------------------------------------------------------------------------------
-- Row Level Security (default deny, forced)
-------------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['application_documents', 'bank_accounts', 'renter_profiles', 'platform_moderators', 'reviews',
    'review_responses', 'review_disputes']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
  end loop;
end $$;

create policy "application_documents: applicant" on public.application_documents for select to authenticated
  using (application_id in (select private.my_application_ids()));
create policy "application_documents: managed" on public.application_documents for select to authenticated
  using (application_id in (select private.managed_application_ids()));
create policy "application_documents: applicant adds" on public.application_documents for insert to authenticated
  with check (added_by = (select auth.uid()) and application_id in (
    select a.id from public.applications a where a.submitted_by = (select auth.uid()) and a.status in ('draft', 'new', 'screening')));
create policy "application_documents: applicant removes" on public.application_documents for delete to authenticated
  using (added_by = (select auth.uid()) and application_id in (
    select a.id from public.applications a where a.submitted_by = (select auth.uid()) and a.status = 'draft'));

create policy "bank_accounts: own" on public.bank_accounts for select to authenticated
  using (profile_id = (select auth.uid()));

create policy "renter_profiles: own" on public.renter_profiles for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "renter_profiles: landlords of applicants and tenants" on public.renter_profiles for select to authenticated
  using ((select private.is_platform_landlord()) and private.can_view_renter(user_id));

create policy "platform_moderators: self" on public.platform_moderators for select to authenticated
  using (user_id = (select auth.uid()));

create policy "reviews: own" on public.reviews for select to authenticated
  using (reviewer_id = (select auth.uid()));
create policy "reviews: about me" on public.reviews for select to authenticated
  using (subject_id = (select auth.uid()) and status = 'published');
create policy "reviews: landlords read tenant reviews" on public.reviews for select to authenticated
  using (subject_kind = 'tenant' and status = 'published' and (select private.is_platform_landlord())
         and private.can_view_renter(subject_id));
create policy "reviews: renters read landlord reviews" on public.reviews for select to authenticated
  using (subject_kind = 'landlord' and status = 'published' and (select private.is_platform_renter()));
create policy "reviews: moderators" on public.reviews for select to authenticated
  using ((select private.is_moderator()));
create policy "reviews: write after a lease" on public.reviews for insert to authenticated
  with check (reviewer_id = (select auth.uid()) and private.can_review(lease_id, subject_kind, subject_id));
create policy "reviews: author edits" on public.reviews for update to authenticated
  using (reviewer_id = (select auth.uid()) and status in ('pending', 'published', 'rejected'))
  with check (reviewer_id = (select auth.uid()));
create policy "reviews: moderators moderate" on public.reviews for update to authenticated
  using ((select private.is_moderator())) with check ((select private.is_moderator()));
create policy "reviews: author retracts" on public.reviews for delete to authenticated
  using (reviewer_id = (select auth.uid()));

create policy "review_responses: author" on public.review_responses for select to authenticated
  using (author_id = (select auth.uid()));
create policy "review_responses: published with the review" on public.review_responses for select to authenticated
  using (status = 'published' and review_id in (select r.id from public.reviews r));
create policy "review_responses: moderators" on public.review_responses for select to authenticated
  using ((select private.is_moderator()));
create policy "review_responses: subject responds" on public.review_responses for insert to authenticated
  with check (author_id = (select auth.uid()));
create policy "review_responses: author edits" on public.review_responses for update to authenticated
  using (author_id = (select auth.uid())) with check (author_id = (select auth.uid()));
create policy "review_responses: moderators moderate" on public.review_responses for update to authenticated
  using ((select private.is_moderator())) with check ((select private.is_moderator()));
create policy "review_responses: author deletes" on public.review_responses for delete to authenticated
  using (author_id = (select auth.uid()));

create policy "review_disputes: opener" on public.review_disputes for select to authenticated
  using (opened_by = (select auth.uid()));
create policy "review_disputes: reviewer" on public.review_disputes for select to authenticated
  using (review_id in (select r.id from public.reviews r where r.reviewer_id = (select auth.uid())));
create policy "review_disputes: moderators" on public.review_disputes for select to authenticated
  using ((select private.is_moderator()));
create policy "review_disputes: subject opens" on public.review_disputes for insert to authenticated
  with check (opened_by = (select auth.uid()));
create policy "review_disputes: moderators resolve" on public.review_disputes for update to authenticated
  using ((select private.is_moderator())) with check ((select private.is_moderator()));

-------------------------------------------------------------------------------
-- Audit and webhooks
-------------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['application_documents', 'bank_accounts', 'renter_profiles', 'platform_moderators', 'reviews',
    'review_responses', 'review_disputes']
  loop
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function private.audit_row()',
      t || '_zz_audit', t);
  end loop;
end $$;

create trigger reviews_webhook_insert after insert on public.reviews
  for each row execute function private.notify_app();
create trigger review_disputes_webhook_insert after insert on public.review_disputes
  for each row execute function private.notify_app();

-------------------------------------------------------------------------------
-- Grants (RLS decides rows; these decide which statements and columns exist at all)
-------------------------------------------------------------------------------
grant select, insert, delete on public.application_documents to authenticated;
grant select (id, profile_id, application_id, institution_name, account_name, account_subtype, mask, verification_status,
  verification_method, name_match, verified_at, removed_at, is_sample, created_at, updated_at) on public.bank_accounts to authenticated;
grant select, insert, update (headline, about, visibility, show_rental_history, show_income_ratio, show_references, updated_at)
  on public.renter_profiles to authenticated;
grant select on public.platform_moderators to authenticated;
grant select, delete on public.reviews to authenticated;
grant insert (lease_id, subject_kind, subject_id, payment_timeliness, property_care, lease_compliance, responsiveness,
  maintenance, fairness, communication, body) on public.reviews to authenticated;
grant update (payment_timeliness, property_care, lease_compliance, responsiveness, maintenance, fairness, communication, body,
  status, moderation_note) on public.reviews to authenticated;
grant select, delete on public.review_responses to authenticated;
grant insert (review_id, body) on public.review_responses to authenticated;
grant update (body, status, moderation_note) on public.review_responses to authenticated;
grant select on public.review_disputes to authenticated;
grant insert (review_id, reason, details) on public.review_disputes to authenticated;
grant update (status, resolution_note) on public.review_disputes to authenticated;

grant all on public.application_documents, public.bank_accounts, public.renter_profiles, public.platform_moderators,
  public.reviews, public.review_responses, public.review_disputes to service_role;
grant all on private.review_terms to service_role;
revoke all on private.review_terms from anon, authenticated;

-- Only this migration's functions (a blanket revoke would also strip grants other migrations rely on).
revoke all on function private.decrypt_json(jsonb), private.unit_open_for_application(bigint),
  private.protect_application_fields(), private.link_application_to_lead(), private.my_application_ids(),
  private.managed_application_ids(), private.purge_stale_drafts(), private.stamp_application_child(),
  private.screen_text(text), private.check_text(text, text), private.review_min_lease_days(), private.is_moderator(),
  private.is_platform_landlord(), private.is_platform_renter(), private.caller_manages_property(uuid),
  private.can_view_renter(uuid), private.reviewable_leases(), private.can_review(bigint, text, uuid),
  private.prepare_review(), private.prepare_review_response(), private.prepare_review_dispute(),
  private.apply_dispute_to_review(), private.screen_renter_profile(), private.renter_profile(uuid, bigint),
  private.encrypt_pii_fields()
  from public, anon, authenticated;
grant execute on function private.my_application_ids(), private.managed_application_ids(), private.is_moderator(),
  private.is_platform_landlord(), private.is_platform_renter(), private.can_view_renter(uuid), private.reviewable_leases(),
  private.can_review(bigint, text, uuid), private.renter_profile(uuid, bigint), private.review_min_lease_days(),
  private.unit_open_for_application(bigint), private.caller_manages_property(uuid)
  to authenticated;
grant execute on all functions in schema private to service_role;

-- ---------------------------------------------------------------------------------------------
-- org_id on child tables: lets org-scoped cleanup (e.g. the demo-mode reset, which deletes
-- "where org_id = $1" from each table) and audits find these rows. Always derived, never user-set.
-- ---------------------------------------------------------------------------------------------
alter table public.review_responses add column org_id uuid references public.organizations (id) on delete cascade;
alter table public.review_disputes add column org_id uuid references public.organizations (id) on delete cascade;
alter table public.bank_accounts add column org_id uuid references public.organizations (id) on delete cascade;
create index review_responses_org_idx on public.review_responses (org_id);
create index review_disputes_org_idx on public.review_disputes (org_id);
create index bank_accounts_org_idx on public.bank_accounts (org_id);

create or replace function private.stamp_derived_org()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'bank_accounts' then
    new.org_id := (select a.org_id from public.applications a where a.id = new.application_id);
  else
    new.org_id := (select r.org_id from public.reviews r where r.id = new.review_id);
  end if;
  return new;
end;
$$;
create trigger review_responses_zz_org before insert or update on public.review_responses
  for each row execute function private.stamp_derived_org();
create trigger review_disputes_zz_org before insert or update on public.review_disputes
  for each row execute function private.stamp_derived_org();
create trigger bank_accounts_zz_org before insert or update on public.bank_accounts
  for each row execute function private.stamp_derived_org();
revoke all on function private.stamp_derived_org() from public, anon, authenticated;
