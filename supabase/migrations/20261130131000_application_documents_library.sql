-- Applications × document library. application_documents.document_id references documents(id), and applicants
-- (who are not members of the organization they apply to) can upload and read their own application files.
-- Scope: category 'application', owned by the applicant, in the organization of one of their open applications,
-- and not linked to any property, unit, lease, work order, payment or escrow record.

create or replace function private.my_application_org_ids()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select distinct a.org_id from public.applications a
  where a.submitted_by = (select auth.uid()) and a.status in ('draft', 'new', 'screening')
$$;
revoke all on function private.my_application_org_ids() from public, anon;
grant execute on function private.my_application_org_ids() to authenticated, service_role;

update public.application_documents ad set document_id = null
where document_id is not null and not exists (select 1 from public.documents d where d.id = ad.document_id);
alter table public.application_documents
  drop constraint if exists application_documents_document_fk,
  add constraint application_documents_document_fk foreign key (document_id) references public.documents (id) on delete set null;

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
      -- Applicants are not members of the organization they apply to: an application file is stamped with the
      -- organization of one of the applicant's own open applications.
      case when tg_table_name = 'documents' and (v ->> 'category') = 'application'
             and new.org_id in (select private.my_application_org_ids()) then new.org_id end,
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

drop policy if exists "documents: applicant uploads" on public.documents;
create policy "documents: applicant uploads" on public.documents for insert to authenticated
  with check (
    category = 'application'
    and owner_user_id = (select auth.uid())
    and org_id in (select private.my_application_org_ids())
    and property_id is null and unit_id is null and lease_id is null and work_order_id is null
    and payment_id is null and project_id is null and milestone_id is null
  );

drop policy if exists "documents: applicant reads own" on public.documents;
create policy "documents: applicant reads own" on public.documents for select to authenticated
  using (
    category = 'application'
    and owner_user_id = (select auth.uid())
    and deleted_at is null
    and org_id in (select private.my_application_org_ids())
  );
