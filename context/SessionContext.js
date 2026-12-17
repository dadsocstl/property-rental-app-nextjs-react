'use client';

import SignInDialog from '@/components/SignInDialog';
import { refreshDb, useSessionUser } from '@/hooks/use-data';
import * as auth from '@/lib/auth-client';
import * as data from '@/lib/data';
import { isDemoAccount } from '@/lib/demo';
import { DEFAULT_DEV_ACCOUNT, DEMO_DATA, DEV_BYPASS, devSignedOut, setDevSignedOut } from '@/lib/dev';
import { isSupabaseConfigured } from '@/lib/supabase/config';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'react-toastify';

const SessionContext = createContext(null);

// Demo mode signs in against the in-browser database; live mode uses Supabase Auth.
const LIVE_AUTH = !DEMO_DATA;

export function SessionProvider({ children }) {
  const { data: user, error, isLoading } = useSessionUser();
  const [isSignInOpen, setIsSignInOpen] = useState(false);
  const [isAutoSigningIn, setIsAutoSigningIn] = useState(false);
  const [nextPath, setNextPath] = useState(null);
  const autoSignInAttempted = useRef(false);

  // middleware.js sends signed-out visitors of protected pages to /?signin=1&next=/path.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('signin') === '1') {
      setNextPath(params.get('next'));
      setIsSignInOpen(true);
    }
    const authErr = params.get('auth_error');
    if (authErr) {
      toast.error(
        authErr.startsWith('oidc')
          ? 'AletheLabs SSO sign-in could not be completed. Please try again.'
          : 'That sign-in link is invalid or has expired. Request a new one.'
      );
    }
    if (params.get('signin') || params.get('auth_error')) {
      ['signin', 'next', 'auth_error'].forEach((key) => params.delete(key));
      const query = params.toString();
      window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}`);
    }
  }, []);

  useEffect(() => {
    if (!LIVE_AUTH || !isSupabaseConfigured()) return undefined;
    return auth.onAuthChange((event) => {
      if (['SIGNED_IN', 'SIGNED_OUT', 'USER_UPDATED'].includes(event)) refreshDb();
    });
  }, []);

  const finishSignIn = useCallback(async () => {
    await refreshDb();
    setIsSignInOpen(false);
    const next = nextPath;
    setNextPath(null);
    if (next && next.startsWith('/') && !next.startsWith('//')) window.location.assign(next);
  }, [nextPath]);

  /** Demo: `{ username, email }`. Live: `{ mode: 'password' | 'signup' | 'magic' | 'reset', ... }`. */
  const signIn = useCallback(
    async (credentials) => {
      if (!LIVE_AUTH) {
        await data.signIn(credentials);
        setDevSignedOut(false);
        await finishSignIn();
        return { signedIn: true };
      }
      const mode = credentials.mode ?? 'password';
      const result =
        mode === 'signup'
          ? await auth.signUp(credentials)
          : mode === 'magic'
            ? await auth.sendMagicLink(credentials)
            : mode === 'reset'
              ? await auth.sendPasswordReset(credentials)
              : await auth.signInWithPassword(credentials);
      if (result.signedIn) await finishSignIn();
      return result;
    },
    [finishSignIn]
  );

  const signOut = useCallback(async () => {
    if (LIVE_AUTH) {
      await auth.signOut();
    } else {
      await data.signOut();
      setDevSignedOut(true);
    }
    await refreshDb();
  }, []);

  const signInDemo = useCallback(
    async (persona) => {
      const res = await fetch('/api/demo/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ persona }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'Could not start the demo');
      await refreshDb();
      setIsSignInOpen(false);
      const next = payload.redirect || nextPath || '/';
      setNextPath(null);
      if (next && String(next).startsWith('/') && !String(next).startsWith('//')) {
        window.location.assign(next);
      }
      return { signedIn: true };
    },
    [nextPath]
  );

  const updateProfile = useCallback(
    async (fields) => {
      if (!user) throw new Error('You must be signed in to do that');
      if (isDemoAccount(user) && fields.email && String(fields.email).trim().toLowerCase() !== user.email) {
        throw new Error('Demo accounts cannot change their email. The demo is reset nightly.');
      }
      await data.updateProfile(user.id, fields);
      const nextEmail = String(fields.email ?? '').trim().toLowerCase();
      if (LIVE_AUTH && nextEmail && nextEmail !== user.email) {
        await auth.changeEmail(nextEmail);
        toast.info(`We sent a confirmation link to ${nextEmail}. Your email changes once you open it.`);
      }
      await refreshDb();
    },
    [user]
  );

  useEffect(() => {
    if (!DEV_BYPASS || isLoading || error || user || autoSignInAttempted.current) return;
    autoSignInAttempted.current = true;
    if (devSignedOut()) return;
    setIsAutoSigningIn(true);
    signIn(DEFAULT_DEV_ACCOUNT)
      .catch((err) => console.error('Dev auto sign-in failed:', err))
      .finally(() => setIsAutoSigningIn(false));
  }, [isLoading, error, user, signIn]);

  const status = isLoading || isAutoSigningIn ? 'loading' : user ? 'authenticated' : 'unauthenticated';

  const value = useMemo(
    () => ({
      session: user ? { user } : null,
      userId: user?.id ?? null,
      status,
      error,
      isDevBypass: DEV_BYPASS,
      isLiveAuth: LIVE_AUTH,
      openSignIn: () => setIsSignInOpen(true),
      signIn,
      signInDemo,
      signOut,
      updateProfile,
    }),
    [user, status, error, signIn, signInDemo, signOut, updateProfile]
  );

  return (
    <SessionContext.Provider value={value}>
      {children}
      <SignInDialog open={isSignInOpen} onOpenChange={setIsSignInOpen} onSubmit={signIn} onDemo={signInDemo} live={LIVE_AUTH} nextPath={nextPath} />
    </SessionContext.Provider>
  );
}

export function useSession() {
  const context = useContext(SessionContext);
  if (!context) throw new Error('useSession must be used inside SessionProvider');
  return context;
}
