'use client';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { DEMO_LOGIN_ENABLED, DEMO_PERSONAS } from '@/lib/demo';
import { DEV_ACCOUNTS, DEV_BYPASS } from '@/lib/dev';
import { isSupabaseConfigured } from '@/lib/supabase/config';
import { cn } from '@/lib/utils';
import Link from 'next/link';
import { useState } from 'react';

const MODES = [
  { value: 'password', label: 'Sign in' },
  { value: 'signup', label: 'Create account' },
  { value: 'magic', label: 'Email me a link' },
];

const TITLES = {
  password: 'Sign in',
  signup: 'Create your account',
  magic: 'Sign in with an email link',
  reset: 'Reset your password',
};

const LegalLinks = () => (
  <>
    <Link href='/terms' target='_blank' className='underline underline-offset-2 hover:text-foreground'>
      Terms of Service
    </Link>{' '}
    and{' '}
    <Link href='/privacy' target='_blank' className='underline underline-offset-2 hover:text-foreground'>
      Privacy Policy
    </Link>
  </>
);

const SignInDialog = ({ open, onOpenChange, onSubmit, onDemo, live = false }) => {
  const [mode, setMode] = useState('password');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [pending, setPending] = useState(false);

  const submit = async (credentials) => {
    setPending(true);
    setError('');
    setNotice('');
    try {
      if (credentials?.mode === 'demo') {
        await onDemo(credentials.persona || credentials.role);
        onOpenChange(false);
        return true;
      }
      const result = await onSubmit(credentials);
      if (result?.needsConfirmation) setNotice('Check your inbox and open the confirmation link to finish signing up.');
      if (result?.sent) {
        setNotice(credentials.mode === 'reset' ? 'If that email has an account, a reset link is on its way.' : 'Check your inbox for a sign-in link.');
      }
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    } finally {
      setPending(false);
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    const credentials = live
      ? {
          mode,
          username: formData.get('username'),
          email: formData.get('email'),
          password: formData.get('password'),
          acceptedTerms: formData.get('acceptedTerms') === 'on',
        }
      : { username: formData.get('username'), email: formData.get('email') };
    const ok = await submit(credentials);
    if (ok) form.reset();
  };

  const switchMode = (next) => {
    setMode(next);
    setError('');
    setNotice('');
  };

  const configured = !live || isSupabaseConfigured();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{live ? TITLES[mode] : 'Login or Register'}</DialogTitle>
          <DialogDescription>
            {live
              ? 'Your account keeps your saved listings, messages, applications and rent payments in one place.'
              : 'Demo mode: your profile, listings, bookmarks and messages are stored in a database in this browser.'}
          </DialogDescription>
        </DialogHeader>

        {live && DEMO_LOGIN_ENABLED && onDemo && (
          <div className='flex flex-col gap-3 rounded-lg border border-primary/40 bg-primary/5 p-3'>
            <div>
              <p className='text-xs font-semibold uppercase tracking-wider text-primary'>Try the demo</p>
              <p className='mt-1 text-xs text-muted-foreground'>
                One click signs you in as a sample landlord, tenant or contractor. Everything you see is sample data and
                is reset nightly. No real money moves.
              </p>
            </div>
            <div className='grid gap-2 sm:grid-cols-3'>
              {DEMO_PERSONAS.map((persona) => (
                <button
                  key={persona.id}
                  type='button'
                  disabled={pending}
                  onClick={() => submit({ mode: 'demo', persona: persona.id })}
                  className='flex flex-col items-start gap-1 rounded-md border border-border/70 bg-background px-3 py-2 text-left transition-colors hover:border-primary/60 hover:bg-primary/10 disabled:opacity-60'
                >
                  <span className='text-sm font-semibold'>{persona.name}</span>
                  <span className='text-xs font-medium text-foreground/80'>{persona.username}</span>
                  <span className='text-[11px] leading-snug text-muted-foreground'>{persona.role}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {DEV_BYPASS && (
          <div className='flex flex-col gap-2 rounded-lg border border-dashed border-primary/60 p-3'>
            <p className='text-xs font-semibold uppercase tracking-wider text-primary'>Dev quick sign-in</p>
            <div className='flex flex-wrap gap-2'>
              {DEV_ACCOUNTS.map((account) => (
                <Button key={account.email} type='button' size='sm' variant='secondary' disabled={pending} onClick={() => submit(account)}>
                  {account.username}
                </Button>
              ))}
            </div>
          </div>
        )}

        {live && (
          <div role='tablist' aria-label='Sign-in method' className='grid grid-cols-3 gap-1 rounded-lg bg-muted p-1'>
            {MODES.map((item) => (
              <button
                key={item.value}
                type='button'
                role='tab'
                aria-selected={mode === item.value}
                onClick={() => switchMode(item.value)}
                className={cn(
                  'rounded-md px-2 py-1.5 text-xs font-medium transition-colors sm:text-sm',
                  mode === item.value ? 'bg-background shadow-sm' : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
        )}

        {!configured ? (
          <p role='alert' className='text-sm text-muted-foreground'>
            Accounts are not available yet: the site owner still needs to connect Supabase.
          </p>
        ) : (
          <form onSubmit={handleSubmit} className='flex flex-col gap-4'>
            {(!live || mode === 'signup') && (
              <div className='flex flex-col gap-2'>
                <Label htmlFor='sign-in-name'>Name</Label>
                <Input id='sign-in-name' name='username' required maxLength={20} autoComplete='name' />
              </div>
            )}
            <div className='flex flex-col gap-2'>
              <Label htmlFor='sign-in-email'>Email</Label>
              <Input id='sign-in-email' name='email' type='email' required autoComplete='email' />
            </div>
            {live && (mode === 'password' || mode === 'signup') && (
              <div className='flex flex-col gap-2'>
                <div className='flex items-center justify-between'>
                  <Label htmlFor='sign-in-password'>Password</Label>
                  {mode === 'password' && (
                    <button type='button' className='text-xs text-muted-foreground underline-offset-2 hover:underline' onClick={() => switchMode('reset')}>
                      Forgot password?
                    </button>
                  )}
                </div>
                <Input
                  id='sign-in-password'
                  name='password'
                  type='password'
                  required
                  minLength={mode === 'signup' ? 8 : undefined}
                  autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                />
              </div>
            )}
            {live && mode === 'signup' && (
              <label className='flex items-start gap-2 text-sm text-muted-foreground'>
                <input type='checkbox' name='acceptedTerms' required className='mt-1' />
                <span>
                  I agree to the <LegalLinks />.
                </span>
              </label>
            )}
            {live && mode === 'magic' && (
              <p className='text-xs text-muted-foreground'>
                We email you a one-time link. New here? The link creates your account, and by using it you agree to the{' '}
                <LegalLinks />.
              </p>
            )}
            {!live && (
              <p className='text-xs text-muted-foreground'>
                By continuing you agree to the <LegalLinks />.
              </p>
            )}
            {notice && (
              <p role='status' className='text-sm text-primary'>
                {notice}
              </p>
            )}
            {error && (
              <p role='alert' className='text-sm text-destructive'>
                {error}
              </p>
            )}
            <DialogFooter>
              <Button type='button' variant='ghost' onClick={() => (mode === 'reset' ? switchMode('password') : onOpenChange(false))}>
                {mode === 'reset' ? 'Back' : 'Cancel'}
              </Button>
              <Button type='submit' disabled={pending}>
                {pending
                  ? 'Please wait…'
                  : !live
                    ? 'Continue'
                    : { password: 'Sign in', signup: 'Create account', magic: 'Send link', reset: 'Send reset link' }[mode]}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default SignInDialog;
