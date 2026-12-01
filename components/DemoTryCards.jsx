'use client';

import { DEMO_LOGIN_ENABLED, DEMO_PERSONAS } from '@/lib/demo';
import { Building2, HardHat, KeyRound } from 'lucide-react';
import { useState } from 'react';

const ICONS = { landlord: Building2, tenant: KeyRound, contractor: HardHat };

function PersonaButton({ profile, pending, onPick, prominent }) {
  const Icon = ICONS[profile.id] ?? KeyRound;
  const busy = pending === profile.id;
  return (
    <button
      type='button'
      disabled={Boolean(pending)}
      onClick={() => onPick(profile.id)}
      className={
        prominent
          ? 'flex flex-col items-start gap-1 rounded-lg border border-border/80 bg-background p-4 text-left transition-colors hover:border-primary/60 hover:bg-primary/5 disabled:opacity-60'
          : 'flex w-full items-center gap-3 rounded-md border border-dashed border-border/70 bg-background/60 px-3 py-2 text-left transition-colors hover:border-primary/50 hover:bg-primary/5 disabled:opacity-60'
      }
    >
      <span className={`flex items-center gap-2 ${prominent ? 'text-base font-semibold' : 'text-sm font-medium text-muted-foreground'}`}>
        <Icon className={prominent ? 'size-5 text-primary' : 'size-4 text-muted-foreground'} aria-hidden='true' />
        {profile.loginLabel}
      </span>
      <span className={`text-xs text-muted-foreground ${prominent ? '' : 'ml-auto'}`}>{profile.username}</span>
      {busy && <span className='text-xs text-muted-foreground'>Signing in…</span>}
    </button>
  );
}

/** Persona cards that start a server-side demo session. Passwords never leave the server. */
export default function DemoTryCards({ onPick, roles = ['landlord', 'tenant', 'contractor'] }) {
  const [pending, setPending] = useState(null);
  const [error, setError] = useState('');
  if (!DEMO_LOGIN_ENABLED) return null;

  const profiles = DEMO_PERSONAS.filter((item) => roles.includes(item.id));
  const primary = profiles.filter((item) => item.id === 'landlord' || item.id === 'tenant');
  const secondary = profiles.filter((item) => item.id === 'contractor');

  async function pick(id) {
    setPending(id);
    setError('');
    try {
      await onPick(id);
    } catch (err) {
      setError(err.message || 'Could not start the demo');
    } finally {
      setPending(null);
    }
  }

  return (
    <div className='flex flex-col gap-3'>
      <div>
        <p className='text-xs font-semibold uppercase tracking-wider text-primary'>Try the demo</p>
        <p className='text-sm text-muted-foreground'>
          Explore a fully linked sample property as a landlord or a tenant. No real payments, identity checks, email or
          SMS are sent.
        </p>
      </div>
      {primary.length > 0 && (
        <div className={`grid gap-2 ${primary.length > 1 ? 'sm:grid-cols-2' : ''}`}>
          {primary.map((profile) => (
            <PersonaButton key={profile.id} profile={profile} pending={pending} onPick={pick} prominent />
          ))}
        </div>
      )}
      {secondary.length > 0 && (
        <div className='flex flex-col gap-2'>
          {secondary.map((profile) => (
            <PersonaButton key={profile.id} profile={profile} pending={pending} onPick={pick} prominent={false} />
          ))}
        </div>
      )}
      {error && (
        <p role='alert' className='text-sm text-destructive'>
          {error}
        </p>
      )}
    </div>
  );
}
