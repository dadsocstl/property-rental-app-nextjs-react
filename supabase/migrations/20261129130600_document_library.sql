-- Document library for tenants, landlords and contractors (PDFs, DOCX, receipts).
-- ABAC + SRG patterns match the earlier migrations: forced RLS, audit triggers, pinned search_path,
-- no PUBLIC execute, org stamping, indexes on FKs and policy columns.
--
-- Escrow merger notes:
--   * documents.project_id and documents.milestone_id are nullable UUIDs with no foreign keys, because
--     those tables are added on the escrow branch. After both land, add:
--       alter table public.documents
--         add constraint documents_project_fk foreign key (project_id) references public.<projects>(id) on delete set null,
--         add constraint documents_milestone_fk foreign key (milestone_id) references public.<milestones>(id) on delete set null;
--   * Replace the body of private.my_project_ids() to read the final membership table. Expected columns
--     if you keep the name public.project_members: project_id uuid, user_id uuid, org_id uuid.
--   * Milestone evidence and lien waivers should insert rows in public.documents (category
--     'lien_waiver' / 'inspection' / 'other') rather than storing files on the escrow tables.

-------------------------------------------------------------------------------
-- Membership roles used by contractors (additive; escrow may also grant these)
-------------------------------------------------------------------------------
do $$
declare
  c text;
begin
  select con.conname into c
  from pg_constraint con
  where con.conrelid = 'public.memberships'::regclass
    and con.contype = 'c'
    and pg_get_constraintdef(con.oid) ilike '%landlord%tenant%auditor%';
  if c is not null then
    execute format('alter table public.memberships drop constraint %I', c);
  end if;
end $$;
alter table public.memberships
  add constraint memberships_role_check
  check (role in ('admin', 'landlord', 'tenant', 'auditor', 'contractor', 'subcontractor', 'inspector'));

-------------------------------------------------------------------------------
-- Tables
-------------------------------------------------------------------------------
create table public.documents (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  owner_user_id uuid not null references public.profiles (id) on delete restrict,
  category text not null check (category in (
    'lease', 'application', 'id_verification', 'receipt', 'invoice',
    'lien_waiver', 'insurance_coi', 'w9', 'permit', 'inspection',
    'contract', 'change_order', 'notice', 'other'
  )),
  title text not null,
  tags text not null default '[]',
  property_id uuid references public.properties (id) on delete set null,
  unit_id bigint references public.units (id) on delete set null,
  lease_id bigint references public.leases (id) on delete set null,
  work_order_id bigint references public.work_orders (id) on delete set null,
  payment_id bigint references public.payments (id) on delete set null,
  -- Escrow hooks (no FK yet; see header).
  project_id uuid,
  milestone_id uuid,
  storage_path text,
  mime_type text,
  size_bytes bigint check (size_bytes is null or (size_bytes >= 0 and size_bytes <= 26214400)),
  sha256 text,
  current_version integer not null default 0 check (current_version >= 0),
  vendor_name text,
  amount_cents integer check (amount_cents is null or amount_cents >= 0),
  receipt_date date,
  tax_category text,
  payment_method text,
  expires_on date,
  deleted_at timestamptz,
  deleted_by uuid references public.profiles (id) on delete set null,
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint documents_title_len check (char_length(trim(title)) between 1 and 200),
  constraint documents_tags_len check (char_length(tags) <= 2000),
  constraint documents_vendor_len check (vendor_name is null or char_length(vendor_name) <= 200),
  constraint documents_tax_len check (tax_category is null or char_length(tax_category) <= 80),
  constraint documents_method_len check (payment_method is null or char_length(payment_method) <= 40),
  constraint documents_path_len check (storage_path is null or char_length(storage_path) <= 1024),
  constraint documents_mime_len check (mime_type is null or char_length(mime_type) <= 200),
  constraint documents_sha256_fmt check (sha256 is null or sha256 ~ '^[a-f0-9]{64}$'),
  constraint documents_mime_allowed check (
    mime_type is null or mime_type in (
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'image/jpeg', 'image/png', 'image/heic', 'image/heif'
    )
  )
);

