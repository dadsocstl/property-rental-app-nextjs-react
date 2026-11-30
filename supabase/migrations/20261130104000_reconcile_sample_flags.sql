-- One sample/demo flag. The property-data branch added organizations.is_demo; the sample-data seed and the
-- demo-mode branch use organizations.is_sample. is_sample is canonical: every helper that asked "is this a demo
-- organization?" now accepts either, so sample property-data payloads work in the sample organization and
-- is_demo stays readable for older code. A later migration can drop is_demo once nothing reads it.
alter table public.organizations add column if not exists is_sample boolean not null default false;

create or replace function private.org_is_demo(p_org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select o.is_demo or o.is_sample from public.organizations o where o.id = p_org), false)
$$;

create or replace function private.is_demo_org()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select o.is_demo or o.is_sample from public.organizations o
    where o.id = (select private.current_org_id())
  ), false)
$$;

create or replace function private.protect_property_data_sample()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_demo boolean;
begin
  select o.is_demo or o.is_sample into v_demo from public.organizations o where o.id = new.org_id;
  if new.is_sample and not coalesce(v_demo, false) then
    raise exception 'Sample property data is only allowed in a demo organization' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function private.org_is_demo(uuid), private.is_demo_org(), private.protect_property_data_sample() from public;
grant execute on function private.org_is_demo(uuid) to anon, authenticated, service_role;
grant execute on function private.is_demo_org() to authenticated, service_role;
