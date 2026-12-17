-- DB-backed platform administrators (never hardcoded in application code).
-- Managed by service_role / server-only elevated queries.

CREATE TABLE IF NOT EXISTS public.platform_admins (
  email text PRIMARY KEY,
  role text NOT NULL DEFAULT 'admin' CHECK (role IN ('admin', 'superadmin')),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT platform_admins_email_normalized CHECK (email = lower(trim(email)) AND position('@' in email) > 1)
);

ALTER TABLE public.platform_admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_admins FORCE ROW LEVEL SECURITY;

-- No policies for anon or authenticated: only service_role / SECURITY DEFINER helpers can access this table.
REVOKE ALL ON TABLE public.platform_admins FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.is_platform_admin(p_email text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.platform_admins pa
    WHERE pa.email = lower(trim(COALESCE(p_email, '')))
  );
$$;

REVOKE ALL ON FUNCTION private.is_platform_admin(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.is_platform_admin(text) TO service_role;
