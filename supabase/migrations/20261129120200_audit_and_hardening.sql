-- SRG/STIG-oriented hardening: audit trail, Vault-backed secrets, session limits, least privilege.
-- See docs/DATABASE_SRG_COMPLIANCE.md for the control mapping.

-------------------------------------------------------------------------------
-- Audit trail (append-only)
-------------------------------------------------------------------------------
create table public.audit_log (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  org_id uuid,
  actor uuid,                      -- auth.uid() of the person, null for server/system work
  db_role text not null,           -- database role the statement ran as (authenticated, service_role, ...)
  action text not null,            -- INSERT | UPDATE | DELETE | ACCESS
  table_name text not null,        -- schema.table, or assistant:<tool> for AI assistant tool calls
  row_id text,
  changed_columns text[],          -- column names only; values are not copied into the log
  detail jsonb
);
create index audit_log_org_time_idx on public.audit_log (org_id, occurred_at desc);
create index audit_log_actor_idx on public.audit_log (actor, occurred_at desc);
create index audit_log_table_idx on public.audit_log (table_name, occurred_at desc);

alter table public.audit_log enable row level security;
create policy "audit_log: org admins read" on public.audit_log for select to authenticated
  using (org_id = (select private.current_org_id()) and (select private.is_org_admin()));
-- Nobody, including the service role, may change or remove audit records through the API.
revoke all on public.audit_log from anon, authenticated, service_role;
grant select on public.audit_log to authenticated, service_role;

create or replace function private.audit_row()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_new jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_old jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  v_row jsonb := coalesce(v_new, v_old);
  v_changed text[];
begin
  if tg_op = 'UPDATE' then
    select array_agg(n.key order by n.key) into v_changed
    from jsonb_each(v_new) n
    where n.key <> 'updated_at' and n.value is distinct from v_old -> n.key;
    if v_changed is null then return null; end if;
  end if;
  insert into public.audit_log (org_id, actor, db_role, action, table_name, row_id, changed_columns)
  values (
    coalesce(nullif(v_row ->> 'org_id', '')::uuid, case when tg_table_name = 'organizations' then (v_row ->> 'id')::uuid end),
    auth.uid(),
    coalesce(nullif(current_setting('role', true), 'none'), session_user),
    tg_op,
    tg_table_schema || '.' || tg_table_name,
    coalesce(v_row ->> 'id', v_row ->> 'user_id', v_row ->> 'item_id'),
    v_changed
  );
  return null;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['profiles', 'organizations', 'memberships', 'properties', 'tenants', 'leases', 'rent_charges',
    'payments', 'payment_attempts', 'vendors', 'work_orders', 'applications', 'crm_leads']
  loop
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function private.audit_row()',
      t || '_zz_audit', t);
  end loop;
  foreach t in array array['plaid_items', 'applicant_checks']
  loop
    execute format('create trigger %I after insert or update or delete on private.%I for each row execute function private.audit_row()',
      t || '_zz_audit', t);
  end loop;
end $$;

-- Read access by the AI assistant's tools (and other sensitive reads) is logged explicitly by the server,
-- as the signed-in user, through this function.
create or replace function private.log_access(p_resource text, p_detail jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  insert into public.audit_log (org_id, actor, db_role, action, table_name, detail)
  values (private.current_org_id(), auth.uid(), coalesce(nullif(current_setting('role', true), 'none'), session_user),
          'ACCESS', left(p_resource, 120), coalesce(p_detail, '{}'::jsonb));
end;
$$;
revoke all on function private.log_access(text, jsonb) from public, anon;
grant execute on function private.log_access(text, jsonb) to authenticated, service_role;

-------------------------------------------------------------------------------
-- Secrets: Plaid access tokens live in Supabase Vault (encrypted at rest by Vault), already sealed by the app
-- with AES-256-GCM under a key kept outside the database. Only the service role can call these.
-------------------------------------------------------------------------------
create or replace function private.store_plaid_token(p_item_id text, p_sealed text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  select s.id into v_id from vault.secrets s where s.name = 'plaid_item:' || p_item_id;
  if v_id is null then
    v_id := vault.create_secret(p_sealed, 'plaid_item:' || p_item_id, 'Plaid access token (sealed by the app)');
  else
    perform vault.update_secret(v_id, p_sealed);
  end if;
  return v_id;
end;
$$;

create or replace function private.read_plaid_token(p_secret_id uuid)
returns text language sql stable security definer set search_path = '' as $$
  select d.decrypted_secret from vault.decrypted_secrets d where d.id = p_secret_id
$$;

create or replace function private.forget_plaid_token(p_secret_id uuid)
returns void language sql security definer set search_path = '' as $$
  delete from vault.secrets where id = p_secret_id
$$;

revoke all on function private.store_plaid_token(text, text), private.read_plaid_token(uuid), private.forget_plaid_token(uuid)
  from public, anon, authenticated;
grant execute on function private.store_plaid_token(text, text), private.read_plaid_token(uuid), private.forget_plaid_token(uuid)
  to service_role;

-------------------------------------------------------------------------------
-- Session limits for API roles (apply to PostgREST logins; the app server also sets them per transaction).
-------------------------------------------------------------------------------
alter role anon set statement_timeout = '3s';
alter role authenticated set statement_timeout = '8s';
alter role authenticated set idle_in_transaction_session_timeout = '30s';

-------------------------------------------------------------------------------
-- pgaudit: statement-level audit of DDL and role/privilege changes into the Postgres logs.
-------------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pgaudit') then
    create extension if not exists pgaudit with schema extensions;
    execute 'alter role postgres set pgaudit.log = ''ddl, role''';
    execute 'alter role service_role set pgaudit.log = ''ddl, role, write''';
  end if;
exception when insufficient_privilege then
  raise notice 'pgaudit settings need to be applied by the project owner: %', sqlerrm;
end $$;

-------------------------------------------------------------------------------
-- Least privilege clean-up
-------------------------------------------------------------------------------
revoke all on all functions in schema private from public, anon;
grant execute on function private.current_org_id(), private.org_role(), private.is_org_admin(), private.is_org_manager(),
  private.managed_property_ids(), private.managed_unit_ids(), private.my_tenant_ids(), private.my_unit_ids(),
  private.my_charge_ids(), private.my_work_order_ids(), private.managed_tenant_ids(), private.log_access(text, jsonb)
  to authenticated;
revoke execute on function private.link_tenant_accounts(uuid), private.email_confirmed(uuid, text),
  private.rate_limit_hit(text, integer, integer), private.store_plaid_token(text, text), private.read_plaid_token(uuid),
  private.forget_plaid_token(uuid)
  from authenticated;
