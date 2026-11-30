'use client';

import FlatIcon from '@/components/FlatIcon';
import { StatusBadge } from '@/components/admin/primitives';
import PlaidLauncher from '@/components/renter/PlaidLauncher';
import { Button } from '@/components/ui/button';
import { postJson } from '@/lib/payments-client';
import { useRef, useState } from 'react';

const STATUS_COPY = {
  verified: 'Verified. The landlord sees the bank name, account type and last digits only.',
  pending: 'Waiting on micro-deposits. Plaid will ask you to confirm two small deposits in 1–2 business days.',
  expired: 'The deposit check expired. Link the account again.',
  failed: 'We could not verify that account. Try another checking or savings account.',
};

/**
 * Bank account verification with Plaid Auth. The server exchanges the public token, reads /auth/get and returns
 * only the institution, account type, last 4 digits and status; account and routing numbers never reach the browser.
 */
export default function BankVerifyStep({ applicationId, value, onChange, disabled }) {
  const [phase, setPhase] = useState('idle');
  const [token, setToken] = useState(null);
  const [error, setError] = useState(null);
  const busy = useRef(false);

  async function start() {
    setError(null);
    setPhase('creating');
    try {
      const { linkToken } = await postJson('/api/plaid/applicant/bank', { step: 'link', applicationId });
      setToken(linkToken);
      setPhase('linking');
    } catch (e) {
      setError(e.message);
      setPhase('idle');
    }
  }

  async function onLinked(publicToken, metadata) {
    if (busy.current) return;
    busy.current = true;
    setPhase('checking');
    try {
      const result = await postJson('/api/plaid/applicant/bank', {
        step: 'exchange',
        applicationId,
        publicToken,
        accountId: metadata?.accounts?.[0]?.id ?? metadata?.account_id ?? null,
        institution: metadata?.institution?.name ?? null,
      });
      onChange(result);
      if (result.status === 'failed') setError(STATUS_COPY.failed);
    } catch (e) {
      setError(e.message);
    } finally {
      busy.current = false;
      setToken(null);
      setPhase('idle');
    }
  }

  if (phase === 'linking' && token) {
    return (
      <PlaidLauncher
        token={token}
        onSuccess={onLinked}
        onExit={(exitError) => {
          if (exitError) setError(exitError.display_message ?? exitError.error_message ?? 'The connection was closed');
          setToken(null);
          setPhase('idle');
        }}
        title='Verify a bank account'
        description='Choose the checking or savings account you would pay rent from.'
        footnote='Handled by Plaid. We keep the bank name, account type and last 4 digits only.'
      />
    );
  }

  const done = value?.status && value.status !== 'not_started' && value.status !== 'failed';
  return (
    <section aria-labelledby='verify-bank' className='flex flex-col gap-3 rounded-xl border border-border/70 bg-card/40 p-4'>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <h3 id='verify-bank' className='flex items-center gap-2 font-display text-base font-bold'>
          <FlatIcon name='bank' className='text-primary' />
          Verify a bank account
        </h3>
        {value?.status && value.status !== 'not_started' && <StatusBadge status={value.status} />}
      </div>
      {done ? (
        <p className='text-sm'>
          {value.institution ?? 'Bank'} · {value.subtype ?? 'account'} ending <span className='tabular-nums'>••{value.mask ?? '—'}</span>
          {value.nameMatch && value.nameMatch !== 'unknown' && <span className='text-muted-foreground'> · name {value.nameMatch}</span>}
        </p>
      ) : (
        <p className='text-pretty text-sm leading-relaxed text-muted-foreground'>
          Optional. Shows the landlord you have a real bank account in your name. Plaid checks the account; we never see
          or store your full account or routing number.
        </p>
      )}
      {value?.status && STATUS_COPY[value.status] && value.status !== 'failed' && (
        <p className='text-xs text-muted-foreground'>{STATUS_COPY[value.status]}</p>
      )}
      {error && (
        <p role='alert' className='text-sm text-destructive'>
          {error}
        </p>
      )}
      <div>
        <Button type='button' variant={done ? 'outline' : 'default'} onClick={start} disabled={disabled || phase !== 'idle'}>
          <FlatIcon name='bank' />
          {phase === 'creating' ? 'Preparing…' : phase === 'checking' ? 'Checking with Plaid…' : done ? 'Use another account' : 'Verify with Plaid'}
        </Button>
      </div>
    </section>
  );
}
