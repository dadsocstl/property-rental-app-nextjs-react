-- Sample data for rendering the live dashboards before real data exists, and a purge that removes it.
--
--   select private.seed_sample_data();          -- idempotent; supabase/seed.sql calls it
--   select private.purge_sample_data();         -- removes the sample organization, its rows and demo users
--
-- Everything created here is clearly fake: one organization "Timeless Carat Properties (Sample)"
-- (organizations.is_sample = true), "Sample ..." names, "... Sample St, St. Louis, MO" addresses and
-- @example.com logins. Demo logins are created only when passwords are passed in (never stored in git):
--   select private.seed_sample_data('{"landlord": "<bcrypt hash or password>", "tenant": ..., "gc": ..., "sub": ..., "inspector": ...}');
-- Without passwords the demo users still exist (they own the sample rows) but cannot sign in.
-- Both functions are SECURITY DEFINER and executable only by service_role (and the owner).

alter table public.organizations add column if not exists is_sample boolean not null default false;

-- The ledger stays append-only, with one exception: purging a sample organization.
create or replace function private.escrow_ledger_immutable()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' and current_setting('app.purge_sample', true) = 'on'
     and exists (select 1 from public.organizations o where o.id = old.org_id and o.is_sample) then
    return old;
  end if;
  raise exception 'The escrow ledger is append-only; post a reversing entry instead' using errcode = '42501';
end;
$$;