create index documents_org_cat_idx on public.documents (org_id, category, created_at desc);
create index documents_org_deleted_idx on public.documents (org_id, deleted_at, created_at desc);
create index documents_owner_idx on public.documents (owner_user_id, created_at desc);
create index documents_property_idx on public.documents (property_id);
create index documents_unit_idx on public.documents (unit_id);
create index documents_lease_idx on public.documents (lease_id);
create index documents_work_order_idx on public.documents (work_order_id);
create index documents_payment_idx on public.documents (payment_id);
create index documents_project_idx on public.documents (project_id);
create index documents_milestone_idx on public.documents (milestone_id);
create index documents_expires_idx on public.documents (org_id, expires_on) where expires_on is not null and deleted_at is null;
create index documents_receipt_idx on public.documents (org_id, receipt_date) where category = 'receipt' and deleted_at is null;

create table public.document_versions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  document_id uuid not null references public.documents (id) on delete cascade,
  version integer not null check (version >= 1),
  storage_path text not null,
  mime_type text not null,
  size_bytes bigint not null check (size_bytes >= 0 and size_bytes <= 26214400),
  sha256 text not null,
  original_filename text,
  uploaded_by uuid not null references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (document_id, version),
  constraint document_versions_path_len check (char_length(storage_path) between 1 and 1024),
  constraint document_versions_filename_len check (original_filename is null or char_length(original_filename) <= 255),
  constraint document_versions_sha256_fmt check (sha256 ~ '^[a-f0-9]{64}$'),
  constraint document_versions_mime_allowed check (
    mime_type in (
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'image/jpeg', 'image/png', 'image/heic', 'image/heif'
    )
  )
);

create index document_versions_document_idx on public.document_versions (document_id, version desc);
create index document_versions_org_idx on public.document_versions (org_id, created_at desc);
create index document_versions_uploaded_idx on public.document_versions (uploaded_by);

create table public.document_shares (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  document_id uuid not null references public.documents (id) on delete cascade,
  grantee_user_id uuid references public.profiles (id) on delete cascade,
  grantee_role text check (grantee_role in ('admin', 'landlord', 'tenant', 'auditor', 'contractor', 'subcontractor')),
  can_write boolean not null default false,
  created_by uuid not null references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint document_shares_target check (
    (grantee_user_id is not null and grantee_role is null)
    or (grantee_user_id is null and grantee_role is not null)
  )
);
create unique index document_shares_user_idx on public.document_shares (document_id, grantee_user_id) where grantee_user_id is not null;
create unique index document_shares_role_idx on public.document_shares (document_id, grantee_role) where grantee_role is not null;
create index document_shares_org_idx on public.document_shares (org_id);
create index document_shares_grantee_idx on public.document_shares (grantee_user_id);

-------------------------------------------------------------------------------
-- Helpers
-------------------------------------------------------------------------------
-- Escrow merger: if the escrow migration already defined my_project_ids() (setof bigint,
-- keyed by contractor_id), leave that definition in place. Otherwise install a uuid stub
-- that no-ops until project_members exists.
do $install$
begin
  if exists (
    select 1
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'private' and p.proname = 'my_project_ids'
  ) then
    return;
  end if;
  execute $fn$
    create function private.my_project_ids()
    returns setof uuid
    language plpgsql
    stable
    security definer
    set search_path = ''
    as $$
    begin
      if to_regclass('public.project_members') is not null then
        return query execute $q$
          select pm.project_id
          from public.project_members pm
          where pm.user_id = (select auth.uid())
            and pm.org_id = nullif(current_setting('app.org_id', true), '')::uuid
        $q$;
      end if;
      return;
    end;
    $$
  $fn$;
end;
$install$;

create or replace function private.is_contractor()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select private.org_role()) in ('contractor', 'subcontractor'), false)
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
          or p_doc.project_id::text in (select x::text from private.my_project_ids() x)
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
          or p_doc.project_id::text in (select x::text from private.my_project_ids() x)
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

create or replace function private.document_can_write(p_doc public.documents)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.document_is_visible(p_doc)
    and (
      (select private.is_org_manager())
      or p_doc.owner_user_id = (select auth.uid())
      or exists (
        select 1 from public.document_shares s
        where s.document_id = p_doc.id
          and s.can_write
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
        and (p_doc.project_id is null or p_doc.project_id::text in (select x::text from private.my_project_ids() x))
      )
    )
$$;

create or replace function private.document_from_path(p_name text)
returns public.documents
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_parts text[] := storage.foldername(p_name);
  v_doc public.documents;
