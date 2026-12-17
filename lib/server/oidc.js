import 'server-only';
import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { SUPABASE_URL } from '@/lib/supabase/config';

const DEFAULT_ISSUER = 'https://git.alethelabs.dev';
const DISCOVERY_TTL_MS = 10 * 60 * 1000;
const JWKS_TTL_MS = 10 * 60 * 1000;

export const OIDC_COOKIE_NAME = 'tc_oidc_tx';
export const OIDC_COOKIE_MAX_AGE = 600; // 10 minutes

let discoveryCache = { issuer: null, data: null, expiresAt: 0 };
let jwksCache = { uri: null, keys: null, expiresAt: 0 };

export function getOidcAllowedDomains() {
  // Optional comma-separated allowlist (e.g. "dadsoc.com,alethelabs.dev").
  // When unset, all verified git.alethelabs.dev accounts (including any @dadsoc.com email) are permitted.
  const raw = (process.env.GITLAB_OIDC_ALLOWED_DOMAINS || '').trim();
  if (!raw) return null;
  const list = raw
    .split(',')
    .map((d) => d.trim().toLowerCase().replace(/^@/, ''))
    .filter(Boolean);
  if (!list.includes('dadsoc.com')) list.push('dadsoc.com');
  return list;
}

export function isAllowedOidcEmail(email) {
  const normalized = String(email || '').trim().toLowerCase();
  const at = normalized.lastIndexOf('@');
  if (at < 1) return false;
  const domain = normalized.slice(at + 1);
  // Always permit @dadsoc.com domains as explicitly requested by the site owner.
  if (domain === 'dadsoc.com') return true;
  const allowed = getOidcAllowedDomains();
  if (!allowed) return true; // All verified git.alethelabs.dev accounts permitted
  return allowed.includes(domain);
}

export function getOidcConfig() {
  const issuer = (process.env.GITLAB_OIDC_ISSUER || DEFAULT_ISSUER).replace(/\/+$/, '');
  const clientId = (process.env.GITLAB_OIDC_CLIENT_ID || '').trim();
  const clientSecret = (process.env.GITLAB_OIDC_CLIENT_SECRET || '').trim();
  const enabled = Boolean(clientId && clientSecret);
  return { enabled, issuer, clientId, clientSecret, allowedDomains: getOidcAllowedDomains() };
}

export function safeNextPath(value) {
  return value && value.startsWith('/') && !value.startsWith('//') && !value.startsWith('/\\') ? value : '/';
}

export async function discoverOidc(issuer) {
  const now = Date.now();
  if (discoveryCache.issuer === issuer && discoveryCache.data && discoveryCache.expiresAt > now) {
    return discoveryCache.data;
  }
  const url = `${issuer}/.well-known/openid-configuration`;
  const res = await fetch(url, { headers: { Accept: 'application/json' }, cache: 'no-store' });
  if (!res.ok) throw new Error(`OIDC discovery failed (${res.status})`);
  const data = await res.json();
  if (!data.authorization_endpoint || !data.token_endpoint) {
    throw new Error('OIDC discovery document is missing required endpoints');
  }
  discoveryCache = { issuer, data, expiresAt: now + DISCOVERY_TTL_MS };
  return data;
}

async function fetchJwks(jwksUri) {
  const now = Date.now();
  if (jwksCache.uri === jwksUri && jwksCache.keys && jwksCache.expiresAt > now) {
    return jwksCache.keys;
  }
  const res = await fetch(jwksUri, { headers: { Accept: 'application/json' }, cache: 'no-store' });
  if (!res.ok) throw new Error(`JWKS fetch failed (${res.status})`);
  const data = await res.json();
  const keys = Array.isArray(data.keys) ? data.keys : [];
  jwksCache = { uri: jwksUri, keys, expiresAt: now + JWKS_TTL_MS };
  return keys;
}

export function generatePkce() {
  const codeVerifier = crypto.randomBytes(32).toString('base64url');
  const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
  return { codeVerifier, codeChallenge };
}

export function randomToken(bytes = 24) {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function sealTransaction(payload, secret) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function unsealTransaction(cookieValue, secret) {
  if (!cookieValue || !cookieValue.includes('.')) return null;
  const [body, sig] = cookieValue.split('.');
  if (!body || !sig) return null;
  const expected = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    return JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

export async function exchangeCodeForTokens({ tokenEndpoint, code, codeVerifier, redirectUri, clientId, clientSecret }) {
  const params = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirectUri,
    client_id: clientId,
    client_secret: clientSecret,
    code_verifier: codeVerifier,
  });
  const res = await fetch(tokenEndpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: params.toString(),
    cache: 'no-store',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    throw new Error(`OIDC token exchange failed (${res.status})`);
  }
  return data;
}