create or replace function private.sample_user(p_email text, p_username text, p_password text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_user jsonb;
  v_hash text;
  v_cols text;
begin
  -- A bcrypt hash ($2a$/$2b$...) is stored as is, so plain passwords never have to reach the database.
  v_hash := case when p_password is null then null
                 when p_password ~ '^\$2[aby]\$[0-9]{2}\$.{53}$' then p_password
                 else extensions.crypt(p_password, extensions.gen_salt('bf')) end;
  select u.id into v_id from auth.users u where lower(u.email) = lower(p_email);
  if v_id is not null then
    update auth.users
       set encrypted_password = coalesce(v_hash, encrypted_password),
           raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || jsonb_build_object('sample', true, 'demo', true)
     where id = v_id;
    return v_id;
  end if;
  v_id := gen_random_uuid();
  -- app_metadata.demo marks these as demo accounts (the demo-mode isolation: demo users can only belong to
  -- sample organizations). Only the columns this auth schema has are filled; the token
  -- columns are '' rather than NULL because Supabase Auth cannot read NULL tokens.
  v_user := jsonb_build_object(
    'instance_id', '00000000-0000-0000-0000-000000000000', 'id', v_id, 'aud', 'authenticated', 'role', 'authenticated',
    'email', lower(p_email),
    'encrypted_password', coalesce(v_hash, ''),
    'email_confirmed_at', now(), 'created_at', now(), 'updated_at', now(),
    'raw_app_meta_data', jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'sample', true, 'demo', true),
    'raw_user_meta_data', jsonb_build_object('username', p_username, 'sample', true),
    'confirmation_token', '', 'recovery_token', '', 'email_change_token_new', '', 'email_change', '',
    'email_change_token_current', '', 'phone_change', '', 'phone_change_token', '', 'reauthentication_token', '',
    'is_sso_user', false, 'is_anonymous', false);
  -- Insert only the keys that exist as writable (non-generated) columns, e.g. confirmed_at is generated.
  select string_agg(quote_ident(c.column_name), ', ' order by c.ordinal_position) into v_cols
  from information_schema.columns c
  where c.table_schema = 'auth' and c.table_name = 'users' and c.is_generated <> 'ALWAYS' and v_user ? c.column_name;
  execute format('insert into auth.users (%1$s) select %1$s from jsonb_populate_record(null::auth.users, $1)', v_cols) using v_user;
  if to_regclass('auth.identities') is not null then
    execute $q$
      insert into auth.identities (id, provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
      values (gen_random_uuid(), $1::text, $1, jsonb_build_object('sub', $1::text, 'email', $2, 'email_verified', true), 'email', now(), now(), now())
    $q$ using v_id, lower(p_email);
  end if;
  return v_id;
end;
$$;

create or replace function private.seed_sample_data(p_passwords jsonb default '{}'::jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid;
  v_landlord uuid; v_tenant_user uuid; v_gc_user uuid; v_sub_user uuid; v_inspector_user uuid;
  v_prop1 uuid; v_prop2 uuid;
  v_u1 bigint; v_u2 bigint; v_u3 bigint; v_u4 bigint;
  v_ta bigint; v_tb bigint; v_tc bigint;
  v_la bigint; v_lb bigint; v_lc bigint;
  v_c bigint; v_vendor bigint; v_wo bigint;
  v_gc bigint; v_elec bigint; v_plumb bigint; v_roofer bigint; v_insp bigint;
  v_kitchen bigint; v_roof bigint; v_paint bigint;
  k bigint[]; r bigint[];
  v_sub bigint; v_dispute bigint; v_doc uuid;
  v_month date := date_trunc('month', now())::date;
  i int;
begin
  -- One sample organization at most (demo mode's organizations_one_sample_idx): reuse whatever sample org exists.
  select id into v_org from public.organizations where slug = 'timeless-carat-sample' or is_sample order by (slug = 'timeless-carat-sample') desc limit 1;
  if v_org is not null then return v_org; end if;

  insert into public.organizations (name, slug, is_sample)
  values ('Timeless Carat Properties (Sample)', 'timeless-carat-sample', true) returning id into v_org;
  perform set_config('app.org_id', v_org::text, true);

  v_landlord := private.sample_user('sample.landlord@example.com', 'Sample Landlord', p_passwords ->> 'landlord');
  v_tenant_user := private.sample_user('sample.tenant.a@example.com', 'Sample Tenant A', p_passwords ->> 'tenant');
  v_gc_user := private.sample_user('sample.gc@example.com', 'Sample GC', p_passwords ->> 'gc');
  v_sub_user := private.sample_user('sample.sub@example.com', 'Sample Sub', p_passwords ->> 'sub');
  v_inspector_user := private.sample_user('sample.inspector@example.com', 'Sample Inspector', p_passwords ->> 'inspector');
  insert into public.memberships (org_id, user_id, role) values (v_org, v_landlord, 'admin') on conflict (org_id, user_id) do nothing;

  -- Portfolio
  insert into public.properties (org_id, owner, name, type, description, street, city, state, zipcode, beds, baths, square_feet,
    amenities, rate_monthly, images, listing_status)
  values (v_org, v_landlord, 'Sample Lafayette Flats', 'Apartment', 'Sample property for the demo dashboards. Not a real listing.',
    '100 Sample St', 'St. Louis', 'MO', '63104', 2, 1, 950, '["Laundry", "Off-street parking"]', 1450, '[]', 'draft')
  returning id into v_prop1;
  insert into public.properties (org_id, owner, name, type, description, street, city, state, zipcode, beds, baths, square_feet,
    amenities, rate_monthly, images, listing_status)
  values (v_org, v_landlord, 'Sample Tower Grove House', 'House', 'Sample property for the demo dashboards. Not a real listing.',
    '200 Sample St', 'St. Louis', 'MO', '63110', 3, 2, 1600, '["Yard", "Garage"]', 2100, '[]', 'draft')
  returning id into v_prop2;
  insert into public.units (org_id, property_id, name, bedrooms, bathrooms, sqft, market_rent_cents, status)
    values (v_org, v_prop1, 'Unit 1A', 2, 1, 950, 145000, 'occupied') returning id into v_u1;
  insert into public.units (org_id, property_id, name, bedrooms, bathrooms, sqft, market_rent_cents, status)
    values (v_org, v_prop1, 'Unit 1B', 2, 1, 950, 145000, 'occupied') returning id into v_u2;
  insert into public.units (org_id, property_id, name, bedrooms, bathrooms, sqft, market_rent_cents, status)
    values (v_org, v_prop1, 'Unit 2A', 1, 1, 700, 115000, 'turnover') returning id into v_u3;
  insert into public.units (org_id, property_id, name, bedrooms, bathrooms, sqft, market_rent_cents, status)
    values (v_org, v_prop2, 'Main house', 3, 2, 1600, 210000, 'occupied') returning id into v_u4;

  -- Tenants, leases, rent and payments (Tenant A has a login; B and C do not)
  insert into public.tenants (org_id, user_id, first_name, last_name, email, phone)
    values (v_org, v_tenant_user, 'Sample Tenant', 'A', 'sample.tenant.a@example.com', '314-555-0101') returning id into v_ta;
  insert into public.tenants (org_id, first_name, last_name, email, phone)
    values (v_org, 'Sample Tenant', 'B', 'sample.tenant.b@example.com', '314-555-0102') returning id into v_tb;
  insert into public.tenants (org_id, first_name, last_name, email, phone)
    values (v_org, 'Sample Tenant', 'C', 'sample.tenant.c@example.com', '314-555-0103') returning id into v_tc;
  insert into public.memberships (org_id, user_id, role) values (v_org, v_tenant_user, 'tenant') on conflict (org_id, user_id) do nothing;
  insert into public.leases (org_id, unit_id, tenant_id, start_date, end_date, rent_cents, deposit_cents, due_day, late_fee_cents, status)
    values (v_org, v_u1, v_ta, v_month - interval '8 months', v_month + interval '4 months', 145000, 145000, 1, 5000, 'active') returning id into v_la;
  insert into public.leases (org_id, unit_id, tenant_id, start_date, end_date, rent_cents, deposit_cents, due_day, late_fee_cents, status)
    values (v_org, v_u2, v_tb, v_month - interval '3 months', v_month + interval '9 months', 142500, 142500, 1, 5000, 'active') returning id into v_lb;
  insert into public.leases (org_id, unit_id, tenant_id, start_date, end_date, rent_cents, deposit_cents, due_day, late_fee_cents, status)
    values (v_org, v_u4, v_tc, v_month - interval '14 months', v_month + interval '10 months', 210000, 210000, 5, 7500, 'active') returning id into v_lc;
  for i in 0..2 loop
    -- Tenant A and C paid every month; Tenant B owes the current month.
    insert into public.rent_charges (org_id, lease_id, period, due_date, amount_cents)
      values (v_org, v_la, to_char(v_month - make_interval(months => i), 'YYYY-MM'), (v_month - make_interval(months => i))::date, 145000) returning id into v_c;
    insert into public.payments (org_id, charge_id, paid_on, amount_cents, method, reference)
      values (v_org, v_c, (v_month - make_interval(months => i))::date, 145000, 'ach', 'Sample ACH');
    insert into public.rent_charges (org_id, lease_id, period, due_date, amount_cents)
      values (v_org, v_lc, to_char(v_month - make_interval(months => i), 'YYYY-MM'), (v_month - make_interval(months => i))::date + 4, 210000) returning id into v_c;
    insert into public.payments (org_id, charge_id, paid_on, amount_cents, method, reference)
      values (v_org, v_c, (v_month - make_interval(months => i))::date + 3, 210000, 'check', 'Sample check');
    insert into public.rent_charges (org_id, lease_id, period, due_date, amount_cents)
      values (v_org, v_lb, to_char(v_month - make_interval(months => i), 'YYYY-MM'), (v_month - make_interval(months => i))::date, 142500) returning id into v_c;
    if i > 0 then
      insert into public.payments (org_id, charge_id, paid_on, amount_cents, method, reference)
        values (v_org, v_c, (v_month - make_interval(months => i))::date + 2, 142500, 'card', 'Sample card');
    end if;
  end loop;

  -- Maintenance tickets
  insert into public.vendors (org_id, name, category, phone, email)
    values (v_org, 'Sample Handyman Co', 'general', '314-555-0150', 'sample.handyman@example.com') returning id into v_vendor;
  insert into public.work_orders (org_id, unit_id, tenant_id, vendor_id, title, description, priority, status, scheduled_for)
    values (v_org, v_u1, v_ta, v_vendor, 'Sample: kitchen faucet drips', 'Sample ticket: steady drip from the kitchen faucet.', 'normal', 'assigned', now() + interval '2 days')
    returning id into v_wo;
  insert into public.work_order_events (org_id, work_order_id, author_role, author_name, kind, body)
    values (v_org, v_wo, 'renter', 'Sample Tenant A', 'comment', 'Sample: it is worse at night.');
  insert into public.work_orders (org_id, unit_id, tenant_id, title, description, priority, status)
    values (v_org, v_u4, v_tc, 'Sample: furnace filter replacement', 'Sample ticket: seasonal filter change.', 'low', 'open');
  insert into public.work_orders (org_id, unit_id, title, description, priority, status, cost_cents, completed_at)
    values (v_org, v_u3, 'Sample: turnover deep clean', 'Sample ticket: clean after move-out.', 'high', 'completed', 32500, now() - interval '3 days');

  -- Applications and messages
  insert into public.applications (org_id, unit_id, first_name, last_name, email, phone, employer, monthly_income_cents, desired_move_in, status)
    values (v_org, v_u3, 'Sample Applicant', 'D', 'sample.applicant.d@example.com', '314-555-0104', 'Sample Employer LLC', 520000, (now() + interval '30 days')::date, 'screening'),
           (v_org, v_u3, 'Sample Applicant', 'E', 'sample.applicant.e@example.com', null, 'Sample Hospital', 610000, (now() + interval '45 days')::date, 'new');
  insert into public.messages (org_id, sender, recipient, property, name, email, phone, body, read)
    values (v_org, v_tenant_user, v_landlord, v_prop1, 'Sample Tenant A', 'sample.tenant.a@example.com', '314-555-0101',
      'Sample message: can I renew for another 12 months?', false);

  -- Escrow: contractors (GC, two subs, a roofer, an inspector)
  insert into public.contractors (org_id, kind, company_name, contact_name, email, phone, trade, license_number, license_state, coi_expires_on, w9_status, status)
    values (v_org, 'general', 'Sample Gateway Builders', 'Sample GC', 'sample.gc@example.com', '314-555-0110', 'general', 'MO-GC-000123', 'MO', (now() + interval '220 days')::date, 'received', 'invited') returning id into v_gc;
  insert into public.contractors (org_id, kind, parent_id, company_name, contact_name, email, trade, license_number, license_state, coi_expires_on, w9_status, status)
    values (v_org, 'sub', v_gc, 'Sample Arch Electric', 'Sample Sub', 'sample.sub@example.com', 'electrical', 'MO-EL-000456', 'MO', (now() + interval '18 days')::date, 'received', 'invited') returning id into v_elec;
  insert into public.contractors (org_id, kind, parent_id, company_name, contact_name, email, trade, license_number, license_state, coi_expires_on, w9_status, status)
    values (v_org, 'sub', v_gc, 'Sample Riverfront Plumbing', 'Sample Plumber', 'sample.plumber@example.com', 'plumbing', 'MO-PL-000789', 'MO', (now() - interval '9 days')::date, 'received', 'active') returning id into v_plumb;
  insert into public.contractors (org_id, kind, company_name, contact_name, email, phone, trade, license_number, license_state, coi_expires_on, w9_status, status)
    values (v_org, 'general', 'Sample Lafayette Roofing', 'Sample Roofer', 'sample.roofer@example.com', '314-555-0140', 'roofing', 'MO-RF-000321', 'MO', (now() + interval '300 days')::date, 'missing', 'active') returning id into v_roofer;
  insert into public.contractors (org_id, kind, company_name, contact_name, email, trade, coi_expires_on, w9_status, status)
    values (v_org, 'general', 'Sample Show-Me Inspections', 'Sample Inspector', 'sample.inspector@example.com', 'inspection', (now() + interval '400 days')::date, 'received', 'invited') returning id into v_insp;
  perform private.link_contractor_accounts(v_gc_user);
  perform private.link_contractor_accounts(v_sub_user);
  perform private.link_contractor_accounts(v_inspector_user);

  -- 1. Kitchen turnover: $48,500, 10% retainage, per-milestone funding. M1 released, M2 submitted with a split.
  insert into public.escrow_projects (org_id, property_id, unit_id, gc_contractor_id, title, kind, scope, contract_cents, retainage_bps, funding_mode, status, starts_on, target_completion_on, created_by)
    values (v_org, v_prop1, v_u3, v_gc, 'Sample kitchen turnover', 'turnover',
      'Sample scope: replace cabinets and counters, new LVP flooring, add two 20A kitchen circuits, relocate the sink, paint.',
      4850000, 1000, 'per_milestone', 'active', (now() - interval '30 days')::date, (now() + interval '45 days')::date, v_landlord)
    returning id into v_kitchen;
  insert into public.project_members (org_id, project_id, contractor_id, role)
    values (v_org, v_kitchen, v_gc, 'gc'), (v_org, v_kitchen, v_elec, 'sub'), (v_org, v_kitchen, v_plumb, 'sub'), (v_org, v_kitchen, v_insp, 'inspector');
  with ins as (
    insert into public.milestones (org_id, project_id, position, title, description, amount_cents, due_on, requires_photos, requires_inspection, requires_lien_waiver, requires_inspector_approval)
    values (v_org, v_kitchen, 1, 'Mobilization / deposit', 'Permits pulled, cabinets ordered.', 485000, (now() - interval '25 days')::date, false, false, true, false),
           (v_org, v_kitchen, 2, 'Rough-in complete', 'Rough plumbing and the two new circuits in place.', 1455000, (now() - interval '2 days')::date, true, false, true, false),
           (v_org, v_kitchen, 3, 'Inspection passed', 'City rough-in inspection passed; report attached.', 970000, (now() + interval '12 days')::date, true, true, true, true),
           (v_org, v_kitchen, 4, 'Substantial completion', 'Cabinets, counters, flooring and fixtures installed.', 1455000, (now() + interval '32 days')::date, true, false, true, false),
           (v_org, v_kitchen, 5, 'Punch list / final', 'Punch list closed, final inspection, warranties handed over.', 485000, (now() + interval '45 days')::date, true, true, true, false)
    returning id, position)
  select array_agg(id order by position) into k from ins;
  insert into public.escrow_ledger (org_id, project_id, entry_type, debit_account, credit_account, amount_cents, memo, method, created_by)
    values (v_org, v_kitchen, 'funded', 'escrow_clearing', 'owner_funding', 1940000, 'Sample wire #1001 (deposit and rough-in)', 'manual', v_landlord),
           (v_org, v_kitchen, 'held', 'escrow_held', 'escrow_clearing', 1940000, 'Sample wire #1001 (deposit and rough-in)', 'manual', v_landlord);
  insert into public.milestone_submissions (org_id, milestone_id, contractor_id, submitted_by, notes) values (v_org, k[1], v_gc, v_gc_user, 'Sample: permits issued, cabinet order confirmed.') returning id into v_sub;
  insert into public.documents (org_id, owner_user_id, category, title, tags, property_id, project_id, milestone_id, is_sample)
    values (v_org, v_gc_user, 'invoice', 'Sample invoice #1 (mobilization)', '["escrow","evidence","invoice"]', v_prop1, v_kitchen, k[1], true) returning id into v_doc;
  insert into public.milestone_evidence (org_id, submission_id, kind, label, url, document_id, uploaded_by)
    values (v_org, v_sub, 'invoice', 'Sample invoice #1', 'https://example.com/sample-invoices/1.pdf', v_doc, v_gc_user);
  update public.milestone_submissions set status = 'approved', decided_by = v_landlord, decided_at = now() where id = v_sub;
  update public.milestones set status = 'approved', approved_by = v_landlord where id = k[1];
  insert into public.documents (org_id, owner_user_id, category, title, tags, property_id, project_id, milestone_id, is_sample)
    values (v_org, v_gc_user, 'lien_waiver', 'Sample conditional lien waiver (progress): Sample Gateway Builders, $4,365', '["escrow","lien-waiver","conditional"]', v_prop1, v_kitchen, k[1], true) returning id into v_doc;
  insert into public.lien_waivers (org_id, project_id, milestone_id, contractor_id, kind, scope, through_amount_cents, signed_on, document_id, recorded_by)
    values (v_org, v_kitchen, k[1], v_gc, 'conditional', 'progress', 436500, (now() - interval '24 days')::date, v_doc, v_landlord);
  insert into public.escrow_ledger (org_id, project_id, milestone_id, contractor_id, entry_type, debit_account, credit_account, amount_cents, memo, method, idempotency_key, created_by)
    values (v_org, v_kitchen, k[1], v_gc, 'retained', 'retainage_held', 'escrow_held', 48500, 'Retainage on Mobilization / deposit', 'manual', 'sample-retain-' || k[1], v_landlord);
  insert into public.escrow_ledger (org_id, project_id, milestone_id, contractor_id, entry_type, debit_account, credit_account, amount_cents, memo, method, idempotency_key, created_by)
    values (v_org, v_kitchen, k[1], v_gc, 'released', 'contractor_payout', 'escrow_held', 436500, 'Mobilization / deposit', 'manual', 'sample-release-' || k[1] || '-' || v_gc, v_landlord);
  update public.milestones set status = 'released' where id = k[1];
  insert into public.documents (org_id, owner_user_id, category, title, tags, property_id, project_id, milestone_id, is_sample)
    values (v_org, v_gc_user, 'lien_waiver', 'Sample unconditional lien waiver (progress): Sample Gateway Builders, $4,365', '["escrow","lien-waiver","unconditional"]', v_prop1, v_kitchen, k[1], true) returning id into v_doc;
  insert into public.lien_waivers (org_id, project_id, milestone_id, contractor_id, kind, scope, through_amount_cents, signed_on, document_id, recorded_by)
    values (v_org, v_kitchen, k[1], v_gc, 'unconditional', 'progress', 436500, (now() - interval '20 days')::date, v_doc, v_landlord);
  insert into public.milestone_splits (org_id, milestone_id, contractor_id, amount_cents) values (v_org, k[2], v_elec, 400000);
  insert into public.milestone_submissions (org_id, milestone_id, contractor_id, submitted_by, notes)
    values (v_org, k[2], v_gc, v_gc_user, 'Sample: rough plumbing and electrical complete; ready for review.') returning id into v_sub;
  for i in 1..3 loop
    insert into public.documents (org_id, owner_user_id, category, title, tags, property_id, project_id, milestone_id, is_sample)
      values (v_org, v_gc_user, 'other', 'Rough-in complete: Sample photo ' || i, '["escrow","evidence","photo"]', v_prop1, v_kitchen, k[2], true) returning id into v_doc;
    insert into public.milestone_evidence (org_id, submission_id, kind, label, url, document_id, uploaded_by)
      values (v_org, v_sub, 'photo', 'Sample photo ' || i, 'https://example.com/sample-photos/' || i || '.jpg', v_doc, v_gc_user);
  end loop;

  -- 2. Roof replacement: $22,000, 5% retainage, fully funded; M1 released, M2 in dispute, a change order proposed.
  insert into public.escrow_projects (org_id, property_id, gc_contractor_id, title, kind, scope, contract_cents, retainage_bps, funding_mode, status, starts_on, target_completion_on, created_by)
    values (v_org, v_prop2, v_roofer, 'Sample roof replacement', 'capex',
      'Sample scope: tear off two layers, replace damaged decking as found, ice and water shield, architectural shingles.',
      2200000, 500, 'full', 'active', (now() - interval '20 days')::date, (now() + interval '10 days')::date, v_landlord)
    returning id into v_roof;
  insert into public.project_members (org_id, project_id, contractor_id, role) values (v_org, v_roof, v_roofer, 'gc');
  with ins as (
    insert into public.milestones (org_id, project_id, position, title, amount_cents, due_on)
    values (v_org, v_roof, 1, 'Tear-off and dry-in', 880000, (now() - interval '12 days')::date),
           (v_org, v_roof, 2, 'Shingles and flashing', 1100000, (now() - interval '1 day')::date),
           (v_org, v_roof, 3, 'Final clean-up and warranty', 220000, (now() + interval '10 days')::date)
    returning id, position)
  select array_agg(id order by position) into r from ins;
  insert into public.escrow_ledger (org_id, project_id, entry_type, debit_account, credit_account, amount_cents, memo, method, created_by)
    values (v_org, v_roof, 'funded', 'escrow_clearing', 'owner_funding', 2200000, 'Sample wire #2001 (full contract)', 'manual', v_landlord),
           (v_org, v_roof, 'held', 'escrow_held', 'escrow_clearing', 2200000, 'Sample wire #2001 (full contract)', 'manual', v_landlord);
  insert into public.milestone_submissions (org_id, milestone_id, contractor_id, notes) values (v_org, r[1], v_roofer, 'Sample: tear-off done, dried in before the rain.') returning id into v_sub;
  update public.milestone_submissions set status = 'approved', decided_by = v_landlord, decided_at = now() where id = v_sub;
  update public.milestones set status = 'approved', approved_by = v_landlord where id = r[1];
  insert into public.lien_waivers (org_id, project_id, milestone_id, contractor_id, kind, scope, through_amount_cents, signed_on, recorded_by)
    values (v_org, v_roof, r[1], v_roofer, 'conditional', 'progress', 836000, (now() - interval '11 days')::date, v_landlord);
  insert into public.escrow_ledger (org_id, project_id, milestone_id, contractor_id, entry_type, debit_account, credit_account, amount_cents, memo, method, idempotency_key, created_by)
    values (v_org, v_roof, r[1], v_roofer, 'retained', 'retainage_held', 'escrow_held', 44000, 'Retainage on Tear-off and dry-in', 'manual', 'sample-retain-' || r[1], v_landlord);
  insert into public.escrow_ledger (org_id, project_id, milestone_id, contractor_id, entry_type, debit_account, credit_account, amount_cents, memo, method, idempotency_key, created_by)
    values (v_org, v_roof, r[1], v_roofer, 'released', 'contractor_payout', 'escrow_held', 836000, 'Tear-off and dry-in', 'manual', 'sample-release-' || r[1] || '-' || v_roofer, v_landlord);
  update public.milestones set status = 'released' where id = r[1];
  insert into public.milestone_submissions (org_id, milestone_id, contractor_id, notes) values (v_org, r[2], v_roofer, 'Sample: shingles installed.');
  insert into public.disputes (org_id, project_id, milestone_id, opened_by, opened_by_role, reason)
    values (v_org, v_roof, r[2], v_landlord, 'landlord', 'Sample dispute: step flashing at the chimney is missing and there is a leak stain in the attic.')
    returning id into v_dispute;
  insert into public.dispute_messages (org_id, dispute_id, author, author_role, body)
    values (v_org, v_dispute, v_landlord, 'landlord', 'Sample dispute: step flashing at the chimney is missing and there is a leak stain in the attic.'),
           (v_org, v_dispute, null, 'contractor', 'Sample reply: we will reflash the chimney Thursday and send photos.');
  update public.milestones set status = 'disputed' where id = r[2];
  insert into public.change_orders (org_id, project_id, milestone_id, title, reason, amount_delta_cents, days_delta, status, requested_by_contractor_id)
    values (v_org, v_roof, r[2], 'Replace 6 sheets of rotted decking', 'Sample change order: found during tear-off; $190 per sheet installed.', 114000, 1, 'proposed', v_roofer);

  -- 3. Draft repaint: milestones set, no GC chosen yet.
  insert into public.escrow_projects (org_id, property_id, title, kind, scope, contract_cents, retainage_bps, funding_mode, status, starts_on, target_completion_on, created_by)
    values (v_org, v_prop1, 'Sample hallway repaint', 'repair', 'Sample scope: patch and repaint common hallways and stairwell.',
      680000, 1000, 'per_milestone', 'draft', (now() + interval '20 days')::date, (now() + interval '35 days')::date, v_landlord)
    returning id into v_paint;
  insert into public.milestones (org_id, project_id, position, title, amount_cents, due_on)
    values (v_org, v_paint, 1, 'Prep and prime', 340000, (now() + interval '25 days')::date),
           (v_org, v_paint, 2, 'Finish coats and touch-up', 340000, (now() + interval '35 days')::date);

  return v_org;
end;
$$;

-- Removes the sample organization and everything in it, plus the @example.com demo logins that belong
-- only to it. Refuses to touch an organization that is not flagged is_sample.
create or replace function private.purge_sample_data()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid;
  v_users uuid[];
  v_ledger int;
begin
  select id into v_org from public.organizations where is_sample order by (slug = 'timeless-carat-sample') desc limit 1;
  if v_org is null then return jsonb_build_object('purged', false, 'reason', 'no sample organization'); end if;
  select coalesce(array_agg(m.user_id), '{}') into v_users from public.memberships m
  join auth.users u on u.id = m.user_id
  where m.org_id = v_org and u.email like 'sample.%@example.com'
    and not exists (select 1 from public.memberships x where x.user_id = m.user_id and x.org_id <> v_org);
  select count(*) into v_ledger from public.escrow_ledger where org_id = v_org;
  perform set_config('app.purge_sample', 'on', true);
  -- Demo mode's cleanup knows its extra tables (reviews, workflows, property data, payment attempts...).
  if to_regprocedure('private.delete_sample_org_rows(uuid)') is not null then
    execute 'select private.delete_sample_org_rows($1)' using v_org;
  end if;
  delete from public.escrow_ledger where org_id = v_org;
  perform set_config('app.purge_sample', 'off', true);
  delete from public.lien_waivers where org_id = v_org;
  delete from public.milestone_submissions where org_id = v_org;
  delete from public.milestone_splits where org_id = v_org;
  delete from public.change_orders where org_id = v_org;
  delete from public.disputes where org_id = v_org;
  delete from public.documents where org_id = v_org;
  delete from public.milestones where org_id = v_org;
  delete from public.project_members where org_id = v_org;
  delete from public.escrow_projects where org_id = v_org;
  update public.contractors set parent_id = null where org_id = v_org;
  delete from public.contractors where org_id = v_org;
  delete from public.organizations where id = v_org;
  delete from public.profiles where id = any (v_users);
  delete from auth.users where id = any (v_users);
  return jsonb_build_object('purged', true, 'organization', v_org, 'ledger_rows', v_ledger, 'demo_users', coalesce(array_length(v_users, 1), 0));
end;
$$;

revoke all on function private.sample_user(text, text, text), private.seed_sample_data(jsonb), private.purge_sample_data()
  from public, anon, authenticated;
grant execute on function private.seed_sample_data(jsonb), private.purge_sample_data() to service_role;
