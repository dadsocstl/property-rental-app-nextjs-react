-- SRG follow-ups: FORCE RLS, a read-only auditor, Auth events in the audit trail, field encryption of PII.

-------------------------------------------------------------------------------
-- FORCE ROW LEVEL SECURITY: the table owner is bound by policies too. Supabase's postgres role has
-- BYPASSRLS, so the security-definer helpers and triggers (owned by postgres) keep working; any other owner
-- or future role without BYPASSRLS cannot read around the policies.
-------------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['profiles', 'organizations', 'memberships', 'properties', 'bookmarks', 'messages', 'units',
    'tenants', 'leases', 'rent_charges', 'payments', 'payment_attempts', 'vendors', 'work_orders', 'work_order_events',
    'applications', 'crm_leads', 'crm_activities', 'notifications', 'audit_log']
  loop
    execute format('alter table public.%I force row level security', t);
  end loop;
  foreach t in array array['plaid_items', 'applicant_checks', 'stripe_events', 'rate_limits', 'retention_policy']
  loop
    execute format('alter table private.%I force row level security', t);
  end loop;
end $$;

-------------------------------------------------------------------------------
-- Read-only auditors
--   * membership role 'auditor': a person who may read their organization's audit log and nothing else;
--   * database role audit_reader (NOLOGIN): grant it to a dedicated login for compliance tooling; it can
--     read the whole audit log and nothing else, and cannot change it.
-------------------------------------------------------------------------------
drop policy "audit_log: org admins read" on public.audit_log;
create policy "audit_log: org admins and auditors read" on public.audit_log for select to authenticated
  using (org_id = (select private.current_org_id()) and (select private.org_role()) in ('admin', 'auditor'));

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'audit_reader') then
    create role audit_reader nologin noinherit;
  end if;
end $$;
grant usage on schema public to audit_reader;
grant select on public.audit_log to audit_reader;
create policy "audit_log: audit_reader reads all" on public.audit_log for select to audit_reader using (true);

-------------------------------------------------------------------------------
-- Supabase Auth events (sign-ins, sign-ups, logouts, password and MFA changes) copied into audit_log.
-- auth.audit_log_entries belongs to the Auth service, so instead of a trigger on it a job copies new
-- entries every minute (watermarked, idempotent). Failed sign-ins are not written there by Supabase Auth;
-- the app reports them through /api/audit/auth-failure (see private.log_auth_failure).
-------------------------------------------------------------------------------
create table private.auth_audit_cursor (
  id boolean primary key default true check (id),
  last_created_at timestamptz not null default '-infinity'
);
insert into private.auth_audit_cursor default values;
alter table private.auth_audit_cursor enable row level security;
alter table private.auth_audit_cursor force row level security;

create or replace function private.sync_auth_events()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_from timestamptz;
  v_to timestamptz;
  v_count integer := 0;
begin
  if to_regclass('auth.audit_log_entries') is null then
    return 0;
  end if;
  select last_created_at into v_from from private.auth_audit_cursor for update;
  execute $q$
    with batch as (
      select e.created_at, e.ip_address, e.payload from auth.audit_log_entries e
      where e.created_at > $1 order by e.created_at limit 5000
    ), ins as (
      insert into public.audit_log (occurred_at, actor, db_role, action, table_name, row_id, detail)
      select b.created_at,
             nullif(coalesce(b.payload ->> 'actor_id', ''), '')::uuid,
             'supabase_auth',
             'AUTH',
             'auth:' || coalesce(b.payload ->> 'action', 'unknown'),
             b.payload ->> 'actor_id',
             jsonb_strip_nulls(jsonb_build_object('ip', nullif(b.ip_address, ''), 'provider', b.payload -> 'traits' ->> 'provider'))
      from batch b
      returning occurred_at
    )
    select count(*), max(occurred_at) from ins
  $q$ into v_count, v_to using v_from;
  if v_to is not null then
    update private.auth_audit_cursor set last_created_at = v_to;
  end if;
  return v_count;
end;
$$;

