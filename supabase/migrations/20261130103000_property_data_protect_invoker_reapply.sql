-- Re-apply after property_data_renewal_protect_role ran later on the live project and restored a SECURITY DEFINER body that cannot see the client role.
-- SECURITY DEFINER made current_user the function owner, so the figure
-- guard never ran for authenticated clients. INVOKER matches escrow's
-- private.is_client_statement() pattern. Execute is granted so the trigger
-- can run as the caller.
create or replace function private.protect_renewal_alert_fields()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if current_user in ('authenticated', 'anon') then
    if new.lease_id is distinct from old.lease_id
       or new.unit_id is distinct from old.unit_id
       or new.property_id is distinct from old.property_id
       or new.window_end is distinct from old.window_end
       or new.current_rent_cents is distinct from old.current_rent_cents
       or new.suggested_rent_cents is distinct from old.suggested_rent_cents
       or new.rentcast_rent_cents is distinct from old.rentcast_rent_cents
       or new.rentcast_low_cents is distinct from old.rentcast_low_cents
       or new.rentcast_high_cents is distinct from old.rentcast_high_cents
       or new.hud_fmr_cents is distinct from old.hud_fmr_cents
       or new.hud_year is distinct from old.hud_year
       or new.suggestion_note is distinct from old.suggestion_note then
      raise exception 'Renewal figures cannot be edited' using errcode = '42501';
    end if;
    if new.status not in ('pending', 'approved', 'dismissed', 'insufficient_data') then
      raise exception 'Invalid renewal status' using errcode = '23514';
    end if;
    if old.status <> 'pending' and new.status is distinct from old.status then
      raise exception 'This renewal alert has already been decided' using errcode = '42501';
    end if;
    if new.status = 'approved' then
      new.approved_by := (select auth.uid());
      new.approved_at := coalesce(new.approved_at, now());
    end if;
    if new.status = 'dismissed' then
      new.approved_by := (select auth.uid());
      new.approved_at := coalesce(new.approved_at, now());
    end if;
  end if;
  return new;
end;
$$;

grant execute on function private.protect_renewal_alert_fields() to anon, authenticated, service_role;
