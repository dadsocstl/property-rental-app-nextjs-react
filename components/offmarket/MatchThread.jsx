'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { getMatch, listMessages, sendMessage, consentToMatch, declineMatch, blockUser, reportAbuse, fairHousingCheck } from '@/lib/offmarket';
import { dollars } from '@/lib/offmarket/net-sheet';
import { useSession } from '@/context/SessionContext';

export default function MatchThread({ matchId }) {
  const { session } = useSession();
  const [match, setMatch] = useState(null);
  const [messages, setMessages] = useState([]);
  const [body, setBody] = useState('');
  const [error, setError] = useState('');
  const screen = fairHousingCheck(body);

  async function load() {
    const next = await getMatch(matchId);
    setMatch(next);
    setMessages(await listMessages(matchId));
  }
  // The initial load depends only on the route / session, not on the function identity.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load().catch((err) => setError(err.message)); }, [matchId]);

  async function onSend(event) {
    event.preventDefault();
    setError('');
    if (!screen.ok) {
      setError(screen.message);
      return;
    }
    try {
      await sendMessage(matchId, body);
      setBody('');
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  if (!match) return <p className='text-sm text-muted-foreground'>{error || 'Loading…'}</p>;
  const counterpart = match.role === 'owner' ? match.seeker_user_id : match.owner_user_id;
  const price = match.listing?.terms?.move_price_cents ?? match.listing?.list_price_cents ?? match.listing?.rent_cents;

  return (
    <div className='space-y-6'>
      <p className='text-sm'><Link href='/off-market/matches' className='text-muted-foreground hover:underline'>← All matches</Link></p>
      <div>
        <h1 className='font-display text-3xl font-bold'>{match.listing?.title}</h1>
        <p className='text-muted-foreground'>{match.listing?.city}, {match.listing?.state}</p>
        <p className='mt-2 text-lg font-semibold tabular-nums'>
          {price != null ? dollars(price) : 'Price is shared after you both opt in'}
        </p>
        {match.listing?.terms?.contact_email ? (
          <p className='mt-1 text-sm'>Contact: {match.listing.terms.contact_email}{match.listing.terms.contact_phone ? ` · ${match.listing.terms.contact_phone}` : ''}</p>
        ) : (
          <p className='mt-1 text-sm text-muted-foreground'>Contact details stay hidden until both of you opt in.</p>
        )}
      </div>
      <div className='flex flex-wrap gap-2'>
        {!match.mutual ? <Button type='button' onClick={() => consentToMatch(matchId).then(load)}>Opt in</Button> : null}
        <Button type='button' variant='outline' onClick={() => declineMatch(matchId).then(() => history.back())}>Decline</Button>
        <Button type='button' variant='outline' onClick={() => blockUser(counterpart, 'Blocked from a match thread').then(() => history.back())}>Block</Button>
        <Button type='button' variant='ghost' onClick={() => reportAbuse({ matchId, subjectUserId: counterpart, reason: 'Reported from a match thread' }).catch((err) => setError(err.message))}>Report</Button>
      </div>
      <ol className='space-y-3'>
        {messages.map((message) => (
          <li key={message.id} className={`max-w-xl rounded-lg border border-border/70 p-3 text-sm ${message.sender === session?.user?.id ? 'ml-auto bg-secondary/50' : 'bg-card'}`}>
            <p>{message.body}</p>
            <p className='mt-1 text-xs text-muted-foreground'>{String(message.created_at)}</p>
          </li>
        ))}
      </ol>
      <form className='space-y-2' onSubmit={onSend}>
        <Textarea value={body} onChange={(event) => setBody(event.target.value)} rows={4} placeholder='Write a message. Do not include discriminatory conditions.' />
        {!screen.ok ? <p className='text-sm text-destructive'>{screen.message}</p> : null}
        {error ? <p className='text-sm text-destructive'>{error}</p> : null}
        <Button type='submit' disabled={!screen.ok || !body.trim()}>Send</Button>
      </form>
    </div>
  );
}
