'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { listPublicListings, listMyListings, listMyMatches } from '@/lib/offmarket';
import { dollars } from '@/lib/offmarket/net-sheet';
import { useSession } from '@/context/SessionContext';

function Card({ listing, href }) {
  const price = listing.intent === 'rent' ? listing.rent_cents : listing.list_price_cents;
  return (
    <Link href={href} className='block rounded-xl border border-border/70 bg-card p-5 shadow-sm transition hover:border-primary/40'>
      <p className='text-xs font-semibold uppercase tracking-wider text-muted-foreground'>
        {listing.kind === 'make_me_move' ? 'Make Me Move' : listing.intent === 'rent' ? 'For rent by owner' : 'For sale by owner'}
        {listing.is_sample ? ' · Sample' : ''}
        {listing.ownership_status === 'verified' ? ' · Ownership verified' : ''}
      </p>
      <h3 className='mt-2 font-display text-xl font-semibold'>{listing.title}</h3>
      <p className='mt-1 text-sm text-muted-foreground'>
        {listing.city}, {listing.state}
        {listing.neighborhood ? ` · ${listing.neighborhood}` : ''}
      </p>
      <p className='mt-3 text-sm'>
        {listing.beds} bed · {listing.baths} bath
        {listing.square_feet ? ` · ${listing.square_feet.toLocaleString()} sq ft` : ''}
      </p>
      {price ? <p className='mt-2 text-lg font-semibold tabular-nums'>{dollars(price)}{listing.intent === 'rent' ? ' / mo' : ''}</p> : (
        <p className='mt-2 text-sm text-muted-foreground'>Price shared after you both opt in</p>
      )}
    </Link>
  );
}

export default function MarketplaceView() {
  const { session, openSignIn } = useSession();
  const [intent, setIntent] = useState('sale');
  const [city, setCity] = useState('');
  const [listings, setListings] = useState([]);
  const [mine, setMine] = useState([]);
  const [matches, setMatches] = useState([]);
  const [error, setError] = useState('');

  async function load(nextIntent = intent, nextCity = city) {
    setError('');
    try {
      const rows = await listPublicListings({ intent: nextIntent, state: 'MO', city: nextCity || undefined });
      setListings(rows);
      if (session) {
        const [own, open] = await Promise.all([listMyListings(), listMyMatches()]);
        setMine(own);
        setMatches(open);
      }
    } catch (err) {
      setError(err.message || 'Could not load listings.');
    }
  }

  // The initial load depends only on the route / session, not on the function identity.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [session]);

  return (
    <div className='space-y-10'>
      <div className='flex flex-wrap items-end justify-between gap-4'>
        <div className='max-w-2xl'>
          <p className='text-xs font-semibold uppercase tracking-wider text-primary'>Off-market</p>
          <h1 className='mt-2 font-display text-4xl font-bold tracking-tight'>Owner-to-buyer and owner-to-renter</h1>
          <p className='mt-3 text-pretty leading-relaxed text-muted-foreground'>
            Browse for-sale-by-owner and for-rent-by-owner homes, or post a private Make Me Move price. Messages go
            directly between you and the other party. We do not route inquiries through agents, and we do not take a
            contingent commission.
          </p>
        </div>
        <div className='flex flex-wrap gap-2'>
          <Button asChild><Link href='/off-market/new'>Post a listing</Link></Button>
          <Button asChild variant='outline'><Link href='/off-market/criteria'>Save a search</Link></Button>
          <Button asChild variant='outline'><Link href='/sell'>Net-sheet calculator</Link></Button>
        </div>
      </div>

      <form
        className='flex flex-wrap items-end gap-3'
        onSubmit={(event) => { event.preventDefault(); load(); }}
      >
        <label className='space-y-1 text-sm'>
          <span className='text-muted-foreground'>Looking for</span>
          <select className='flex h-10 rounded-md border border-input bg-background px-3 text-sm' value={intent} onChange={(event) => { setIntent(event.target.value); load(event.target.value, city); }}>
            <option value='sale'>Homes for sale</option>
            <option value='rent'>Homes for rent</option>
          </select>
        </label>
        <label className='space-y-1 text-sm'>
          <span className='text-muted-foreground'>City</span>
          <Input value={city} onChange={(event) => setCity(event.target.value)} placeholder='St. Louis or St. Charles' />
        </label>
        <Button type='submit' variant='outline'>Search</Button>
      </form>
      {error ? <p className='text-sm text-destructive'>{error}</p> : null}

      <section className='space-y-4'>
        <h2 className='font-display text-2xl font-semibold'>Public owner listings</h2>
        {listings.length ? (
          <div className='grid gap-4 md:grid-cols-2'>
            {listings.map((listing) => <Card key={listing.id} listing={listing} href={`/off-market/${listing.id}`} />)}
          </div>
        ) : (
          <p className='text-sm text-muted-foreground'>No public owner listings match that search yet.</p>
        )}
      </section>

      {session ? (
        <>
          <section className='space-y-4'>
            <h2 className='font-display text-2xl font-semibold'>Your listings</h2>
            {mine.length ? (
              <div className='grid gap-4 md:grid-cols-2'>
                {mine.map((listing) => <Card key={listing.id} listing={listing} href={`/off-market/${listing.id}`} />)}
              </div>
            ) : (
              <p className='text-sm text-muted-foreground'>You have not posted a listing yet.</p>
            )}
          </section>
          <section className='space-y-4'>
            <div className='flex items-center justify-between'>
              <h2 className='font-display text-2xl font-semibold'>Your matches</h2>
              <Button asChild variant='outline' size='sm'><Link href='/off-market/matches'>Open inbox</Link></Button>
            </div>
            {matches.length ? (
              <ul className='space-y-2 text-sm'>
                {matches.map((match) => (
                  <li key={match.id}>
                    <Link href={`/off-market/matches/${match.id}`} className='hover:underline'>
                      {match.listing?.title} · {match.listing?.city}, {match.listing?.state} · {match.mutual ? 'both opted in' : 'awaiting opt-in'}
                      {match.is_sample || match.listing?.is_sample ? ' · Sample' : ''}
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className='text-muted-foreground text-sm'>No matches yet. Save a search to be notified when an owner’s listing fits.</p>
            )}
          </section>
        </>
      ) : (
        <p className='text-sm text-muted-foreground'>
          <button type='button' className='font-medium text-primary underline-offset-2 hover:underline' onClick={openSignIn}>
            Sign in
          </button>{' '}
          to post a listing, save a search, or see private Make Me Move matches.
        </p>
      )}
    </div>
  );
}
