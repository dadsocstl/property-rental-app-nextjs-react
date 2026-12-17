import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import {
  bridgeOidcUserToSupabase,
  discoverOidc,
  exchangeCodeForTokens,
  getOidcConfig,
  OIDC_COOKIE_NAME,
  safeNextPath,
  unsealTransaction,
  verifyIdTokenAndUserInfo,
} from '@/lib/server/oidc';

export const dynamic = 'force-dynamic';

/** Completes the git.alethelabs.dev OIDC callback and bridges into a standard Supabase Auth session. */
export async function GET(request) {
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const providerError = url.searchParams.get('error');
  const config = getOidcConfig();

  const fail = (reason = 'oidc') => {
    const dest = new URL('/', url.origin);
    dest.searchParams.set('auth_error', reason);
    const res = NextResponse.redirect(dest);
    res.headers.set('Cache-Control', 'private, no-store');
    res.cookies.delete({ name: OIDC_COOKIE_NAME, path: '/api/auth/oidc' });
    return res;
  };

  if (!config.enabled || providerError || !code || !state) return fail('oidc');

  const rawTx = request.cookies.get(OIDC_COOKIE_NAME)?.value;
  const tx = unsealTransaction(rawTx, config.clientSecret);
  if (!tx || tx.state !== state || !tx.codeVerifier) return fail('oidc_state');

  try {
    const discovery = await discoverOidc(config.issuer);
    const redirectUri = `${url.origin}/api/auth/oidc/callback`;
    const tokens = await exchangeCodeForTokens({
      tokenEndpoint: discovery.token_endpoint,
      code,
      codeVerifier: tx.codeVerifier,
      redirectUri,
      clientId: config.clientId,
      clientSecret: config.clientSecret,
    });

    const profile = await verifyIdTokenAndUserInfo({
      idToken: tokens.id_token,
      accessToken: tokens.access_token,
      jwksUri: discovery.jwks_uri,
      userinfoEndpoint: discovery.userinfo_endpoint,
      issuer: config.issuer,
      clientId: config.clientId,
      expectedNonce: tx.nonce,
    });

    const supabase = await createSupabaseServerClient();
    await bridgeOidcUserToSupabase({ supabase, profile });

    const dest = new URL(safeNextPath(tx.next), url.origin);
    const response = NextResponse.redirect(dest);
    response.headers.set('Cache-Control', 'private, no-store');
    response.cookies.delete({ name: OIDC_COOKIE_NAME, path: '/api/auth/oidc' });
    return response;
  } catch (error) {
    console.error('OIDC callback failed', error?.message);
    return fail('oidc');
  }
}
