-- payment_attempts.stripe_checkout_session_id is required on the hosted schema.
create or replace function public.reset_demo_data()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := 'aaaaaaaa-0001-4000-8000-000000000001';
  v_prop_hort uuid := 'aaaaaaaa-0001-4000-8000-000000000011';
  v_prop_tower uuid := 'aaaaaaaa-0001-4000-8000-000000000012';
  v_prop_cherokee uuid := 'aaaaaaaa-0001-4000-8000-000000000013';
  v_doc_lease uuid := 'aaaaaaaa-0001-4000-8000-000000000021';
  v_doc_receipt uuid := 'aaaaaaaa-0001-4000-8000-000000000022';
  v_doc_app uuid := 'aaaaaaaa-0001-4000-8000-000000000023';
  v_doc_coi uuid := 'aaaaaaaa-0001-4000-8000-000000000024';
  v_doc_wo uuid := 'aaaaaaaa-0001-4000-8000-000000000025';
  v_doc_insp uuid := 'aaaaaaaa-0001-4000-8000-000000000026';
  v_landlord uuid;
  v_tenant uuid;
  v_contractor uuid;
  v_unit_a bigint;
  v_unit_b bigint;
  v_unit_main bigint;
  v_unit_loft bigint;
  v_tenant_jordan bigint;
  v_tenant_sam bigint;
  v_lease_jordan bigint;
  v_lease_sam bigint;
  v_charge_open bigint;
  v_charge_paid bigint;
  v_wo_open bigint;
  v_wo_done bigint;
  v_pay bigint;
  v_pw text;
  v_period_now text := to_char(current_date, 'YYYY-MM');
  v_period_prev text := to_char(current_date - interval '1 month', 'YYYY-MM');
  v_period_old text := to_char(current_date - interval '2 months', 'YYYY-MM');
  v_due_now date := date_trunc('month', current_date)::date + 0;
  v_due_prev date := (date_trunc('month', current_date) - interval '1 month')::date;
  v_due_old date := (date_trunc('month', current_date) - interval '2 months')::date;
