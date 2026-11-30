// Environment variable checks, run once at build time (next.config.mjs) and once when the server starts
// (instrumentation.js). Every integration is optional, so a missing variable only disables its feature and
// logs a warning; a malformed or dangerous value (e.g. a secret key in a NEXT_PUBLIC_ variable) is an error.
// Set SKIP_ENV_VALIDATION=1 to bypass in an emergency.

/** Single source of truth for configuration. Keep .env.example and MAINTENANCE_LOG.md in step with this list. */
export const ENV_VARS = [
  { name: 'NEXT_PUBLIC_SITE_URL', service: 'Your domain', feature: 'canonical URLs, sitemap and share links', check: 'url', missing: 'falling back to the Vercel deployment URL' },
  { name: 'ADMIN_EMAILS', service: 'This app', feature: 'first administrators (server-only)', check: 'emails', missing: 'no account is promoted to admin automatically (set a role in the profiles table instead)' },
  { name: 'NEXT_PUBLIC_ADMIN_EMAILS', service: 'This app', feature: 'legacy admin list (prefer ADMIN_EMAILS)', check: 'emails', optional: true },
  { name: 'NEXT_PUBLIC_SUPABASE_URL', service: 'Supabase', feature: 'accounts and the live database', check: 'url', missing: 'sign-in is unavailable on a live site' },
  { name: 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', service: 'Supabase', feature: 'browser sign-in and photo uploads', pattern: /^(sb_publishable_|eyJ)/, missing: 'sign-in is unavailable on a live site' },
  { name: 'DATABASE_URL', service: 'Supabase', feature: 'server access to the live database (RLS enforced per user)', check: 'postgres', secret: true, missing: 'live pages cannot load data' },
  { name: 'DATABASE_SSL_CA', service: 'Supabase', feature: 'verify the database TLS certificate', optional: true, secret: true },
  { name: 'NEXT_PUBLIC_DEMO_DATA', service: 'This app', feature: 'sample data (true/false)', check: 'boolean', optional: true },
  { name: 'STRIPE_SECRET_KEY', service: 'Stripe', feature: 'card and ACH rent payments', pattern: /^(sk|rk)_(test|live)_/, secret: true },
  { name: 'NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY', service: 'Stripe', feature: 'card payment form', pattern: /^pk_(test|live)_/ },
  { name: 'STRIPE_WEBHOOK_SECRET', service: 'Stripe', feature: 'recording payments from Stripe events', pattern: /^whsec_/, secret: true, missing: 'payments are recorded only when the renter returns to the page; ACH settlements are missed' },
  { name: 'PLAID_CLIENT_ID', service: 'Plaid', feature: 'applicant identity/income and lead verification', secret: true },
  { name: 'PLAID_SECRET', service: 'Plaid', feature: 'applicant identity/income and lead verification', secret: true },
  { name: 'PLAID_TOKEN_ENCRYPTION_KEY', service: 'This app', feature: 'keeping linked Plaid Items (AES-256-GCM)', check: 'base64-32', secret: true, missing: 'Plaid Items are removed after each check instead of being kept' },
  { name: 'PLAID_ENV', service: 'Plaid', feature: 'Plaid environment', allowed: ['sandbox', 'production'], optional: true },
  { name: 'PLAID_IDV_TEMPLATE_ID', service: 'Plaid', feature: 'Identity Verification (selfie + ID)', pattern: /^idvtmp_/, optional: true },
  { name: 'PLAID_LINK_CUSTOMIZATION', service: 'Plaid', feature: 'branded Plaid Link', optional: true },
  { name: 'NEXT_PUBLIC_MAPBOX_TOKEN', service: 'Mapbox', feature: 'property map', pattern: /^pk\./ },
  { name: 'NEXT_PUBLIC_GOOGLE_GEOCODING_API_KEY', service: 'Google Maps Platform', feature: 'address lookup for the map', pattern: /^AIza/ },
  { name: 'ELEVENLABS_API_KEY', service: 'ElevenLabs', feature: 'site assistant (server-only)', secret: true, missing: 'the assistant button is hidden' },
  { name: 'ELEVENLABS_AGENT_ID', service: 'ElevenLabs', feature: 'which agent the site assistant uses', pattern: /^agent_/, missing: 'the assistant button is hidden' },
  { name: 'ASSISTANT_TOOL_SECRET', service: 'This app', feature: 'signing the assistant tool token that lets the agent read the signed-in user\'s data under RLS', check: 'min-32', secret: true, missing: 'the assistant answers general questions only; its account tools refuse every call' },
  { name: 'SUPABASE_WEBHOOK_SECRET', service: 'Supabase', feature: 'verifying database webhooks at /api/webhooks/supabase', check: 'min-32', secret: true, missing: 'database webhooks are rejected (no in-app notifications)' },
  { name: 'PRIMARY_ORG_NAME', service: 'This app', feature: 'name of the organization ADMIN_EMAILS administer', missing: 'defaults to Timeless Carat Properties' },
];

const EMAIL = /^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/;
const SECRET_LOOKING = /^(sk|rk)_(test|live)_|^whsec_|^sb_secret_|^postgres(ql)?:\/\/|-----BEGIN/;

export function validateEnv(env = process.env) {
  const errors = [];
  const warnings = [];
  const value = (name) => (env[name] ?? '').trim();

  for (const v of ENV_VARS) {
    const raw = value(v.name);
    if (!raw) {
      if (!v.optional) warnings.push(`${v.name} is not set (${v.service}, ${v.feature}): ${v.missing ?? 'this feature is turned off'}.`);
      continue;
    }
    if (v.pattern && !v.pattern.test(raw)) errors.push(`${v.name} does not look like a valid ${v.service} value.`);
    if (v.allowed && !v.allowed.includes(raw)) warnings.push(`${v.name} should be one of: ${v.allowed.join(', ')} (got "${raw}"); falling back to the default.`);
    if (v.check === 'boolean' && !['true', 'false'].includes(raw)) errors.push(`${v.name} must be "true" or "false".`);
    if (v.check === 'url') {
      try {
        const url = new URL(raw);
        if (!/^https?:$/.test(url.protocol)) throw new Error();
      } catch {
        errors.push(`${v.name} must be a full URL such as https://example.com.`);
      }
    }
    if (v.check === 'postgres' && !/^postgres(ql)?:\/\//.test(raw)) errors.push(`${v.name} must be a postgresql:// connection string.`);
    if (v.check === 'base64-32' && Buffer.from(raw, 'base64').length !== 32) {
      errors.push(`${v.name} must be 32 random bytes, base64 encoded (openssl rand -base64 32).`);
    }
    if (v.check === 'min-32' && raw.length < 32) {
      errors.push(`${v.name} must be at least 32 characters (openssl rand -base64 32).`);
    }
    if (v.check === 'emails') {
      const bad = raw.split(',').map((e) => e.trim()).filter((e) => e && !EMAIL.test(e));
      if (bad.length) errors.push(`${v.name} contains invalid email address(es): ${bad.join(', ')}.`);
    }
  }

  // Anything prefixed NEXT_PUBLIC_ is shipped to every browser, so it must never hold a secret.
  for (const [name, raw] of Object.entries(env)) {
    if (name.startsWith('NEXT_PUBLIC_') && raw && SECRET_LOOKING.test(raw.trim())) {
      errors.push(`${name} looks like a secret key. NEXT_PUBLIC_ values are public; move it to a server-only variable and rotate it.`);
    }
  }

  const pairs = [
    ['STRIPE_SECRET_KEY', 'NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY'],
    ['PLAID_CLIENT_ID', 'PLAID_SECRET'],
    ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'],
    ['ELEVENLABS_API_KEY', 'ELEVENLABS_AGENT_ID'],
  ];
  for (const [a, b] of pairs) {
    if (Boolean(value(a)) !== Boolean(value(b))) warnings.push(`${a} and ${b} must be set together; the feature stays off until both are.`);
  }

  const sk = value('STRIPE_SECRET_KEY').match(/_(test|live)_/)?.[1];
  const pk = value('NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY').match(/_(test|live)_/)?.[1];
  if (sk && pk && sk !== pk) errors.push(`Stripe keys are from different modes (secret: ${sk}, publishable: ${pk}).`);

  const production = env.VERCEL_ENV === 'production';
  if (production && value('NEXT_PUBLIC_DEMO_DATA') === 'true') {
    warnings.push('NEXT_PUBLIC_DEMO_DATA=true on the production deployment: visitors will see sample data.');
  }
  if (production && sk === 'test') warnings.push('Production deployment is using a Stripe test key; no real money will move.');
  if (production && value('PLAID_CLIENT_ID') && value('PLAID_ENV') !== 'production') {
    warnings.push('Production deployment is using the Plaid sandbox.');
  }

  // A service-role JWT in the browser key would bypass every RLS policy.
  const publicKey = value('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY') || value('NEXT_PUBLIC_SUPABASE_ANON_KEY');
  if (publicKey.startsWith('eyJ')) {
    try {
      const payload = JSON.parse(Buffer.from(publicKey.split('.')[1], 'base64url').toString('utf8'));
      if (payload.role === 'service_role') errors.push('The Supabase browser key is a service_role key. Use the publishable/anon key and rotate the service key.');
    } catch {
      // Not a JWT; the pattern check above reports it.
    }
  }
  if (production && value('DATABASE_URL') && value('NEXT_PUBLIC_DEMO_DATA') !== 'true' && !value('STRIPE_WEBHOOK_SECRET') && sk) {
    warnings.push('STRIPE_WEBHOOK_SECRET is not set: ACH payments will not be marked paid when they settle.');
  }

  return { errors, warnings };
}

/** Logs warnings and throws on errors. `context` is shown in the log prefix. */
export function assertEnv(context, env = process.env) {
  if (env.SKIP_ENV_VALIDATION === '1' || env.SKIP_ENV_VALIDATION === 'true') return;
  // next.config is evaluated by the build process and again by its workers; report once.
  const flag = `ENV_CHECKED_${context.toUpperCase()}`;
  if (env[flag]) return;
  env[flag] = '1';
  const { errors, warnings } = validateEnv(env);
  for (const w of warnings) console.warn(`[env:${context}] ${w}`);
  if (errors.length) {
    throw new Error(`[env:${context}] Invalid environment configuration:\n - ${errors.join('\n - ')}`);
  }
}
