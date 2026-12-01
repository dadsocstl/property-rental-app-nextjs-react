-- Escrow contract files (milestone evidence, lien waivers, invoices) carry project_id/milestone_id and also the
-- project's property_id. The document library's tenant rule shows property-level files to that property's
-- tenants, which would expose contractor invoices and waivers to residents. Contract files are now visible to
-- tenants only through an explicit document_shares grant. Found by the sample-data RLS check.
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
        and p_doc.project_id is null
        and p_doc.milestone_id is null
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