create or replace function private.log_auth_failure(p_email_hash text, p_reason text, p_ip text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.audit_log (db_role, action, table_name, detail)
  values ('app', 'AUTH_FAILED', 'auth:sign_in',
          jsonb_build_object('email_sha256', left(p_email_hash, 64), 'reason', left(p_reason, 80), 'ip', left(p_ip, 64)));
end;
$$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('sync-auth-events', '* * * * *', 'select private.sync_auth_events()');
  end if;
exception when others then
  raise notice 'sync-auth-events not scheduled: %', sqlerrm;
end $$;

-------------------------------------------------------------------------------
-- Field-level encryption of tenant PII and verification details (pgcrypto, key in Vault).
-- Encrypted on write by trigger; values are stored as 'pgp:t:<base64>' (text) or "pgp:j:<base64>" (jsonb)
-- and decrypted by the app server only for rows the caller can already see under RLS.
-------------------------------------------------------------------------------
create or replace function private.encrypt_pii(p_plain text, p_kind text)
returns text language sql stable security definer set search_path = '' as $$
  select 'pgp:' || p_kind || ':' || encode(extensions.pgp_sym_encrypt(p_plain, private.pii_key(), 'cipher-algo=aes256'), 'base64')
$$;

create or replace function private.decrypt_pii(p_values text[])
returns text[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(
    case when v like 'pgp:_:%' then extensions.pgp_sym_decrypt(decode(substr(v, 7), 'base64'), private.pii_key()) else v end
    order by ord), '{}')
  from unnest(p_values) with ordinality as x(v, ord)
$$;

create or replace function private.encrypt_pii_fields()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v jsonb := to_jsonb(new);
  v_text text;
begin
  if tg_table_name = 'tenants' then
    v_text := v ->> 'emergency_contact';
    if v_text is not null and v_text not like 'pgp:t:%' then
      if char_length(v_text) > 300 then raise exception 'Emergency contact is too long' using errcode = '23514'; end if;
      new.emergency_contact := private.encrypt_pii(v_text, 't');
    end if;
  elsif tg_table_name = 'applications' then
    if new.idv_json is not null and not (jsonb_typeof(new.idv_json) = 'string' and new.idv_json #>> '{}' like 'pgp:j:%') then
      new.idv_json := to_jsonb(private.encrypt_pii(new.idv_json::text, 'j'));
    end if;
    if new.income_json is not null and not (jsonb_typeof(new.income_json) = 'string' and new.income_json #>> '{}' like 'pgp:j:%') then
      new.income_json := to_jsonb(private.encrypt_pii(new.income_json::text, 'j'));
    end if;
  elsif tg_table_name = 'crm_leads' then
    if new.verification_json is not null and not (jsonb_typeof(new.verification_json) = 'string' and new.verification_json #>> '{}' like 'pgp:j:%') then
      new.verification_json := to_jsonb(private.encrypt_pii(new.verification_json::text, 'j'));
    end if;
  end if;
  return new;
end;
$$;

alter table public.tenants drop constraint tenants_text_limits;
alter table public.tenants add constraint tenants_text_limits check (
  char_length(first_name) between 1 and 100 and char_length(last_name) between 1 and 100
  and (email is null or (char_length(email) <= 320 and email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'))
  and (phone is null or char_length(phone) <= 40)
  and (emergency_contact is null or char_length(emergency_contact) <= 2000)
  and (employer is null or char_length(employer) <= 200) and (notes is null or char_length(notes) <= 5000));

create trigger tenants_05_encrypt before insert or update on public.tenants
  for each row execute function private.encrypt_pii_fields();
create trigger applications_05_encrypt before insert or update on public.applications
  for each row execute function private.encrypt_pii_fields();
create trigger crm_leads_05_encrypt before insert or update on public.crm_leads
  for each row execute function private.encrypt_pii_fields();

-------------------------------------------------------------------------------
-- Grants for the new functions (no PUBLIC execute).
-------------------------------------------------------------------------------
revoke all on function private.sync_auth_events(), private.log_auth_failure(text, text, text),
  private.encrypt_pii(text, text), private.decrypt_pii(text[]), private.encrypt_pii_fields()
  from public, anon, authenticated;
grant execute on function private.decrypt_pii(text[]) to authenticated;
grant execute on all functions in schema private to service_role;
