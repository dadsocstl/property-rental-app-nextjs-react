'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { listMyMatches, consentToMatch, declineMatch, reportAbuse } from '@/lib/offmarket';
import { Button } from '@/components/ui/button';

export default function MatchesView() {
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');

  async function load() {
    setRows(await listMyMatches());
  }
  useEffect(() => { load().catch((err) => setError(err.message)); }, []);

  async function act(id, fn) {
    setError('');
    try {
      await fn(id);
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className='space-y-6'>
      <div>
        <p className='text-xs font-semibold uppercase tracking-wider text-primary'>Off-market</p>
        <h1 className='mt-2 font-display text-4xl font-bold'>Your matches</h1>
        <p className='mt-3 max-w-2xl text-pretty leading-relaxed text-muted-foreground'>
          Opt in to share a private Make Me Move price and contact details. Messages stay in the app until you both
          agree. We never hand the conversation to an agent.
        </p>
      </div>
      {error ? <p className='text-sm text-destructive'>{error}</p> : null}
      {rows.length ? (
        <ul className='space-y-4'>
          {rows.map((match) => (
            <li key={match.id} className='rounded-xl border border-border/70 bg-card p-5'>
              <p className='text-xs uppercase tracking-wider text-muted-foreground'>
                {match.role === 'owner' ? 'Seeker match' : 'Listing match'} · {match.listing?.kind === 'make_me_move' ? 'Make Me Move' : 'FSBO'}
                {match.is_sample || match.listing?.is_sample ? ' · Sample' : ''}
              </p>
              <h2 className='mt-1 font-display text-xl font-semibold'>{match.listing?.title}</h2>
              <p className='text-sm text-muted-foreground'>{match.listing?.city}, {match.listing?.state}</p>
              <p className='mt-2 text-sm'>{match.mutual ? 'Both of you have opted in.' : match.role === 'owner' ? (match.owner_consented ? 'Waiting for the seeker.' : 'They are waiting for you to opt in.') : (match.seeker_consented ? 'Waiting for the owner.' : 'Opt in to see the private price and contact details.')}</p>
              <div className='mt-4 flex flex-wrap gap-2'>
                <Button asChild><Link href={`/off-market/matches/${match.id}`}>Open conversation</Link></Button>
                {!match.mutual ? <Button type='button' variant='outline' onClick={() => act(match.id, consentToMatch)}>Opt in</Button> : null}
                <Button type='button' variant='outline' onClick={() => act(match.id, declineMatch)}>Decline</Button>
                <Button type='button' variant='ghost' onClick={() => reportAbuse({ matchId: match.id, subjectUserId: match.role === 'owner' ? match.seeker_user_id : match.owner_user_id, reason: 'Reported from matches list' }).catch((err) => setError(err.message))}>Report</Button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className='text-sm text-muted-foreground'>No open matches. <Link href='/off-market/criteria' className='underline'>Save a search</Link> or <Link href='/off-market/new' className='underline'>post a listing</Link>.</p>
      )}
    </div>
  );
}
