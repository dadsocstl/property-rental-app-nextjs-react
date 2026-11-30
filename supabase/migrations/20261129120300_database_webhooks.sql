-- Database webhooks: status changes on payments, maintenance tickets, applications and leases are POSTed to
-- the app (/api/webhooks/supabase) with pg_net, signed with HMAC-SHA256.
--
-- The triggers are installed now but stay inert until both Vault secrets exist (set them once the deploy URL
-- is known; see docs/WEBHOOKS.md):
--   select vault.create_secret('https://<your-domain>/api/webhooks/supabase', 'app_webhook_url');
--   select vault.create_secret('<same value as SUPABASE_WEBHOOK_SECRET>', 'app_webhook_secret');
--
-- Payloads carry ids and status fields only (no names, emails, verification data); the app looks up the rest
-- with its own credentials.

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net with schema extensions;
  end if;
end $$;

create or replace function private.notify_app()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_url text;
  v_secret text;
  v_row jsonb := to_jsonb(coalesce(new, old));
  v_body jsonb;
  v_keys text[] := array['id', 'org_id', 'status', 'unit_id', 'tenant_id', 'lease_id', 'charge_id', 'amount_cents',
    'submitted_by', 'profile_id', 'paid_on', 'method', 'start_date', 'end_date', 'title', 'priority'];
begin
  select d.decrypted_secret into v_url from vault.decrypted_secrets d where d.name = 'app_webhook_url';
  select d.decrypted_secret into v_secret from vault.decrypted_secrets d where d.name = 'app_webhook_secret';
  if v_url is null or v_secret is null then
    return null;
  end if;
  v_body := jsonb_build_object(
    'id', gen_random_uuid(),
    'type', tg_op,
    'table', tg_table_name,
    'sent_at', extract(epoch from now())::bigint,
    'record', (select jsonb_object_agg(k, v_row -> k) from unnest(v_keys) k where v_row ? k),
    'old_status', case when tg_op = 'UPDATE' then to_jsonb(old) -> 'status' end
  );
  perform net.http_post(
    url := v_url,
    body := v_body,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'X-Webhook-Signature', encode(extensions.hmac(convert_to(v_body::text, 'utf8'), convert_to(v_secret, 'utf8'), 'sha256'), 'hex')
    ),
    timeout_milliseconds := 5000
  );
  return null;
exception when others then
  -- A webhook must never break the user's write.
  raise warning 'notify_app failed: %', sqlerrm;
  return null;
end;
$$;
revoke all on function private.notify_app() from public, anon, authenticated;

create trigger payments_webhook after insert on public.payments
  for each row execute function private.notify_app();
create trigger payment_attempts_webhook after update of status on public.payment_attempts
  for each row when (old.status is distinct from new.status) execute function private.notify_app();
create trigger work_orders_webhook_insert after insert on public.work_orders
  for each row execute function private.notify_app();
create trigger work_orders_webhook_status after update of status on public.work_orders
  for each row when (old.status is distinct from new.status) execute function private.notify_app();
create trigger applications_webhook_insert after insert on public.applications
  for each row execute function private.notify_app();
create trigger applications_webhook_status after update of status on public.applications
  for each row when (old.status is distinct from new.status) execute function private.notify_app();
create trigger leases_webhook_insert after insert on public.leases
  for each row execute function private.notify_app();
create trigger leases_webhook_status after update of status on public.leases
  for each row when (old.status is distinct from new.status) execute function private.notify_app();
