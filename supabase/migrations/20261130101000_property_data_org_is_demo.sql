-- Let anonymous listing pages evaluate "is this a demo org?" without a table grant on organizations.
create or replace function private.org_is_demo(p_org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select o.is_demo from public.organizations o where o.id = p_org), false)
$$;

revoke all on function private.org_is_demo(uuid) from public;
grant execute on function private.org_is_demo(uuid) to anon, authenticated, service_role;

drop policy if exists "property_data_cache: public neighborhood" on public.property_data_cache;
create policy "property_data_cache: public neighborhood" on public.property_data_cache
  for select to anon, authenticated
  using (
    provider in ('walkscore', 'hud_fmr', 'hud_il')
    and (not is_sample or (select private.org_is_demo(org_id)))
    and property_id in (select p.id from public.properties p where p.listing_status = 'published')
  );