begin

  -- Reuse the existing sample organization when one is already present (e.g. escrow seed).
  select o.id into v_org from public.organizations o where o.is_sample limit 1;
  if v_org is null then
    select o.id into v_org from public.organizations o where o.slug in ('timeless-carat-demo', 'timeless-carat-sample') limit 1;
  end if;
  if v_org is null then
    v_org := 'aaaaaaaa-0001-4000-8000-000000000001';
    insert into public.organizations (id, name, slug, is_sample)
    values (v_org, 'Timeless Carat Demo', 'timeless-carat-demo', true);
  else
    update public.organizations
       set is_sample = true, updated_at = now()
     where id = v_org;
  end if;

  perform private.delete_sample_org_rows(v_org);

  v_pw := private.demo_user_password();
  if v_pw is not null then
    perform private.set_demo_password(v_pw);
  end if;

  select u.id into v_landlord from auth.users u where lower(u.email) = 'landlord@demo.timelesscarat.example';
  select u.id into v_tenant from auth.users u where lower(u.email) = 'tenant@demo.timelesscarat.example';
  select u.id into v_contractor from auth.users u where lower(u.email) = 'contractor@demo.timelesscarat.example';

  if v_landlord is not null then
    insert into public.memberships (org_id, user_id, role) values (v_org, v_landlord, 'admin')
    on conflict (org_id, user_id) do update set role = 'admin';
  end if;
  if v_tenant is not null then
    insert into public.memberships (org_id, user_id, role) values (v_org, v_tenant, 'tenant')
    on conflict (org_id, user_id) do update set role = 'tenant';
  end if;
  if v_contractor is not null then
    insert into public.memberships (org_id, user_id, role) values (v_org, v_contractor, 'contractor')
    on conflict (org_id, user_id) do update set role = 'contractor';
  end if;

  perform set_config('app.org_id', v_org::text, true);

  if v_landlord is null then
    return jsonb_build_object('ok', true, 'org_id', v_org, 'seeded', false, 'reason', 'demo auth users are not provisioned yet');
  end if;

  insert into public.properties (
    id, org_id, owner, name, type, description, street, city, state, zipcode,
    beds, baths, square_feet, amenities, rate_monthly, seller_name, seller_email, seller_phone,
    images, is_featured, listing_status
  ) values
    (
      v_prop_hort, v_org, v_landlord,
      'Hortense Court', 'Apartment',
      'Sample listing for the Timeless Carat demo: a four-family brick walk-up in the Central West End area of St. Louis. Not a real vacancy.',
      '2147 Hortense Pl', 'St. Louis', 'MO', '63108',
      2, 1, 850, '["Wifi","Washer / Dryer","Air Conditioning","Hardwood Floors"]'::jsonb, 1450,
      'Morgan Hale', 'landlord@demo.timelesscarat.example', '314-555-0142',
      '["/images/properties/a1.jpg","/images/properties/a2.jpg","/images/properties/a3.jpg"]'::jsonb,
      true, 'published'
    ),
    (
      v_prop_tower, v_org, v_landlord,
      'Tower Grove Cottage', 'House',
      'Sample listing for the Timeless Carat demo: a two-bedroom cottage near Tower Grove Park, currently leased to the demo tenant. Not a real vacancy.',
      '3801 Utah St', 'St. Louis', 'MO', '63116',
      2, 1, 1120, '["Wifi","Yard","Washer / Dryer","Parking"]'::jsonb, 1650,
      'Morgan Hale', 'landlord@demo.timelesscarat.example', '314-555-0142',
      '["/images/properties/b1.jpg","/images/properties/b2.jpg","/images/properties/b3.jpg"]'::jsonb,
      false, 'published'
    ),
    (
      v_prop_cherokee, v_org, v_landlord,
      'Cherokee Loft', 'Condo',
      'Sample listing for the Timeless Carat demo: a vacant loft on Cherokee Street, used for the demo rental application. Not a real vacancy.',
      '2712 Cherokee St', 'St. Louis', 'MO', '63118',
      1, 1, 740, '["Wifi","Air Conditioning","Downtown View"]'::jsonb, 1250,
      'Morgan Hale', 'landlord@demo.timelesscarat.example', '314-555-0142',
      '["/images/properties/c1.jpg","/images/properties/c2.jpg"]'::jsonb,
      false, 'published'
    );

  insert into public.units (org_id, property_id, name, bedrooms, bathrooms, sqft, market_rent_cents, status, notes)
  values (v_org, v_prop_hort, 'Unit A', 2, 1, 850, 145000, 'occupied', 'Sample occupied unit.')
  returning id into v_unit_a;
  insert into public.units (org_id, property_id, name, bedrooms, bathrooms, sqft, market_rent_cents, status, notes)
  values (v_org, v_prop_hort, 'Unit B', 1, 1, 720, 125000, 'turnover', 'Sample unit in turnover with a contractor escrow project.')
  returning id into v_unit_b;
  insert into public.units (org_id, property_id, name, bedrooms, bathrooms, sqft, market_rent_cents, status, notes)
  values (v_org, v_prop_tower, 'Main residence', 2, 1, 1120, 165000, 'occupied', 'Demo tenant lease.')
  returning id into v_unit_main;
  insert into public.units (org_id, property_id, name, bedrooms, bathrooms, sqft, market_rent_cents, status, notes)
  values (v_org, v_prop_cherokee, 'Loft', 1, 1, 740, 125000, 'vacant', 'Open for the demo application.')
  returning id into v_unit_loft;

  insert into public.tenants (
    org_id, user_id, first_name, last_name, email, phone, emergency_contact, employer, monthly_income_cents, notes
  ) values (
    v_org, v_tenant, 'Jordan', 'Reyes', 'tenant@demo.timelesscarat.example', '314-555-0168',
    'Alex Reyes 314-555-0169', 'Harbor Logistics', 620000,
    'Sample demo tenant. Not a real person.'
  ) returning id into v_tenant_jordan;

  insert into public.tenants (
    org_id, user_id, first_name, last_name, email, phone, emergency_contact, employer, monthly_income_cents, notes
  ) values (
    v_org, null, 'Sam', 'Okonkwo', 'sam.okonkwo@demo.timelesscarat.example', '314-555-0177',
    'Pat Okonkwo 314-555-0178', 'Northside Clinic', 540000,
    'Sample supporting tenant in Hortense Court Unit A. No demo login.'
  ) returning id into v_tenant_sam;

  insert into public.leases (
    org_id, unit_id, tenant_id, start_date, end_date, rent_cents, deposit_cents, due_day, late_fee_cents, status, notes
  ) values (
    v_org, v_unit_main, v_tenant_jordan, (current_date - interval '8 months')::date, (current_date + interval '4 months')::date,
    165000, 165000, 1, 5000, 'active', 'Sample active lease for the demo tenant.'
  ) returning id into v_lease_jordan;

  insert into public.leases (
    org_id, unit_id, tenant_id, start_date, end_date, rent_cents, deposit_cents, due_day, late_fee_cents, status, notes
  ) values (
    v_org, v_unit_a, v_tenant_sam, (current_date - interval '14 months')::date, (current_date + interval '10 months')::date,
    145000, 145000, 1, 5000, 'active', 'Sample supporting lease.'
  ) returning id into v_lease_sam;

  insert into public.rent_charges (org_id, lease_id, period, due_date, amount_cents, waived, notes)
  values
    (v_org, v_lease_jordan, v_period_old, v_due_old, 165000, false, 'Sample charge, paid.'),
    (v_org, v_lease_jordan, v_period_prev, v_due_prev, 165000, false, 'Sample charge, paid.'),
    (v_org, v_lease_jordan, v_period_now, v_due_now, 165000, false, 'Sample open charge for the current month.'),
    (v_org, v_lease_sam, v_period_old, v_due_old, 145000, false, 'Sample charge, paid.'),
    (v_org, v_lease_sam, v_period_prev, v_due_prev, 145000, false, 'Sample charge, paid.'),
    (v_org, v_lease_sam, v_period_now, v_due_now, 145000, false, 'Sample charge, paid.');

  select c.id into v_charge_paid from public.rent_charges c
   where c.lease_id = v_lease_jordan and c.period = v_period_prev;
  select c.id into v_charge_open from public.rent_charges c
   where c.lease_id = v_lease_jordan and c.period = v_period_now;

  insert into public.payments (org_id, charge_id, paid_on, amount_cents, method, reference)
  select v_org, c.id, c.due_date + 2, c.amount_cents, 'ach', 'DEMO-PAID-' || c.period
    from public.rent_charges c
   where c.org_id = v_org and c.id <> v_charge_open;

  insert into public.payment_attempts (
    org_id, charge_id, profile_id, amount_cents, status, stripe_checkout_session_id, payment_method_type, failure_message
  ) values (
    v_org, v_charge_open, v_tenant, 165000, 'pending', 'demo-open-' || v_charge_open::text,
    'simulated', 'Open sample charge. Pay in the demo to record a simulated payment — no real money moves.'
  );

  insert into public.vendors (org_id, name, category, phone, email)
  values
    (v_org, 'Gateway Plumbing', 'plumber', '314-555-0108', 'jobs@gatewayplumbing.example'),
    (v_org, 'Laclede HVAC', 'hvac', '314-555-0112', 'dispatch@lacledehvac.example');

  insert into public.work_orders (
    org_id, unit_id, tenant_id, vendor_id, title, description, priority, status, cost_cents, scheduled_for, completed_at
  )
  select v_org, v_unit_main, v_tenant_jordan, v.id,
         'Kitchen faucet drip',
         'Sample ticket: the kitchen faucet drips after it is turned off. Demo tenant reported it.',
         'normal', 'in_progress', 0, current_date + 1, null
    from public.vendors v where v.org_id = v_org and v.name = 'Gateway Plumbing'
  returning id into v_wo_open;

  insert into public.work_orders (
    org_id, unit_id, tenant_id, vendor_id, title, description, priority, status, cost_cents, scheduled_for, completed_at
  )
  select v_org, v_unit_main, v_tenant_jordan, v.id,
         'Furnace filter replaced',
         'Sample completed ticket from last month.',
         'low', 'completed', 8500, (current_date - 40), (now() - interval '38 days')
    from public.vendors v where v.org_id = v_org and v.name = 'Laclede HVAC'
  returning id into v_wo_done;

  insert into public.work_order_events (org_id, work_order_id, author_role, author_name, kind, body, internal)
  values
    (v_org, v_wo_open, 'renter', 'Jordan Reyes', 'comment', 'Sample note: the drip is worse at night.', false),
    (v_org, v_wo_open, 'landlord', 'Morgan Hale', 'comment', 'Sample note: Gateway Plumbing is scheduled for tomorrow.', false),
    (v_org, v_wo_done, 'system', 'System', 'status', 'Sample work order marked completed.', true);

  insert into public.applications (
    org_id, unit_id, first_name, last_name, email, phone, employer, monthly_income_cents, desired_move_in,
    status, tenant_id, notes, submitted_by, idv_status, income_status, income_verified_cents, decision_note, decided_at
  ) values (
    v_org, v_unit_main, 'Jordan', 'Reyes', 'tenant@demo.timelesscarat.example', '314-555-0168',
    'Harbor Logistics', 620000, (current_date - interval '8 months')::date,
    'approved', v_tenant_jordan, 'Sample approved application that became the demo lease.',
    v_tenant, 'passed_demo', 'passed_demo', 620000, 'Approved in the sample data set.', now() - interval '8 months'
  );

  insert into public.applications (
    org_id, unit_id, first_name, last_name, email, phone, employer, monthly_income_cents, desired_move_in,
    status, notes, idv_status, income_status, income_verified_cents
  ) values (
    v_org, v_unit_loft, 'Priya', 'Natarajan', 'priya.natarajan@demo.timelesscarat.example', '314-555-0188',
    'Brightline Studio', 510000, (current_date + 14),
    'screening', 'Sample application awaiting landlord review. Identity and income are labeled as demo sandbox results.',
    'passed_demo', 'passed_demo', 510000
  );

  insert into public.crm_leads (
    org_id, first_name, last_name, email, phone, source, stage, unit_id, budget_cents, desired_move_in, notes, follow_up_on
  ) values (
    v_org, 'Priya', 'Natarajan', 'priya.natarajan@demo.timelesscarat.example', '314-555-0188',
    'website', 'applied', v_unit_loft, 130000, (current_date + 14),
    'Sample lead tied to the pending Cherokee Loft application.', current_date + 3
  );

  if v_landlord is not null and v_tenant is not null then
    insert into public.messages (org_id, sender, recipient, property, name, email, phone, body, read, created_at, updated_at)
    values
      (
        v_org, v_tenant, v_landlord, v_prop_tower, 'Jordan Reyes', 'tenant@demo.timelesscarat.example', '314-555-0168',
        'Hi — the kitchen faucet has started dripping again. I filed a maintenance request in the demo. Thanks!',
        false, now() - interval '3 hours', now() - interval '3 hours'
      ),
      (
        v_org, v_tenant, v_landlord, v_prop_tower, 'Jordan Reyes', 'tenant@demo.timelesscarat.example', '314-555-0168',
        'Thanks for scheduling the plumber. I will be home after 3 tomorrow.',
        true, now() - interval '26 hours', now() - interval '26 hours'
      );
  end if;

  if v_tenant is not null then
    insert into public.bookmarks (user_id, property_id, created_at)
    values (v_tenant, v_prop_cherokee, now())
    on conflict do nothing;
  end if;

  if v_tenant is not null then
    insert into public.notifications (org_id, user_id, kind, title, body, link, dedupe_key)
    values
      (v_org, v_tenant, 'rent', 'Rent is due', 'Sample notice: this month''s rent is open on your demo lease.', '/renter', 'demo-rent-due-' || v_period_now),
      (v_org, v_tenant, 'maintenance', 'Plumber scheduled', 'Sample notice: Gateway Plumbing is on the calendar for your faucet ticket.', '/renter', 'demo-wo-scheduled');
  end if;
  if v_landlord is not null then
    insert into public.notifications (org_id, user_id, kind, title, body, link, dedupe_key)
    values
      (v_org, v_landlord, 'application', 'New sample application', 'Priya Natarajan applied for Cherokee Loft (demo).', '/admin/applications', 'demo-app-priya'),
      (v_org, v_landlord, 'escrow', 'Milestone ready for review', 'Cabinets and countertops is waiting on a review in the sample escrow project.', '/admin', 'demo-escrow-m2');
  end if;
  if v_contractor is not null then
    insert into public.notifications (org_id, user_id, kind, title, body, link, dedupe_key)
    values
      (v_org, v_contractor, 'escrow', 'Submit the next milestone', 'Sample reminder: the cabinets milestone is in progress on the Hortense turnover.', '/contractor', 'demo-escrow-contractor');
  end if;

  -- Documents: metadata points at a stable path. The app falls back to /samples/sample-document.pdf
  -- when the private storage object is missing.
  if v_landlord is not null then
    insert into public.documents (
      id, org_id, owner_user_id, category, title, tags, property_id, unit_id, lease_id,
      storage_path, mime_type, size_bytes, sha256, current_version, is_sample
    ) values (
      v_doc_lease, v_org, v_landlord, 'lease', 'Jordan Reyes lease (sample)', 'demo,lease',
      v_prop_tower, v_unit_main, v_lease_jordan,
      v_org::text || '/' || v_doc_lease::text || '/1/sample-document.pdf',
      'application/pdf', 2500, repeat('a', 64), 1, true
    );
    insert into public.documents (
      id, org_id, owner_user_id, category, title, tags, property_id, unit_id, lease_id, payment_id,
      storage_path, mime_type, size_bytes, sha256, current_version,
      vendor_name, amount_cents, receipt_date, tax_category, payment_method, is_sample
    )
    select v_doc_receipt, v_org, v_landlord, 'receipt', 'November rent receipt (sample)', 'demo,receipt',
           v_prop_tower, v_unit_main, v_lease_jordan, p.id,
           v_org::text || '/' || v_doc_receipt::text || '/1/sample-document.pdf',
           'application/pdf', 2500, repeat('b', 64), 1,
           'Jordan Reyes', 165000, p.paid_on, 'rent', 'ach', true
      from public.payments p where p.charge_id = v_charge_paid limit 1;

    insert into public.documents (
      id, org_id, owner_user_id, category, title, tags, property_id, unit_id,
      storage_path, mime_type, size_bytes, sha256, current_version, is_sample
    ) values (
      v_doc_app, v_org, v_landlord, 'application', 'Priya Natarajan application (sample)', 'demo,application',
      v_prop_cherokee, v_unit_loft,
      v_org::text || '/' || v_doc_app::text || '/1/sample-document.pdf',
      'application/pdf', 2500, repeat('c', 64), 1, true
    );
    insert into public.documents (
      id, org_id, owner_user_id, category, title, tags, property_id, unit_id,
      storage_path, mime_type, size_bytes, sha256, current_version, expires_on, is_sample
    ) values (
      v_doc_coi, v_org, coalesce(v_contractor, v_landlord), 'insurance_coi', 'River City Builders certificate of insurance (sample)', 'demo,insurance',
      v_prop_hort, v_unit_b,
      v_org::text || '/' || v_doc_coi::text || '/1/sample-document.pdf',
      'application/pdf', 2500, repeat('d', 64), 1, current_date + 180, true
    );
    insert into public.documents (
      id, org_id, owner_user_id, category, title, tags, property_id, unit_id, work_order_id,
      storage_path, mime_type, size_bytes, sha256, current_version,
      vendor_name, amount_cents, receipt_date, tax_category, payment_method, is_sample
    ) values (
      v_doc_wo, v_org, v_landlord, 'receipt', 'Laclede HVAC invoice (sample)', 'demo,receipt,hvac',
      v_prop_tower, v_unit_main, v_wo_done,
      v_org::text || '/' || v_doc_wo::text || '/1/sample-document.pdf',
      'application/pdf', 2500, repeat('e', 64), 1,
      'Laclede HVAC', 8500, (current_date - 38), 'repairs', 'card', true
    );
    insert into public.documents (
      id, org_id, owner_user_id, category, title, tags, property_id, unit_id,
      storage_path, mime_type, size_bytes, sha256, current_version, is_sample
    ) values (
      v_doc_insp, v_org, v_landlord, 'inspection', 'Move-in inspection, Tower Grove Cottage (sample)', 'demo,inspection',
      v_prop_tower, v_unit_main,
      v_org::text || '/' || v_doc_insp::text || '/1/sample-document.pdf',
      'application/pdf', 2500, repeat('f', 64), 1, true
    );

    insert into public.document_versions (
      org_id, document_id, version, storage_path, mime_type, size_bytes, sha256, original_filename, uploaded_by
    )
    select d.org_id, d.id, 1, d.storage_path, d.mime_type, d.size_bytes, d.sha256, 'sample-document.pdf', d.owner_user_id
      from public.documents d where d.org_id = v_org;
  end if;

  perform private.seed_demo_escrow(v_org, v_landlord, v_contractor, v_prop_hort, v_unit_b);
  perform private.seed_demo_reviews(v_org, v_landlord, v_tenant, v_lease_jordan);
  perform private.seed_demo_workflows(v_org, v_landlord, v_tenant_jordan, v_prop_tower, v_wo_open);
  perform private.seed_demo_property_data(v_org, v_prop_tower);

  return jsonb_build_object(
    'ok', true,
    'org_id', v_org,
    'landlord', v_landlord,
    'tenant', v_tenant,
    'contractor', v_contractor,
    'reset_at', now()
  );
end;
$$;

-- Also callable as private.reset_demo_data() so grants stay consistent with other helpers.
create or replace function private.reset_demo_data()
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select public.reset_demo_data();
$$;
