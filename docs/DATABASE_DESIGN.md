# Timeless Carat Properties: database design note (for the SRG mapping)

Status: schema settled and applied to Supabase project `timeless-carat-properties` (ref `bfcnupmdawndkbarqvhq`,
us-east-2) on 2026-11-29. Source of truth: `supabase/migrations/*.sql` (7 files, applied in order). Local
verification: `supabase/tests/run.sh` (29 checks, incl. cross-tenant denial).

## Tables
public (API-exposed, RLS enabled + FORCED on all):
- profiles (1:1 auth.users; no role column), organizations, memberships (org_id, user_id, role
  admin|landlord|tenant|auditor, property_ids uuid[] = ABAC attribute)
- properties, units, bookmarks, messages
- tenants, leases, rent_charges, payments, payment_attempts, vendors, work_orders, work_order_events
- applications, crm_leads, crm_activities, notifications, audit_log
private (not exposed; no grants to anon/authenticated; RLS forced, no policies):
- plaid_items (Vault secret id only), applicant_checks (result_enc bytea), stripe_events, rate_limits,
  retention_policy, auth_audit_cursor

Every business table carries `org_id uuid not null` (FK organizations). Stamped by trigger
`private.stamp_org_id()` from the parent row (unit->property, lease->unit, ...) or the current org; a client-
supplied org_id that differs is rejected; org_id can never change. `private.check_same_org()` rejects
cross-org foreign keys (tenant/vendor/unit/application in another org).

## Tenant / ABAC model
- Current org: server sets `app.org_id` per transaction from the caller's own memberships (cookie `tcp_org`
  is only a preference). `private.current_org_id()` returns it only if the caller is a member; else NULL, so all
  org policies fail (default deny).
- Helpers (security definer, `search_path=''`, stable, wrapped as `(select ...)` in policies):
  current_org_id, org_role, is_org_admin, is_org_manager, managed_property_ids (admin: all in org; landlord:
  owned or in memberships.property_ids), managed_unit_ids, managed_tenant_ids, my_tenant_ids, my_unit_ids,
  my_charge_ids, my_work_order_ids.
- Rules: admin = whole org; landlord = only managed properties and their units/leases/charges/payments/
  tickets/applications/tenants-on-those-leases; tenant = own lease/charges/payments/tickets (public thread
  only); applicant = own applications; auditor = audit_log of org only; anon = published listings + vacant units.
- Field guards: triggers stop non-managers changing ticket/application status or verification fields.
- Tenant accounts are linked by confirmed email only (`private.link_tenant_accounts`, server, at sign-in).
- ADMIN_EMAILS bootstrap: confirmed address -> admin of the primary org (PRIMARY_ORG_SLUG).
- App server connects as postgres and does `set_config('role','authenticated')` + `request.jwt.claims`
  per transaction, so RLS applies to Server Actions, API routes and assistant tools alike. Service role only
  for webhooks, rate limits, Plaid/verification storage, retention.

## Hardening done (in migrations)
- Least privilege: `revoke all on schema public from public`; default privileges revoked; explicit grants
  per table and column (profiles: username/image only; organizations: name only; notifications: read_at).
- No PUBLIC/anon execute on any function in public/private (test asserts); all functions pin `search_path`.
- FORCE ROW LEVEL SECURITY on every table (postgres has BYPASSRLS on Supabase, so definer helpers work).
- Statement/idle timeouts per role: anon 3s/10s, authenticated 8s/30s, service_role 15s/60s; also set per
  transaction by the app (it uses SET ROLE, which does not apply role settings).
- authenticator connection limit: attempted, refused on hosted Supabase (logged notice) -> dashboard/pooler.
- Input validation: check constraints on every free-text column (length), email formats, enums, money >= 0,
  JSON array shapes, notification links must be relative.
- pgaudit (schema extensions): postgres `ddl, role`; service_role `ddl, role, write`.
- Storage: property-images bucket, per-user folder write/update/delete, no list policy.

## Audit
- `public.audit_log` (who: actor uuid + db_role; what: action/table/row_id/changed_columns (names only);
  when; tenant: org_id; detail jsonb). Triggers `*_zz_audit` on profiles, organizations, memberships,
  properties, tenants, leases, rent_charges, payments, payment_attempts, vendors, work_orders, applications,
  crm_leads, private.plaid_items, private.applicant_checks.
- Append-only: no UPDATE/DELETE/TRUNCATE grants for anyone incl. service_role; triggers block UPDATE,
  TRUNCATE, and DELETE of rows younger than retention (only `private.purge_expired()` removes old rows).
- Read: org admins and auditors (RLS), DB role `audit_reader` (NOLOGIN, select only).
- ACCESS rows: `private.log_access()` for every assistant tool call. DENIED rows: app logs RLS/permission
  failures (`private.log_denied`). AUTH rows: `private.sync_auth_events()` copies auth.audit_log_entries every
  minute (pg_cron). AUTH_FAILED rows: browser-reported failed sign-ins (sha256 email, reason, IP).
- PURGE rows written by the retention job.

## Encryption
- At rest: Supabase disk encryption (platform). In transit: TLS (DATABASE_SSL_CA to verify).
- Plaid access tokens: AES-256-GCM in the app (PLAID_TOKEN_ENCRYPTION_KEY) then stored in Supabase Vault.
- Column encryption (pgcrypto AES-256, key `pii_encryption_key` in Vault): private.applicant_checks.result_enc,
  tenants.emergency_contact, applications.idv_json / income_json, crm_leads.verification_json (trigger on
  write; decrypted by the app server only for rows RLS returned; `private.decrypt_pii` not granted to anon).
- Not encrypted (needed for search/matching): names, emails, phones.

## Retention
`private.retention_policy`: audit_log 1y, rate_limits 1d, stripe_events 90d, read notifications 180d,
applicant_checks 1y, closed payment_attempts 2y, removed plaid_items 30d (+ Vault secret). Daily pg_cron job
`purge-expired-data`.

## Webhooks
pg_net triggers (`private.notify_app`) on payments insert, payment_attempts status, work_orders insert/status,
applications insert/status, leases insert/status -> POST `/api/webhooks/supabase`, HMAC-SHA256 header
`X-Webhook-Signature`, payload = ids/status only, 5-min freshness, idempotent notifications. Inert until Vault
secrets `app_webhook_url` and `app_webhook_secret` exist (deploy URL not known yet).

## Assistant (ElevenLabs) ABAC
Agent `agent_0501m8nffy4pec6bfr2rwapgmchb` (auth required). `/api/elevenlabs/session` (signed-in only) returns
a single-use credential + dynamic variables (user_name, org_name, user_role, tool_token = HMAC token, 1 h).
Tools `/api/assistant/tools/*` verify the token and run as that user under RLS; each call -> audit_log ACCESS.

## Dashboard-only / owner actions
MFA enforcement, password policy (length/leaked-password check), JWT expiry, SSL enforcement toggle, network
restrictions, connection pool limits, PITR/backups + restore test, log drains/alerting, FIPS (not offered on
hosted Supabase).
