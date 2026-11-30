-- Keep pgaudit's event-trigger functions out of the API-exposed public schema (Supabase lint 0014/0028).
-- Fresh installs already create it in extensions (see *_audit_and_hardening.sql); this moves an existing one.
do $$
begin
  if exists (select 1 from pg_extension e join pg_namespace n on n.oid = e.extnamespace where e.extname = 'pgaudit' and n.nspname = 'public') then
    drop extension pgaudit;
    create extension pgaudit with schema extensions;
  end if;
  if exists (select 1 from pg_extension where extname = 'pgaudit') then
    execute 'revoke all on function extensions.pgaudit_ddl_command_end(), extensions.pgaudit_sql_drop() from public, anon, authenticated';
  end if;
end $$;