function verifyJwtSignature(idToken, jwk, alg) {
  const parts = idToken.split('.');
  if (parts.length !== 3) throw new Error('Malformed ID token');
  const signingInput = Buffer.from(`${parts[0]}.${parts[1]}`, 'utf8');
  const signature = Buffer.from(parts[2], 'base64url');
  const key = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  const digest = alg === 'RS384' || alg === 'ES384' ? 'sha384' : alg === 'RS512' || alg === 'ES512' ? 'sha512' : 'sha256';
  const ok = crypto.verify(digest, signingInput, key, signature);
  if (!ok) throw new Error('Invalid ID token signature');
}

export async function verifyIdTokenAndUserInfo({ idToken, accessToken, jwksUri, userinfoEndpoint, issuer, clientId, expectedNonce }) {
  let idClaims = {};
  if (idToken) {
    const parts = idToken.split('.');
    if (parts.length !== 3) throw new Error('Malformed ID token');
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));

    if (jwksUri) {
      const keys = await fetchJwks(jwksUri);
      const jwk = keys.find((k) => !header.kid || k.kid === header.kid) || keys[0];
      if (!jwk) throw new Error('No matching JWK found for ID token');
      verifyJwtSignature(idToken, jwk, header.alg);
    }

    const nowSec = Math.floor(Date.now() / 1000);
    if (payload.iss && payload.iss.replace(/\/+$/, '') !== issuer) throw new Error('OIDC issuer mismatch');
    const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
    if (!aud.includes(clientId)) throw new Error('OIDC audience mismatch');
    if (typeof payload.exp === 'number' && payload.exp < nowSec - 60) throw new Error('OIDC ID token expired');
    if (expectedNonce && payload.nonce !== expectedNonce) throw new Error('OIDC nonce mismatch');
    idClaims = payload;
  }

  let userinfo = {};
  if (userinfoEndpoint && accessToken) {
    const res = await fetch(userinfoEndpoint, {
      headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
      cache: 'no-store',
    });
    if (res.ok) userinfo = await res.json().catch(() => ({}));
  }

  const email = (userinfo.email || idClaims.email || '').trim().toLowerCase();
  if (!email) throw new Error('OIDC provider did not return an email address');

  // Strict email verification: never assume an unverified or missing email_verified claim is verified.
  const rawVerified = userinfo.email_verified ?? idClaims.email_verified;
  if (rawVerified !== true) {
    throw new Error('OIDC email address must be verified on git.alethelabs.dev before signing in');
  }
  if (!isAllowedOidcEmail(email)) {
    throw new Error('OIDC email domain is not permitted for this deployment');
  }

  return {
    sub: String(userinfo.sub || idClaims.sub || ''),
    email,
    emailVerified: true,
    name: userinfo.name || idClaims.name || userinfo.preferred_username || idClaims.preferred_username || email.split('@')[0],
    username: userinfo.preferred_username || idClaims.preferred_username || email.split('@')[0],
    avatarUrl: userinfo.picture || idClaims.picture || null,
    issuer,
  };
}

function createSupabaseAdminClient() {
  const secretKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!SUPABASE_URL || !secretKey) {
    throw new Error('SUPABASE_SECRET_KEY is required on the server to bridge OIDC logins to Supabase Auth');
  }
  return createClient(SUPABASE_URL, secretKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

/**
 * Bridges a verified OIDC identity from git.alethelabs.dev into a standard Supabase Auth session so
 * middleware.js, getVerifiedClaims(), auth.uid(), and Postgres RLS policies work identically to native logins.
 */
export async function bridgeOidcUserToSupabase({ supabase, profile }) {
  const admin = createSupabaseAdminClient();
  const metadata = {
    username: String(profile.username || '').slice(0, 40),
    full_name: String(profile.name || '').slice(0, 80),
    avatar_url: profile.avatarUrl,
    oidc_issuer: profile.issuer,
    oidc_sub: profile.sub,
  };

  let linkResult = await admin.auth.admin.generateLink({
    type: 'magiclink',
    email: profile.email,
  });

  if (linkResult.error) {
    const created = await admin.auth.admin.createUser({
      email: profile.email,
      email_confirm: profile.emailVerified,
      user_metadata: metadata,
    });
    if (created.error && !/already/i.test(created.error.message || '')) {
      throw new Error(`Could not provision Supabase user: ${created.error.message}`);
    }
    linkResult = await admin.auth.admin.generateLink({
      type: 'magiclink',
      email: profile.email,
    });
  }

  const hashedToken = linkResult.data?.properties?.hashed_token;
  if (linkResult.error || !hashedToken) {
    throw new Error('Could not mint Supabase session link for OIDC user');
  }

  const { error: verifyError } = await supabase.auth.verifyOtp({
    token_hash: hashedToken,
    type: 'magiclink',
  });
  if (verifyError) {
    throw new Error(`Supabase session verification failed: ${verifyError.message}`);
  }
}
