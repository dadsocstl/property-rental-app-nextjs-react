import { NextResponse } from 'next/server';
import {
  discoverOidc,
  generatePkce,
  getOidcConfig,
  OIDC_COOKIE_MAX_AGE,
  OIDC_COOKIE_NAME,
  randomToken,
  safeNextPath,
  sealTransaction,
} from '@/lib/server/oidc';
import { rateLimit } from '@/lib/server/route-guard';

export const dynamic = 'force-dynamic';

/** Starts the Authorization Code + PKCE S256 OIDC flow against git.alethelabs.dev. */
export async function GET(request) {
  const limited = await rateLimit('oidc-login', { max: 30, windowSeconds: 600 });
  if (limited) return limited;

  const url = new URL(request.url);
  const next = safeNextPath(url.searchParams.get('next'));
  const config = getOidcConfig();
  if (!config.enabled) {
    const fallback = new URL('/', url.origin);
    fallback.searchParams.set('auth_error', 'oidc_unconfigured');
    return NextResponse.redirect(fallback);
  }

  try {
    const discovery = await discoverOidc(config.issuer);
    const { codeVerifier, codeChallenge } = generatePkce();
    const state = randomToken(24);
    const nonce = randomToken(24);
    const redirectUri = `${url.origin}/api/auth/oidc/callback`;

    const authUrl = new URL(discovery.authorization_endpoint);
    authUrl.searchParams.set('client_id', config.clientId);
    authUrl.searchParams.set('redirect_uri', redirectUri);
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('scope', 'openid profile email');
    authUrl.searchParams.set('state', state);
    authUrl.searchParams.set('nonce', nonce);
    authUrl.searchParams.set('code_challenge', codeChallenge);
    authUrl.searchParams.set('code_challenge_method', 'S256');

    const sealed = sealTransaction({ state, nonce, codeVerifier, next }, config.clientSecret);
    const response = NextResponse.redirect(authUrl);
    response.headers.set('Cache-Control', 'private, no-store');
    response.cookies.set(OIDC_COOKIE_NAME, sealed, {
      httpOnly: true,
      sameSite: 'lax',
      secure: url.protocol === 'https:',
      path: '/api/auth/oidc',
      maxAge: OIDC_COOKIE_MAX_AGE,
    });
    return response;
  } catch (error) {
    console.error('OIDC login initiation failed', error?.message);
    const fallback = new URL('/', url.origin);
    fallback.searchParams.set('auth_error', 'oidc');
    return NextResponse.redirect(fallback);
  }
}
