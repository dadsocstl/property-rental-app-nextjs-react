-- Demo mode × renter-buyer-seller-tools. reset_demo_data() (via delete_sample_org_rows and the
-- seed_demo_property_data hook) now clears and re-seeds labeled sample rows for renter transparency,
-- off-market/DIY seller tools and the all-in cost calculator in the single sample organization, so the demo
-- personas (Morgan Hale, Jordan Reyes, Casey Nguyen) can use those features.

-- Demo personas get sample data for the renter, buyer/seller and cost tools in the single sample org.
create or replace function private.seed_demo_renter_buyer_seller(p_org uuid, p_property uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_landlord uuid;
  v_tenant uuid;
  v_contractor uuid;
  v_property uuid := p_property;
  v_lease bigint;
  v_tenant_row bigint;
  v_unit bigint;
  v_entity uuid;
  v_scan uuid;
  v_fsbo uuid;
  v_mmm uuid;
  v_criteria uuid;
  v_old_claims text;
  v_old_sub text;
begin
  if p_org is null or not private.org_is_sample(p_org) then return; end if;
  select u.id into v_landlord from auth.users u where lower(u.email) = 'landlord@demo.timelesscarat.example';
  select u.id into v_tenant from auth.users u where lower(u.email) = 'tenant@demo.timelesscarat.example';
  select u.id into v_contractor from auth.users u where lower(u.email) = 'contractor@demo.timelesscarat.example';
  if v_landlord is null then return; end if;
  if v_property is null then
    select p.id into v_property from public.properties p where p.org_id = p_org order by p.created_at limit 1;
  end if;
  select l.id, l.tenant_id, l.unit_id into v_lease, v_tenant_row, v_unit
    from public.leases l join public.tenants t on t.id = l.tenant_id
   where l.org_id = p_org and t.user_id = v_tenant order by l.start_date desc limit 1;
  if v_lease is not null then
    select u.property_id into v_property from public.units u where u.id = v_unit;
  end if;

  -- Renter transparency: itemized fees on the tenant's building, a deposit ledger, a scanned lease,
  -- and a link from the building to a sample management entity (scorecard).
  if to_regclass('public.listing_fees') is not null and v_property is not null then
    insert into public.listing_fees (org_id, property_id, name, category, amount_cents, refundable, refund_policy, required, applies_when, sort_order, is_sample) values
      (p_org, v_property, 'Trash and recycling (sample)', 'monthly_mandatory', 2500, false, null, true, null, 1, true),
      (p_org, v_property, 'Pest control (sample)', 'monthly_mandatory', 1000, false, null, true, null, 2, true),
      (p_org, v_property, 'Pet rent (sample)', 'monthly_conditional', 3500, false, null, false, 'Only with a pet on the lease', 3, true),
      (p_org, v_property, 'Application fee (sample)', 'one_time', 4500, false, 'Not refundable once screening starts', true, null, 4, true),
      (p_org, v_property, 'Security deposit (sample)', 'one_time', 150000, true, 'Returned within 30 days of move-out, less itemized damages', true, null, 5, true);
  end if;
  if to_regclass('public.deposit_ledger') is not null and v_lease is not null then
    insert into public.deposit_ledger (org_id, lease_id, tenant_id, property_id, unit_id, kind, amount_cents, occurred_on, notes, is_sample)
    values (p_org, v_lease, v_tenant_row, v_property, v_unit, 'collected', 150000, current_date - 120, 'Sample deposit collected at move-in', true);
  end if;
  if to_regclass('public.lease_scans') is not null and v_tenant is not null then
    -- protect_lease_scan only lets a user create their own scan; act as Jordan for this insert.
    v_old_claims := current_setting('request.jwt.claims', true);
    v_old_sub := current_setting('request.jwt.claim.sub', true);
    perform set_config('request.jwt.claims', jsonb_build_object('sub', v_tenant, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', v_tenant::text, true);
    insert into public.lease_scans (user_id, org_id, property_id, title, file_name, mime_type, size_bytes, storage_path, extracted_text,
                                    status, rules_version, llm_used, disclaimer_accepted_at, is_sample)
    values (v_tenant, p_org, v_property, 'Sample lease (demo)', 'sample-lease.pdf', 'application/pdf', 2048,
            v_tenant::text || '/sample/sample-lease.pdf',
            'SAMPLE LEASE. 7. Late fee: a late fee of $150 applies after the 1st. 12. Tenant waives any right to a jury trial. 15. Landlord may enter at any time.',
            'scanned', 'demo', false, now(), true)
    returning id into v_scan;
    perform set_config('request.jwt.claims', coalesce(v_old_claims, ''), true);
    perform set_config('request.jwt.claim.sub', coalesce(v_old_sub, ''), true);
    insert into public.lease_scan_flags (scan_id, rule_id, severity, title, explanation, excerpt, clause_citation) values
      (v_scan, 'late_fee_high', 'medium', 'Late fee due on the 1st (sample)', 'Sample flag: the late fee applies with no grace period. This is a reading aid, not legal advice.', 'a late fee of $150 applies after the 1st', 'Section 7'),
      (v_scan, 'jury_waiver', 'high', 'Jury trial waiver (sample)', 'Sample flag: waivers like this may not be enforceable everywhere. Not legal advice.', 'Tenant waives any right to a jury trial', 'Section 12'),
      (v_scan, 'entry_without_notice', 'high', 'Entry without notice (sample)', 'Sample flag: many states require advance notice before entry. Not legal advice.', 'Landlord may enter at any time', 'Section 15');
  end if;
  if to_regclass('public.entity_property_links') is not null and v_property is not null then
    select e.id into v_entity from public.management_entities e where e.is_sample order by e.legal_name limit 1;
    if v_entity is not null then
      insert into public.entity_property_links (entity_id, property_id, org_id, match_status, match_method, confidence, evidence, is_sample)
      values (v_entity, v_property, p_org, 'confirmed', 'sample_seed', 1, 'Sample link for the demo', true)
      on conflict (entity_id, property_id) do nothing;
    end if;
  end if;

  -- Off-market / DIY seller: Morgan lists an FSBO home and a private Make Me Move price; Jordan has a buyer
  -- search that matches; Morgan has a saved net-sheet.
  if to_regclass('public.offmarket_listings') is not null then
    insert into public.offmarket_listings (org_id, owner_user_id, kind, intent, status, title, description, property_type, beds, baths,
                                           square_feet, year_built, city, state, zipcode, county, neighborhood, list_price_cents, ownership_status, is_sample)
    values (p_org, v_landlord, 'fsbo', 'sale', 'active', 'Sample FSBO: brick two-family in Tower Grove', 'Sample listing for the demo. Not a real property.',
            'Multi-family', 4, 2, 2100, 1912, 'St. Louis', 'MO', '63116', 'St. Louis City', 'Tower Grove South', 32500000, 'verified', true)
    returning id into v_fsbo;
    insert into public.offmarket_listings (org_id, owner_user_id, kind, intent, status, title, description, property_type, beds, baths,
                                           square_feet, city, state, zipcode, county, neighborhood, ownership_status, is_sample)
    values (p_org, v_landlord, 'make_me_move', 'sale', 'active', 'Sample Make Me Move: Cherokee Street loft', 'Sample listing for the demo. Not a real property.',
            'Condo', 2, 1, 1100, 'St. Louis', 'MO', '63118', 'St. Louis City', 'Cherokee Street', 'pending', true)
    returning id into v_mmm;
    insert into public.offmarket_listing_terms (listing_id, org_id, move_price_cents, street, contact_email, notes, is_sample)
    values (v_mmm, p_org, 27500000, '100 Sample St', 'landlord@demo.timelesscarat.example', 'Sample terms, visible only after both sides opt in.', true);
    if v_tenant is not null then
      insert into public.offmarket_seeker_criteria (org_id, user_id, intent, label, state, cities, zipcodes, min_price_cents, max_price_cents, min_beds, property_types, is_sample)
      values (p_org, v_tenant, 'buy', 'Sample search: first home in South City', 'MO', '["St. Louis"]'::jsonb, '["63116","63118"]'::jsonb,
              20000000, 35000000, 2, '[]'::jsonb, true)
      returning id into v_criteria;
      insert into public.offmarket_matches (org_id, listing_id, criteria_id, owner_user_id, seeker_user_id, status, is_sample)
      values (p_org, v_mmm, v_criteria, v_landlord, v_tenant, 'proposed', true)
      on conflict (listing_id, criteria_id) do nothing;
    end if;
    insert into public.net_sheet_scenarios (org_id, user_id, label, inputs, is_sample)
    values (p_org, v_landlord, 'Sample: sell the Tower Grove two-family',
            jsonb_build_object('salePriceCents', 32500000, 'mortgagePayoffCents', 14000000, 'commissionMode', 'percent', 'commissionRate', 0.025,
                               'recordingCounty', 'St. Louis City', 'stateCode', 'MO', 'purchasePriceCents', 19000000, 'isPrincipalResidence', false), true);
  end if;

  -- All-in cost: entered inputs for the tenant's building (assessment, insurance quote, HOA).
  if to_regclass('public.property_cost_inputs') is not null and v_property is not null then
    insert into public.property_cost_inputs (org_id, property_id, listing_price_cents, current_assessed_value_cents, current_annual_tax_cents, current_tax_year,
                                             county_name, insurance_quote_annual_cents, insurance_quote_as_of, insurance_quote_issuer, roof_year,
                                             hoa_dues_monthly_cents, hoa_notes, is_sample)
    values (p_org, v_property, 28500000, 5415000, 410000, 2026, 'St. Louis City', 180000, current_date - 30, 'Sample Insurance Co. (sample quote)', 2012,
            0, 'Sample: no HOA', true)
    on conflict (property_id) do nothing;
  end if;
end;
$$;

revoke all on function private.seed_demo_renter_buyer_seller(uuid, uuid) from public, anon, authenticated;
grant execute on function private.seed_demo_renter_buyer_seller(uuid, uuid) to service_role;

create or replace function private.delete_sample_org_rows(p_org uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_table text;
  v_tables text[] := array[
    -- renter-buyer-seller-tools (before properties/leases they reference)
    'lease_scans', 'deposit_ledger', 'listing_fees', 'entity_property_links',
    'offmarket_messages', 'offmarket_matches', 'offmarket_listing_terms', 'ownership_verifications',
    'offmarket_reports', 'offmarket_blocks', 'offmarket_seeker_criteria', 'offmarket_listings', 'net_sheet_scenarios',
    'property_hoa_documents', 'property_cost_inputs',
    'document_shares', 'document_versions',
    'milestone_evidence', 'milestone_submissions', 'milestone_splits',
    'dispute_messages', 'disputes', 'lien_waivers', 'change_orders',
    'milestones', 'project_members', 'escrow_projects', 'contractors',
    'workflow_steps', 'ai_runs', 'communications', 'human_review_queue', 'workflow_runs',
    'document_chunks', 'prescreens', 'showings', 'contact_consents', 'asset_warranties',
    'automation_settings', 'screening_criteria',
    'review_disputes', 'review_responses', 'reviews', 'application_documents', 'bank_accounts',
    'work_order_events', 'work_orders',
    'payment_attempts', 'payments', 'rent_charges',
    'leases', 'applications', 'crm_activities', 'crm_leads',
    'notifications', 'messages', 'documents',
    'vendors', 'units', 'tenants', 'properties'
  ];
begin
  -- The escrow ledger is append-only even for service_role; disable its triggers only for this cleanup.
  if to_regclass('public.escrow_ledger') is not null then
    begin
      execute 'alter table public.escrow_ledger disable trigger escrow_ledger_no_update';
      execute 'alter table public.escrow_ledger disable trigger escrow_ledger_no_truncate';
      execute 'delete from public.escrow_ledger where org_id = $1' using p_org;
      execute 'alter table public.escrow_ledger enable trigger escrow_ledger_no_update';
      execute 'alter table public.escrow_ledger enable trigger escrow_ledger_no_truncate';
    exception when others then
      execute 'alter table public.escrow_ledger enable trigger escrow_ledger_no_update';
      execute 'alter table public.escrow_ledger enable trigger escrow_ledger_no_truncate';
      raise;
    end;
  end if;

  foreach v_table in array v_tables loop
    if to_regclass('public.' || v_table) is not null then
      execute format('delete from public.%I where org_id = $1', v_table) using p_org;
    end if;
  end loop;

  if to_regclass('public.renter_profiles') is not null then
    delete from public.renter_profiles
     where is_sample
        or user_id in (select u.id from auth.users u join private.demo_personas d on lower(d.email) = lower(u.email));
  end if;

  delete from public.bookmarks b
   where b.property_id in (select p.id from public.properties p where p.org_id = p_org)
      or b.user_id in (select u.id from auth.users u join private.demo_personas d on lower(d.email) = lower(u.email));

  -- Demo personas' personal rows that are not org-scoped (lease scans without an org).
  if to_regclass('public.lease_scans') is not null then
    delete from public.lease_scans s
     where s.is_sample and s.user_id in (select u.id from auth.users u join private.demo_personas d on lower(d.email) = lower(u.email));
  end if;

  delete from public.memberships m where m.org_id = p_org;

  -- Hosted Storage forbids direct DELETEs on storage.objects. Sample files fall back to
  -- /samples/sample-document.pdf; a later cron/storage pass can remove orphans via the Storage API.
  null;
end;
$$;

create or replace function private.seed_demo_property_data(p_org uuid, p_property uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if to_regclass('public.property_data_cache') is not null and p_property is not null then
  begin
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
  end if;
  -- renter-buyer-seller-tools sample rows (errors surface so a broken seed is not silently skipped).
  perform private.seed_demo_renter_buyer_seller(p_org, p_property);
end;
$$;

