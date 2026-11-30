-- Fix escrow seed (lien-waiver guards) and complete the property_data_cache hook.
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

create or replace function private.mark_sample_org_demo_flag(p_org uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  execute 'update public.organizations set is_demo = true where id = $1' using p_org;
exception
  when undefined_column then
    null;
  when others then
    raise warning 'mark_sample_org_demo_flag skipped: %', sqlerrm;
end;
$$;
revoke all on function private.mark_sample_org_demo_flag(uuid) from public, anon, authenticated;
grant execute on function private.mark_sample_org_demo_flag(uuid) to service_role;

select private.set_demo_password();
select public.reset_demo_data();