begin
  if v_parts is null or array_length(v_parts, 1) < 2 then
    return null;
  end if;
  begin
    select d.* into v_doc
    from public.documents d
    where d.id = v_parts[2]::uuid and d.org_id::text = v_parts[1];
  exception when invalid_text_representation then
    return null;
  end;
  return v_doc;
end;
$$;

create or replace function private.can_read_document_path(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.document_is_visible(private.document_from_path(p_name)), false)
$$;

create or replace function private.can_write_document_path(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.document_can_write(private.document_from_path(p_name)), false)
$$;

-------------------------------------------------------------------------------
-- Triggers: org stamp, same-org links, current version, field guards, audit
-------------------------------------------------------------------------------
create or replace function private.stamp_document_org_id()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v jsonb := to_jsonb(new);
  v_org uuid;
  v_found uuid;
begin
  if tg_op = 'UPDATE' then
    if new.org_id is distinct from old.org_id then
      raise exception 'org_id cannot change' using errcode = '42501';
    end if;
    return new;
  end if;

  if tg_table_name in ('document_versions', 'document_shares') then
    select d.org_id into v_org from public.documents d where d.id = (v ->> 'document_id')::uuid;
  else
    if (v ->> 'property_id') is not null then
      select p.org_id into v_found from public.properties p where p.id = (v ->> 'property_id')::uuid;
      v_org := coalesce(v_org, v_found);
      if v_found is distinct from v_org then
        raise exception 'Linked records belong to different organizations' using errcode = '42501';
      end if;
    end if;
    if (v ->> 'unit_id') is not null then
      select u.org_id into v_found from public.units u where u.id = (v ->> 'unit_id')::bigint;
      v_org := coalesce(v_org, v_found);
      if v_found is distinct from v_org then
        raise exception 'Linked records belong to different organizations' using errcode = '42501';
      end if;
    end if;
    if (v ->> 'lease_id') is not null then
      select l.org_id into v_found from public.leases l where l.id = (v ->> 'lease_id')::bigint;
      v_org := coalesce(v_org, v_found);
      if v_found is distinct from v_org then
        raise exception 'Linked records belong to different organizations' using errcode = '42501';
      end if;
    end if;
    if (v ->> 'work_order_id') is not null then
      select w.org_id into v_found from public.work_orders w where w.id = (v ->> 'work_order_id')::bigint;
      v_org := coalesce(v_org, v_found);
      if v_found is distinct from v_org then
        raise exception 'Linked records belong to different organizations' using errcode = '42501';
      end if;
    end if;
    if (v ->> 'payment_id') is not null then
      select p.org_id into v_found from public.payments p where p.id = (v ->> 'payment_id')::bigint;
      v_org := coalesce(v_org, v_found);
      if v_found is distinct from v_org then
        raise exception 'Linked records belong to different organizations' using errcode = '42501';
      end if;
    end if;
    v_org := coalesce(v_org, private.current_org_id(),
      case when coalesce(current_setting('role', true), 'none') in ('service_role', 'none') then new.org_id end);
  end if;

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

create trigger documents_00_stamp_org before insert or update of org_id on public.documents
  for each row execute function private.stamp_document_org_id();
create trigger document_versions_00_stamp_org before insert or update of org_id on public.document_versions
  for each row execute function private.stamp_document_org_id();
create trigger document_shares_00_stamp_org before insert or update of org_id on public.document_shares
  for each row execute function private.stamp_document_org_id();

create or replace function private.protect_document_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') and not private.is_org_manager() then
    if new.is_sample is distinct from old.is_sample then
      raise exception 'Only management can change sample flags' using errcode = '42501';
    end if;
    if new.owner_user_id is distinct from old.owner_user_id then
      raise exception 'Only management can reassign a document' using errcode = '42501';
    end if;
  end if;
  if current_user in ('authenticated', 'anon') and private.org_role() = 'tenant' then
    if new.project_id is distinct from old.project_id or new.milestone_id is distinct from old.milestone_id then
      raise exception 'Tenants cannot attach documents to contractor projects' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

create trigger documents_protect before update on public.documents
  for each row execute function private.protect_document_fields();

