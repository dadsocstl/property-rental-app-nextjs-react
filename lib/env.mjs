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
  { name: 'SUPABASE_SECRET_KEY', service: 'Supabase', feature: 'server-side Auth admin bridge for OIDC sign-in', secret: true, optional: true },
  { name: 'GITLAB_OIDC_ISSUER', service: 'GitLab OIDC', feature: 'OIDC issuer URL (default https://git.alethelabs.dev)', check: 'url', optional: true },
  { name: 'GITLAB_OIDC_CLIENT_ID', service: 'GitLab OIDC', feature: 'AletheLabs SSO sign-in via git.alethelabs.dev', optional: true },
  { name: 'GITLAB_OIDC_CLIENT_SECRET', service: 'GitLab OIDC', feature: 'AletheLabs SSO token exchange & transaction cookie signing', secret: true, optional: true },
  { name: 'NEXT_PUBLIC_GITLAB_OIDC_ENABLED', service: 'GitLab OIDC', feature: 'show AletheLabs SSO button in the sign-in dialog (true/false)', check: 'boolean', optional: true },
  { name: 'DATABASE_SSL_CA', service: 'Supabase', feature: 'verify the database TLS certificate', optional: true, secret: true },
  { name: 'NEXT_PUBLIC_DEMO_DATA', service: 'This app', feature: 'in-browser sample data (true/false)', check: 'boolean', optional: true },
  { name: 'NEXT_PUBLIC_DEMO_LOGIN_ENABLED', service: 'This app', feature: 'Try the demo cards on the sign-in dialog (true/false)', check: 'boolean', optional: true },
  { name: 'NEXT_PUBLIC_DEMO_MODE', service: 'This app', feature: 'alias for NEXT_PUBLIC_DEMO_LOGIN_ENABLED', check: 'boolean', optional: true },
  { name: 'DEMO_LOGIN_PASSWORD', service: 'This app', feature: 'server-only override of the Vault-held demo password', secret: true, optional: true },
  { name: 'DEMO_USER_PASSWORD', service: 'This app', feature: 'alias for DEMO_LOGIN_PASSWORD', secret: true, optional: true },
  { name: 'CRON_SECRET', service: 'Vercel Cron', feature: 'authorizing the cron jobs: /api/cron/daily (lease renewals + automation tick, 15:00 UTC) and /api/cron/demo-reset (09:00 UTC)', check: 'min-32', secret: true, missing: 'the daily lease-renewal scan, the automation backup tick and the nightly demo reset will not run' },
  { name: 'STRIPE_SECRET_KEY', service: 'Stripe', feature: 'card and ACH rent payments', pattern: /^(sk|rk)_(test|live)_/, secret: true },
  { name: 'NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY', service: 'Stripe', feature: 'card payment form', pattern: /^pk_(test|live)_/ },
  { name: 'STRIPE_WEBHOOK_SECRET', service: 'Stripe', feature: 'recording payments from Stripe events', pattern: /^whsec_/, secret: true, missing: 'payments are recorded only when the renter returns to the page; ACH settlements are missed' },
  { name: 'ESCROW_STRIPE_ENABLED', service: 'Stripe Connect', feature: 'real money movement for contractor escrow (true/false); off = ledger-only demo flow', check: 'boolean', optional: true },
  { name: 'STRIPE_CONNECT_WEBHOOK_SECRET', service: 'Stripe Connect', feature: 'contractor onboarding status (account.updated) from the Connect webhook endpoint', pattern: /^whsec_/, secret: true, optional: true },
  { name: 'ESCROW_CARD_LIMIT_CENTS', service: 'This app', feature: 'escrow deposits above this go by ACH only (default 500000 = $5,000)', pattern: /^\d+$/, optional: true },
  { name: 'PLAID_CLIENT_ID', service: 'Plaid', feature: 'applicant identity/income and lead verification', secret: true },
  { name: 'PLAID_SECRET', service: 'Plaid', feature: 'applicant identity/income and lead verification', secret: true },
  { name: 'PLAID_TOKEN_ENCRYPTION_KEY', service: 'This app', feature: 'keeping linked Plaid Items (AES-256-GCM)', check: 'base64-32', secret: true, missing: 'Plaid Items are removed after each check instead of being kept' },
  { name: 'PLAID_ENV', service: 'Plaid', feature: 'Plaid environment', allowed: ['sandbox', 'production'], optional: true },
  { name: 'PLAID_IDV_TEMPLATE_ID', service: 'Plaid', feature: 'Identity Verification (selfie + ID)', pattern: /^idvtmp_/, optional: true },
  { name: 'PLAID_LINK_CUSTOMIZATION', service: 'Plaid', feature: 'branded Plaid Link', optional: true },
  { name: 'NEXT_PUBLIC_MAPBOX_TOKEN', service: 'Mapbox', feature: 'property map', pattern: /^pk\./ },
  { name: 'NEXT_PUBLIC_GOOGLE_GEOCODING_API_KEY', service: 'Google Maps Platform', feature: 'address lookup for the map', pattern: /^AIza/ },
  { name: 'ELEVENLABS_API_KEY', service: 'ElevenLabs', feature: 'site assistant (server-only)', secret: true, missing: 'the live voice assistant stays off; the on-site FAQ assistant still appears' },
  { name: 'ELEVENLABS_AGENT_ID', service: 'ElevenLabs', feature: 'which agent the site assistant uses (optional; a public fallback id is used when unset)', pattern: /^agent_/, optional: true },
  { name: 'ASSISTANT_TOOL_SECRET', service: 'This app', feature: 'signing the assistant tool token that lets the agent read the signed-in user\'s data under RLS', check: 'min-32', secret: true, missing: 'the assistant answers general questions only; its account tools refuse every call' },
  { name: 'SUPABASE_WEBHOOK_SECRET', service: 'Supabase', feature: 'verifying database webhooks at /api/webhooks/supabase', check: 'min-32', secret: true, missing: 'database webhooks are rejected (no in-app notifications)' },
  // AI workflows (lib/ai, lib/workflows). Everything is optional: without a model the workflows use rules and templates.
  { name: 'AI_PROVIDER', service: 'AI model', feature: 'which model API the workflows call', allowed: ['openai', 'anthropic', 'none'], optional: true },
  { name: 'AI_API_KEY', service: 'AI model', feature: 'maintenance triage, rent drafts and lease answers (server-only)', secret: true, missing: 'workflows use rules and templates; lease Q&A escalates to a person' },
  { name: 'AI_BASE_URL', service: 'AI model', feature: 'OpenAI-compatible endpoint (Azure, Groq, Ollama, vLLM...)', check: 'url', optional: true },
  { name: 'AI_MODEL', service: 'AI model', feature: 'text model name', optional: true },
  { name: 'AI_VISION_MODEL', service: 'AI model', feature: 'model used for maintenance photos', optional: true },
  { name: 'AI_EMBEDDING_API_KEY', service: 'AI model', feature: 'embeddings for lease Q&A (1536 dims)', secret: true, optional: true },
  { name: 'AI_EMBEDDING_BASE_URL', service: 'AI model', feature: 'embedding endpoint', check: 'url', optional: true },
  { name: 'AI_EMBEDDING_MODEL', service: 'AI model', feature: 'embedding model (1536 dims)', optional: true },
  { name: 'AI_PRICE_INPUT_PER_MTOK', service: 'AI model', feature: 'cost estimate in the AI run log', optional: true },
  { name: 'AI_PRICE_OUTPUT_PER_MTOK', service: 'AI model', feature: 'cost estimate in the AI run log', optional: true },
  { name: 'AI_TIMEOUT_MS', service: 'AI model', feature: 'model call timeout', optional: true },
  { name: 'RESEND_API_KEY', service: 'Resend', feature: 'automation emails (reminders, alerts, inquiry replies)', pattern: /^re_/, secret: true, missing: 'emails are logged but not sent' },
  { name: 'EMAIL_FROM', service: 'Resend', feature: 'sender address on a verified domain, e.g. "Timeless Carat <office@example.com>"', missing: 'emails are logged but not sent' },
  { name: 'EMAIL_REPLY_TO', service: 'Resend', feature: 'reply-to address', optional: true },
  { name: 'TWILIO_ACCOUNT_SID', service: 'Twilio', feature: 'SMS to consenting tenants and on-call contractors', pattern: /^AC/, missing: 'texts are logged but not sent' },
  { name: 'TWILIO_AUTH_TOKEN', service: 'Twilio', feature: 'SMS sending and inbound signature check', secret: true, missing: 'texts are logged but not sent' },
  { name: 'TWILIO_FROM_NUMBER', service: 'Twilio', feature: 'sending number (E.164)', optional: true },
  { name: 'TWILIO_MESSAGING_SERVICE_SID', service: 'Twilio', feature: 'messaging service (A2P 10DLC registered)', pattern: /^MG/, optional: true },
  { name: 'TWILIO_WEBHOOK_URL', service: 'Twilio', feature: 'exact public URL of /api/webhooks/twilio for signature checks', check: 'url', optional: true },
  { name: 'TEAMS_WEBHOOK_URL', service: 'Microsoft Teams', feature: 'emergency and review alerts to a channel (Workflows webhook)', check: 'url', secret: true, optional: true },
  { name: 'ELEVENLABS_WEBHOOK_SECRET', service: 'ElevenLabs', feature: 'verifying post-call webhooks at /api/webhooks/elevenlabs', secret: true, missing: 'post-call webhooks are rejected (no tickets or review items from calls)' },
  { name: 'ELEVENLABS_OUTBOUND_ENABLED', service: 'ElevenLabs', feature: 'automated emergency calls to the manager (true/false)', check: 'boolean', optional: true },
  { name: 'ELEVENLABS_PHONE_NUMBER_ID', service: 'ElevenLabs', feature: 'phone number for outbound calls', optional: true },
  { name: 'ELEVENLABS_ALERT_AGENT_ID', service: 'ElevenLabs', feature: 'agent that places emergency alert calls', pattern: /^agent_/, optional: true },
  { name: 'PRIMARY_ORG_NAME', service: 'This app', feature: 'name of the organization ADMIN_EMAILS administer', missing: 'defaults to Timeless Carat Properties' },
  { name: 'RENTCAST_API_KEY', service: 'RentCast', feature: 'property facts and long-term rent estimates', secret: true, missing: 'adding a property will not autofill beds, baths, tax data or a rent estimate' },
  { name: 'RENTCAST_MONTHLY_LIMIT', service: 'RentCast', feature: 'monthly call cap (default 40)', optional: true },
  { name: 'HUD_USER_TOKEN', service: 'HUD User', feature: 'Fair Market Rents and income limits by ZIP Code', secret: true, missing: 'listing pages will not show HUD rents; renewal alerts will not include an FMR comparison' },
  { name: 'HUD_API_TOKEN', service: 'HUD User', feature: 'optional alias for HUD_USER_TOKEN', secret: true, optional: true, aliasOf: 'HUD_USER_TOKEN' },
  { name: 'WALKSCORE_API_KEY', service: 'Walk Score', feature: 'walk, transit and bike scores on listing pages', secret: true, missing: 'the neighborhood card omits Walk Score' },
  { name: 'USPS_CLIENT_ID', service: 'USPS', feature: 'address standardization (Addresses API v3)', secret: true, missing: 'addresses are stored as entered' },
  { name: 'USPS_CLIENT_SECRET', service: 'USPS', feature: 'address standardization (Addresses API v3)', secret: true, missing: 'addresses are stored as entered' },
  { name: 'USPS_MONTHLY_LIMIT', service: 'USPS', feature: 'monthly call cap (default 200)', optional: true },
  { name: 'HUD_MONTHLY_LIMIT', service: 'HUD User', feature: 'monthly call cap (default 500)', optional: true },
  { name: 'WALKSCORE_MONTHLY_LIMIT', service: 'Walk Score', feature: 'monthly call cap (default 200)', optional: true },
  { name: 'OPEN_DATA_USER_AGENT', service: 'Open data connectors', feature: 'User-Agent sent to verified municipal APIs', optional: true },
  { name: 'EIA_API_KEY', service: 'U.S. Energy Information Administration', feature: 'live residential natural-gas prices for the all-in cost calculator', secret: true, optional: true, missing: 'gas prices stay “not available” unless the user enters a monthly amount' },
  { name: 'FCC_BDC_USERNAME', service: 'FCC National Broadband Map', feature: 'address-level ISP and mobile coverage', optional: true, missing: 'broadband and dead-zone cards stay “not available” and link to the official map' },
  { name: 'FCC_BDC_HASH', service: 'FCC National Broadband Map', feature: 'BDC Public Data API hash_value header', secret: true, optional: true, missing: 'broadband lookups stay off until both FCC_BDC_USERNAME and FCC_BDC_HASH are set' },
  { name: 'FRA_GCIS_TOKEN', service: 'Federal Railroad Administration', feature: 'optional official GCIS crossing API (the public NTAD layer is used without it)', secret: true, optional: true },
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
      if (!v.optional) {
        const aliasSet = ENV_VARS.some((a) => a.aliasOf === v.name && value(a.name));
        if (!aliasSet) warnings.push(`${v.name} is not set (${v.service}, ${v.feature}): ${v.missing ?? 'this feature is turned off'}.`);
      }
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
    ['TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN'],
    ['RESEND_API_KEY', 'EMAIL_FROM'],
    ['USPS_CLIENT_ID', 'USPS_CLIENT_SECRET'],
    ['FCC_BDC_USERNAME', 'FCC_BDC_HASH'],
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
  if (production && !value('DATABASE_URL') && value('NEXT_PUBLIC_DEMO_DATA') !== 'true') {
    warnings.push('DATABASE_URL is not set on the production deployment: pages show the built-in sample data with a banner instead of live data.');
  }
  if (value('ESCROW_STRIPE_ENABLED') === 'true' && !sk) warnings.push('ESCROW_STRIPE_ENABLED=true but STRIPE_SECRET_KEY is not set: escrow stays ledger-only.');
  if (production && value('ESCROW_STRIPE_ENABLED') === 'true' && sk === 'live' && !value('STRIPE_CONNECT_WEBHOOK_SECRET')) {
    warnings.push('Escrow is moving live money without STRIPE_CONNECT_WEBHOOK_SECRET: contractor payout status will not update.');
  }
  if (production && (value('NEXT_PUBLIC_DEMO_LOGIN_ENABLED') === 'true' || value('NEXT_PUBLIC_DEMO_MODE') === 'true')) {
    warnings.push('Demo login is enabled: visitors can sign in as the sample landlord, tenant or contractor.');
  }
  if (value('NEXT_PUBLIC_DEMO_LOGIN_ENABLED') === 'true' || value('NEXT_PUBLIC_DEMO_MODE') === 'true') {
    if (!value('CRON_SECRET')) {
      warnings.push('Demo login is on but CRON_SECRET is not set: the nightly demo reset refuses every call.');
    }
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
