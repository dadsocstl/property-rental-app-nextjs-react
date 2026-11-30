'use client';

import { DEMO_LOGIN_ENABLED, DEMO_PERSONAS } from '@/lib/demo';
import { Building2, HardHat, KeyRound } from 'lucide-react';
import { useState } from 'react';

const ICONS = { landlord: Building2, tenant: KeyRound, contractor: HardHat };

/** Persona cards that start a server-side demo session. Passwords never leave the server. */
export default function DemoTryCards({ onPick, roles = ['landlord', 'tenant', 'contractor'] }) {
  const [pending, setPending] = useState(null);
  const [error, setError] = useState('');
  if (!DEMO_LOGIN_ENABLED) return null;

  const profiles = DEMO_PERSONAS.filter((item) => roles.includes(item.id));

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
      <div className={`grid gap-2 ${profiles.length > 2 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
        {profiles.map((profile) => {
          const Icon = ICONS[profile.id] ?? KeyRound;
          return (
            <button
              key={profile.id}
              type='button'
              disabled={Boolean(pending)}
              onClick={() => pick(profile.id)}
              className='flex flex-col items-start gap-1 rounded-lg border border-border/80 bg-background p-3 text-left transition-colors hover:border-primary/60 hover:bg-primary/5 disabled:opacity-60'
            >
              <span className='flex items-center gap-2 text-sm font-semibold'>
                <Icon className='size-4 text-primary' aria-hidden='true' />
                {profile.name}
              </span>
              <span className='text-xs font-medium text-foreground/80'>{profile.username}</span>
              <span className='text-xs text-muted-foreground'>{pending === profile.id ? 'Signing in…' : profile.role}</span>
            </button>
          );
        })}
      </div>
      {error && (
        <p role='alert' className='text-sm text-destructive'>
          {error}
        </p>
      )}
    </div>
  );
}
