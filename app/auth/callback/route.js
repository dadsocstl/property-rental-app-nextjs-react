import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const EMAIL_OTP_TYPES = ['signup', 'magiclink', 'recovery', 'invite', 'email_change', 'email'];

function safeNext(value) {
  return value && value.startsWith('/') && !value.startsWith('//') && !value.startsWith('/\\') ? value : '/';
}

/** Finishes email confirmation, magic-link sign-in, password recovery and email changes. */
export async function GET(request) {
  const url = new URL(request.url);
  const next = safeNext(url.searchParams.get('next'));
  const code = url.searchParams.get('code');
  const tokenHash = url.searchParams.get('token_hash');
  const type = url.searchParams.get('type');

  const supabase = await createSupabaseServerClient();
  let error = null;
  if (code) {
    ({ error } = await supabase.auth.exchangeCodeForSession(code));
  } else if (tokenHash && EMAIL_OTP_TYPES.includes(type)) {
    ({ error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type }));
  } else {
    error = new Error('missing code');
  }

  const destination = new URL(error ? '/' : next, url.origin);
  if (error) destination.searchParams.set('auth_error', 'link');
  if (!error && type === 'recovery') destination.searchParams.set('reset', '1');
  const response = NextResponse.redirect(destination);
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}
