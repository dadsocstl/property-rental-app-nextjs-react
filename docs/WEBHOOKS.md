# Database webhooks

Installed by `supabase/migrations/20261129120300_database_webhooks.sql`. Triggers on `payments` (insert),
`payment_attempts` (status), `work_orders`, `applications` and `leases` (insert + status change) call
`private.notify_app()`, which POSTs a small JSON event with `pg_net`:

```json
{ "id": "<uuid>", "type": "UPDATE", "table": "work_orders", "sent_at": 1796000000,
  "record": { "id": 12, "org_id": "...", "status": "completed", "tenant_id": 4, "title": "Leaky tap" },
  "old_status": "in_progress" }
```

Header `X-Webhook-Signature` = hex HMAC-SHA256 of the raw body with the shared secret. Only ids and status
fields are sent. The receiver, `app/api/webhooks/supabase/route.js`, verifies the signature (timing-safe),
rejects events older than 5 minutes, and writes in-app `notifications` (idempotent on the event id).

## Turning them on (after the first deploy)

1. Generate a secret: `openssl rand -base64 32`. Set it as `SUPABASE_WEBHOOK_SECRET` in Vercel.
2. In the Supabase SQL editor:
   ```sql
   select vault.create_secret('https://<your-domain>/api/webhooks/supabase', 'app_webhook_url');
   select vault.create_secret('<the same secret>', 'app_webhook_secret');
   ```
3. Change a work order's status and check `select * from net._http_response order by id desc limit 5;`.

Until both Vault secrets exist the triggers do nothing, so writes are never blocked or slowed by a missing URL.
Rotating: `select vault.update_secret(id, '<new>') from vault.secrets where name = 'app_webhook_secret';`
then update the env var.
