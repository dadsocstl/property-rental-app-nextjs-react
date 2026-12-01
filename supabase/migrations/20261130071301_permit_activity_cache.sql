-- Shared cache for official building-permit and zoning GIS lookups (service_role only).
-- Payloads always include source name, URL and as-of date. No API keys are required.
-- Named separately from the later cost-neighborhood cache so that merge does not collide.

create table private.permit_activity_cache (
  cache_key text primary key,
  source text not null,
  payload jsonb not null,
  source_url text,
  source_name text,
  fetched_at timestamptz not null default now(),
  expires_at timestamptz not null,
  is_sample boolean not null default false,
  constraint permit_activity_cache_key_len check (char_length(cache_key) between 1 and 500),
  constraint permit_activity_cache_source_len check (char_length(source) between 1 and 80)
);
create index permit_activity_cache_expires_idx on private.permit_activity_cache (expires_at);
create index permit_activity_cache_source_idx on private.permit_activity_cache (source, fetched_at desc);

alter table private.permit_activity_cache enable row level security;
alter table private.permit_activity_cache force row level security;

-- No policies for anon or authenticated: only service_role (and table owners in migrations/tests) can read or write.
revoke all on private.permit_activity_cache from public, anon, authenticated;
grant all on private.permit_activity_cache to service_role;