create or replace function private.sync_document_version()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.documents
  set current_version = new.version,
      storage_path = new.storage_path,
      mime_type = new.mime_type,
      size_bytes = new.size_bytes,
      sha256 = new.sha256,
      updated_at = now()
  where id = new.document_id
    and (current_version is distinct from new.version or storage_path is distinct from new.storage_path);
  return new;
end;
$$;

create trigger document_versions_sync_current after insert on public.document_versions
  for each row execute function private.sync_document_version();

create trigger documents_updated_at before update on public.documents
  for each row execute function private.set_updated_at();

create trigger documents_zz_audit after insert or update or delete on public.documents
  for each row execute function private.audit_row();
create trigger document_versions_zz_audit after insert or update or delete on public.document_versions
  for each row execute function private.audit_row();
create trigger document_shares_zz_audit after insert or update or delete on public.document_shares
  for each row execute function private.audit_row();

-------------------------------------------------------------------------------
-- RLS
-------------------------------------------------------------------------------
alter table public.documents enable row level security;
alter table public.documents force row level security;
alter table public.document_versions enable row level security;
alter table public.document_versions force row level security;
alter table public.document_shares enable row level security;
alter table public.document_shares force row level security;

create policy "documents: read" on public.documents for select to authenticated
  using (private.document_is_visible(documents));
create policy "documents: insert" on public.documents for insert to authenticated
  with check (private.document_can_insert(documents));
create policy "documents: update" on public.documents for update to authenticated
  using (private.document_can_write(documents))
  with check (private.document_can_write(documents));

create policy "document_versions: read" on public.document_versions for select to authenticated
  using (exists (select 1 from public.documents d where d.id = document_id and private.document_is_visible(d)));
create policy "document_versions: insert" on public.document_versions for insert to authenticated
  with check (
    uploaded_by = (select auth.uid())
    and exists (select 1 from public.documents d where d.id = document_id and private.document_can_write(d))
  );

create policy "document_shares: read" on public.document_shares for select to authenticated
  using (exists (select 1 from public.documents d where d.id = document_id and private.document_is_visible(d)));
create policy "document_shares: insert" on public.document_shares for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and exists (select 1 from public.documents d where d.id = document_id and private.document_can_write(d))
  );
create policy "document_shares: delete" on public.document_shares for delete to authenticated
  using (exists (select 1 from public.documents d where d.id = document_id and private.document_can_write(d)));

-------------------------------------------------------------------------------
-- Grants
-------------------------------------------------------------------------------
grant select, insert, update on public.documents to authenticated;
grant select, insert on public.document_versions to authenticated;
grant select, insert, delete on public.document_shares to authenticated;
grant all on public.documents, public.document_versions, public.document_shares to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;

revoke all on function private.my_project_ids(), private.is_contractor(),
  private.document_is_visible(public.documents), private.document_can_write(public.documents),
  private.document_can_insert(public.documents), private.document_from_path(text),
  private.can_read_document_path(text), private.can_write_document_path(text),
  private.stamp_document_org_id(), private.protect_document_fields(), private.sync_document_version()
  from public, anon;
grant execute on function private.my_project_ids(), private.is_contractor(),
  private.document_is_visible(public.documents), private.document_can_write(public.documents),
  private.document_can_insert(public.documents), private.document_from_path(text),
  private.can_read_document_path(text), private.can_write_document_path(text)
  to authenticated, service_role;
grant execute on function private.stamp_document_org_id(), private.protect_document_fields(),
  private.sync_document_version() to service_role;

-------------------------------------------------------------------------------
-- Storage: private documents bucket, RLS mirrors table policies.
-- Path: {org_id}/{document_id}/{version}[/{filename}]
-------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'documents',
  'documents',
  false,
  26214400,
  array[
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'image/jpeg', 'image/png', 'image/heic', 'image/heif'
  ]
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create policy "documents-bucket: read" on storage.objects for select to authenticated
  using (bucket_id = 'documents' and private.can_read_document_path(name));
create policy "documents-bucket: insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'documents' and private.can_write_document_path(name));
create policy "documents-bucket: update" on storage.objects for update to authenticated
  using (bucket_id = 'documents' and private.can_write_document_path(name))
  with check (bucket_id = 'documents' and private.can_write_document_path(name));
create policy "documents-bucket: delete" on storage.objects for delete to authenticated
  using (bucket_id = 'documents' and private.can_write_document_path(name));
