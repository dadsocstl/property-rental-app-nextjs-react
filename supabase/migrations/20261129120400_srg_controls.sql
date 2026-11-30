-- Further DISA Database SRG / PostgreSQL STIG controls that are enforceable inside the database.
-- (Controls that only the Supabase dashboard can set are listed in docs/DATABASE_SRG_COMPLIANCE.md.)

-------------------------------------------------------------------------------
-- Column encryption for verification results (SRG-APP-000231 / PGS-00-000600: protect data at rest)
-- Key lives in Supabase Vault (encrypted at rest with Vault's root key, never in a table or in code).
-------------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'pii_encryption_key') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'base64'), 'pii_encryption_key',
      'Symmetric key for private.applicant_checks.result_enc');
  end if;
end $$;

create or replace function private.pii_key()
returns text language sql stable security definer set search_path = '' as $$
  select d.decrypted_secret from vault.decrypted_secrets d where d.name = 'pii_encryption_key'
$$;

create or replace function private.save_applicant_check(p_profile uuid, p_kind text, p_status text, p_result jsonb)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_id bigint;
begin
  insert into private.applicant_checks (profile_id, kind, status, result_enc)
  values (p_profile, p_kind, left(p_status, 40),
          extensions.pgp_sym_encrypt(p_result::text, private.pii_key(), 'cipher-algo=aes256'))
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function private.applicant_checks_for(p_profile uuid, p_window interval)
returns table (kind text, status text, result jsonb, checked_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select c.kind, c.status, extensions.pgp_sym_decrypt(c.result_enc, private.pii_key())::jsonb, c.checked_at
  from private.applicant_checks c
  where c.profile_id = p_profile and c.checked_at > now() - p_window
$$;

-------------------------------------------------------------------------------
-- Input validation (SRG-APP-000251: check validity of inputs) - length and format limits on free text.
-------------------------------------------------------------------------------
alter table public.profiles
  add constraint profiles_email_format check (email = '' or email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  add constraint profiles_image_length check (image is null or char_length(image) <= 2048);

alter table public.properties
  add constraint properties_text_limits check (
    char_length(name) between 1 and 200 and char_length(type) between 1 and 60
    and (description is null or char_length(description) <= 10000)
    and (street is null or char_length(street) <= 200) and (city is null or char_length(city) <= 100)
    and (state is null or char_length(state) <= 60) and (zipcode is null or char_length(zipcode) <= 20)
    and (seller_name is null or char_length(seller_name) <= 200)
    and (seller_email is null or char_length(seller_email) <= 320)
    and (seller_phone is null or char_length(seller_phone) <= 40)
  ),
  add constraint properties_json_shapes check (jsonb_typeof(amenities) = 'array' and jsonb_typeof(images) = 'array'
    and jsonb_array_length(images) <= 20),
  add constraint properties_rates_positive check (
    coalesce(rate_nightly, 0) >= 0 and coalesce(rate_weekly, 0) >= 0 and coalesce(rate_monthly, 0) >= 0
  );

alter table public.messages
  add constraint messages_text_limits check (
    char_length(name) <= 200 and char_length(email) <= 320 and (phone is null or char_length(phone) <= 40)
    and (body is null or char_length(body) <= 5000)
  ),
  add constraint messages_not_to_self check (sender <> recipient);

alter table public.units add constraint units_text_limits check (
  char_length(name) between 1 and 100 and (notes is null or char_length(notes) <= 5000));

alter table public.tenants add constraint tenants_text_limits check (
  char_length(first_name) between 1 and 100 and char_length(last_name) between 1 and 100
  and (email is null or (char_length(email) <= 320 and email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'))
  and (phone is null or char_length(phone) <= 40)
  and (emergency_contact is null or char_length(emergency_contact) <= 300)
  and (employer is null or char_length(employer) <= 200) and (notes is null or char_length(notes) <= 5000));

alter table public.leases add constraint leases_text_limits check (notes is null or char_length(notes) <= 5000);
alter table public.rent_charges add constraint rent_charges_text_limits check (notes is null or char_length(notes) <= 2000);
alter table public.payments add constraint payments_text_limits check (reference is null or char_length(reference) <= 200);
alter table public.vendors add constraint vendors_text_limits check (
  char_length(name) between 1 and 200 and (phone is null or char_length(phone) <= 40)
  and (email is null or char_length(email) <= 320));
alter table public.work_orders add constraint work_orders_text_limits check (
  char_length(title) between 1 and 200 and (description is null or char_length(description) <= 5000));
alter table public.work_order_events add constraint work_order_events_text_limits check (
  char_length(kind) <= 40 and (author_name is null or char_length(author_name) <= 200)
  and (body is null or char_length(body) <= 5000));
alter table public.applications add constraint applications_text_limits check (
  char_length(first_name) between 1 and 100 and char_length(last_name) between 1 and 100
  and (email is null or (char_length(email) <= 320 and email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'))
  and (phone is null or char_length(phone) <= 40) and (employer is null or char_length(employer) <= 200)
  and (notes is null or char_length(notes) <= 5000) and (decision_note is null or char_length(decision_note) <= 2000)
  and char_length(idv_status) <= 40 and char_length(income_status) <= 40);
alter table public.crm_leads add constraint crm_leads_text_limits check (
  char_length(first_name) between 1 and 100 and char_length(last_name) between 1 and 100
  and (email is null or char_length(email) <= 320) and (phone is null or char_length(phone) <= 40)
  and char_length(source) <= 60 and (notes is null or char_length(notes) <= 5000)
  and char_length(verification_status) <= 40);
alter table public.crm_activities add constraint crm_activities_text_limits check (
  char_length(kind) <= 40 and (body is null or char_length(body) <= 5000));
alter table public.notifications add constraint notifications_text_limits check (
  char_length(kind) <= 40 and char_length(title) <= 200 and (body is null or char_length(body) <= 2000)
  and (link is null or (char_length(link) <= 500 and link like '/%')));
alter table public.memberships add constraint memberships_property_ids_limit check (cardinality(property_ids) <= 500);

-------------------------------------------------------------------------------
-- Failed / denied access (SRG-APP-000495, -000503: audit unsuccessful attempts)
-- Postgres rolls back anything written inside a statement that fails, so the app server records the denial
-- afterwards, in its own transaction, through this function (service role only).
-------------------------------------------------------------------------------
create or replace function private.log_denied(p_actor uuid, p_org uuid, p_resource text, p_detail jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.audit_log (org_id, actor, db_role, action, table_name, detail)
  values (p_org, p_actor, 'authenticated', 'DENIED', left(coalesce(p_resource, 'unknown'), 120), coalesce(p_detail, '{}'::jsonb));
end;
$$;

-------------------------------------------------------------------------------
-- Retention (SRG-APP-000515 / data minimization): one function, run daily by pg_cron when available.
-------------------------------------------------------------------------------
create table private.retention_policy (
  name text primary key,
  keep interval not null check (keep >= interval '1 day')
);
insert into private.retention_policy (name, keep) values
  ('audit_log', interval '1 year'),          -- SRG minimum: one year online (export to archive first if longer is required)
  ('rate_limits', interval '1 day'),
  ('stripe_events', interval '90 days'),
  ('notifications_read', interval '180 days'),
  ('applicant_checks', interval '1 year'),
  ('payment_attempts_closed', interval '2 years'),
  ('plaid_items_removed', interval '30 days');
alter table private.retention_policy enable row level security;

create or replace function private.keep(p_name text)
returns interval language sql stable security definer set search_path = '' as $$
  select keep from private.retention_policy where name = p_name
$$;

create or replace function private.purge_expired()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v jsonb := '{}'::jsonb;
  n integer;
  r record;
begin
  delete from public.audit_log where occurred_at < now() - private.keep('audit_log');
  get diagnostics n = row_count; v := v || jsonb_build_object('audit_log', n);
  delete from private.rate_limits where window_start < now() - private.keep('rate_limits');
  get diagnostics n = row_count; v := v || jsonb_build_object('rate_limits', n);
  delete from private.stripe_events where received_at < now() - private.keep('stripe_events');
  get diagnostics n = row_count; v := v || jsonb_build_object('stripe_events', n);
  delete from public.notifications where read_at is not null and read_at < now() - private.keep('notifications_read');
  get diagnostics n = row_count; v := v || jsonb_build_object('notifications', n);
  delete from private.applicant_checks where checked_at < now() - private.keep('applicant_checks');
  get diagnostics n = row_count; v := v || jsonb_build_object('applicant_checks', n);
  delete from public.payment_attempts where status in ('failed', 'expired', 'succeeded')
    and updated_at < now() - private.keep('payment_attempts_closed');
  get diagnostics n = row_count; v := v || jsonb_build_object('payment_attempts', n);
  for r in select id, access_token_secret_id from private.plaid_items
           where removed_at is not null and removed_at < now() - private.keep('plaid_items_removed') loop
    delete from vault.secrets where id = r.access_token_secret_id;
    delete from private.plaid_items where id = r.id;
  end loop;
  insert into public.audit_log (db_role, action, table_name, detail)
  values (coalesce(nullif(current_setting('role', true), 'none'), session_user), 'PURGE', 'retention', v);
  return v;
end;
$$;

-- Audit records are append-only; only the retention job (running as the owner) may remove expired ones.
create or replace function private.audit_log_immutable()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    raise exception 'Audit records cannot be changed' using errcode = '42501';
  end if;
  if old.occurred_at >= now() - private.keep('audit_log') then
    raise exception 'Audit records cannot be deleted before their retention period ends' using errcode = '42501';
  end if;
  return old;
end;
$$;
create trigger audit_log_immutable before update or delete on public.audit_log
  for each row execute function private.audit_log_immutable();
create or replace function private.audit_log_no_truncate()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'Audit records cannot be truncated' using errcode = '42501';
end;
$$;
create trigger audit_log_no_truncate before truncate on public.audit_log
  for each statement execute function private.audit_log_no_truncate();

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('purge-expired-data', '17 8 * * *', 'select private.purge_expired()');
  end if;
exception when others then
  raise notice 'pg_cron not scheduled (%); run select private.purge_expired() daily another way', sqlerrm;
end $$;

-------------------------------------------------------------------------------
-- Session and connection limits (SRG-APP-000295, -000001)
-------------------------------------------------------------------------------
alter role service_role set statement_timeout = '15s';
alter role service_role set idle_in_transaction_session_timeout = '60s';
alter role anon set idle_in_transaction_session_timeout = '10s';
do $$
begin
  -- Cap logins through the API gateway role; Supabase may manage this role, so failure is reported, not fatal.
  execute 'alter role authenticator connection limit 60';
exception when others then
  raise notice 'authenticator connection limit not set: %', sqlerrm;
end $$;

-------------------------------------------------------------------------------
-- Least privilege: no PUBLIC execute on any function in our schemas; only the service role may run the
-- server-side helpers above.
-------------------------------------------------------------------------------
revoke all on all functions in schema private from public, anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;
grant execute on function private.current_org_id(), private.org_role(), private.is_org_admin(), private.is_org_manager(),
  private.managed_property_ids(), private.managed_unit_ids(), private.my_tenant_ids(), private.my_unit_ids(),
  private.my_charge_ids(), private.my_work_order_ids(), private.managed_tenant_ids(), private.log_access(text, jsonb),
  private.keep(text)
  to authenticated;
grant execute on all functions in schema private to service_role;
revoke all on private.retention_policy from anon, authenticated;
