'use client';

import { isDemoEmail } from '@/lib/demo';


import { requireSupabaseBrowserClient } from '@/lib/supabase/client';

// Supabase Auth from the browser (live mode). Sessions live in cookies set by @supabase/ssr, which
// middleware.js refreshes and the server verifies with getClaims() before any data access.

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function callbackUrl(next = window.location.pathname) {
  const url = new URL('/auth/callback', window.location.origin);
  if (next && next.startsWith('/') && !next.startsWith('//')) url.searchParams.set('next', next);
  return url.toString();
}


function assertNotDemoEmail(email, action) {
  if (isDemoEmail(email)) {
    throw new Error(`Demo accounts cannot ${action}. Use Try the demo on the sign-in dialog instead.`);
  }
}

function cleanEmail(email) {
  const address = String(email ?? '').trim().toLowerCase();
  if (!EMAIL.test(address)) throw new Error('Enter a valid email');
  return address;
}

function authError(error) {
  if (!error) return;
  if (/invalid login credentials/i.test(error.message)) throw new Error('That email and password do not match');
  if (/email not confirmed/i.test(error.message)) throw new Error('Confirm your email first — check your inbox for the link');
  throw new Error(error.message);
}

export async function signInWithPassword({ email, password }) {
  const supabase = requireSupabaseBrowserClient();
  const { error } = await supabase.auth.signInWithPassword({ email: cleanEmail(email), password: String(password ?? '') });
  if (error) {
    // Failed sign-ins go to the audit log (hashed email only); never blocks the user-facing error.
    fetch('/api/audit/auth-failure', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: cleanEmail(email), reason: error.code ?? error.status ?? 'invalid_credentials' }),
      keepalive: true,
    }).catch(() => {});
  }
  authError(error);
  return { signedIn: true };
}

export async function signUp({ username, email, password, acceptedTerms }) {
  assertNotDemoEmail(email, 'receive sign-up email');
  if (!acceptedTerms) throw new Error('Agree to the Terms of Service and Privacy Policy to create an account');
  const name = String(username ?? '').trim().slice(0, 20);
  if (!name) throw new Error('Name is required');
  if (String(password ?? '').length < 8) throw new Error('Use a password of at least 8 characters');
  const supabase = requireSupabaseBrowserClient();
  const { data, error } = await supabase.auth.signUp({
    email: cleanEmail(email),
    password,
    // Display name only. Roles never come from user metadata (users can edit it); see public.memberships.
    options: { data: { username: name }, emailRedirectTo: callbackUrl() },
  });
  authError(error);
  return { signedIn: Boolean(data.session), needsConfirmation: !data.session };
}

export async function sendMagicLink({ email }) {
  assertNotDemoEmail(email, 'receive a sign-in email');
  const supabase = requireSupabaseBrowserClient();
  const { error } = await supabase.auth.signInWithOtp({
    email: cleanEmail(email),
    options: { emailRedirectTo: callbackUrl(), shouldCreateUser: true },
  });
  authError(error);
  return { sent: true };
}

export async function sendPasswordReset({ email }) {
  assertNotDemoEmail(email, 'receive a reset email');
  const supabase = requireSupabaseBrowserClient();
  const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail(email), { redirectTo: callbackUrl('/profile') });
  authError(error);
  return { sent: true };
}

export async function signOut() {
  const supabase = requireSupabaseBrowserClient();
  const { error } = await supabase.auth.signOut();
  authError(error);
}

/** Supabase sends a confirmation link to the new address; the profile updates once it is confirmed. */
export async function changeEmail(email) {
  assertNotDemoEmail(email, 'change their email');
  const supabase = requireSupabaseBrowserClient();
  const { error } = await supabase.auth.updateUser({ email: cleanEmail(email) }, { emailRedirectTo: callbackUrl('/profile') });
  authError(error);
}

export function onAuthChange(callback) {
  const supabase = requireSupabaseBrowserClient();
  const { data } = supabase.auth.onAuthStateChange((event) => callback(event));
  return () => data.subscription.unsubscribe();
}

export async function updatePassword(password) {
  if (String(password ?? '').length < 8) throw new Error('Use a password of at least 8 characters');
  const supabase = requireSupabaseBrowserClient();
  const { error } = await supabase.auth.updateUser({ password });
  authError(error);
}
