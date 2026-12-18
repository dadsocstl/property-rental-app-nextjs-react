'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { deleteListing, getListing, listMyListings, submitVerification, listMyVerifications } from '@/lib/offmarket';
import { dollars } from '@/lib/offmarket/net-sheet';
import ListingForm from '@/components/offmarket/ListingForm';
import { useSession } from '@/context/SessionContext';

export default function ListingDetail({ listingId }) {
  const router = useRouter();
  const { session, openSignIn } = useSession();
  const [deleting, setDeleting] = useState(false);
  const [listing, setListing] = useState(null);
  const [mine, setMine] = useState(false);
  const [editing, setEditing] = useState(false);
  const [verifications, setVerifications] = useState([]);
  const [error, setError] = useState('');
  const [docId, setDocId] = useState('');

  async function load() {
    setError('');
    try {
      const row = await getListing(listingId);
      setListing(row);
      if (session) {
        const own = await listMyListings();
        setMine(own.some((item) => item.id === listingId));
        if (own.some((item) => item.id === listingId)) {
          setVerifications(await listMyVerifications(listingId));
        }
      }
    } catch (err) {
      setError(err.message);
    }
  }

  // The initial load depends only on the route / session, not on the function identity.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [listingId, session]);

  if (error) return <p className='text-sm text-destructive'>{error}</p>;
  if (!listing) return <p className='text-sm text-muted-foreground'>Loading…</p>;

  const price = listing.intent === 'rent' ? listing.rent_cents : listing.list_price_cents;
  const privatePrice = listing.terms?.move_price_cents;

  async function onVerify(event) {
    event.preventDefault();
    try {
      await submitVerification(listing.id, docId || null);
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function onDelete() {
    if (!window.confirm(`Delete listing “${listing.title}”? This removes its matches and cannot be undone.`)) return;
    setDeleting(true);
    setError('');
    try {
      await deleteListing(listing.id);
      router.push('/off-market');
      router.refresh();
    } catch (err) {
      setError(err.message || 'Could not delete the listing.');
      setDeleting(false);
    }
  }

  return (
    <div className='space-y-8'>
      <p className='text-xs font-semibold uppercase tracking-wider text-primary'>
        {listing.kind === 'make_me_move' ? 'Make Me Move' : 'For sale / rent by owner'}
        {listing.is_sample ? ' · Sample' : ''}
      </p>
      <div className='flex flex-wrap items-start justify-between gap-4'>
        <div>
          <h1 className='font-display text-4xl font-bold'>{listing.title}</h1>
          <p className='mt-2 text-muted-foreground'>
            {listing.street ? `${listing.street}, ` : ''}
            {listing.city}, {listing.state} {listing.zipcode}
            {listing.neighborhood ? ` · ${listing.neighborhood}` : ''}
          </p>
        </div>
        {mine ? (
          <div className='flex flex-wrap gap-2'>
            <Button type='button' variant='outline' onClick={() => setEditing((value) => !value)}>{editing ? 'Close editor' : 'Edit'}</Button>
            <Button asChild variant='outline'><Link href='/sell'>Estimate proceeds</Link></Button>
            <Button type='button' variant='destructive' disabled={deleting} onClick={onDelete}>{deleting ? 'Deleting…' : 'Delete'}</Button>
          </div>
        ) : (
          <Button asChild><Link href='/off-market/criteria'>Save a search to match</Link></Button>
        )}
      </div>
      <p className='text-2xl font-semibold tabular-nums'>
        {privatePrice != null ? dollars(privatePrice) : price != null ? dollars(price) : 'Price shared after both sides opt in'}
        {listing.intent === 'rent' && (privatePrice != null || price != null) ? ' / mo' : ''}
      </p>
      <p className='text-sm'>
        {listing.beds} bed · {listing.baths} bath
        {listing.square_feet ? ` · ${listing.square_feet.toLocaleString()} sq ft` : ''}
        {listing.year_built ? ` · Built ${listing.year_built}` : ''}
      </p>
      <p className='text-sm'>
        Ownership: {listing.ownership_status === 'verified' ? 'Verified by a platform administrator' : listing.ownership_status === 'pending' ? 'Verification under review' : 'Not yet verified'}
      </p>
      {listing.description ? <p className='max-w-3xl leading-relaxed'>{listing.description}</p> : null}
      {listing.terms?.contact_email || listing.terms?.contact_phone ? (
        <div className='rounded-lg border border-border/70 bg-card p-4 text-sm'>
          <p className='font-medium'>Contact (shared after both of you opted in)</p>
          {listing.terms.contact_email ? <p>{listing.terms.contact_email}</p> : null}
          {listing.terms.contact_phone ? <p>{listing.terms.contact_phone}</p> : null}
        </div>
      ) : (
        <p className='text-sm text-muted-foreground'>
          Contact details stay hidden until both sides opt in on a match. Use{' '}
          <Link href='/off-market/matches' className='underline'>in-app messages</Link> first.
        </p>
      )}

      {mine && editing ? (
        <ListingForm
          listing={listing}
          onSaved={async () => {
            setEditing(false);
            await load();
          }}
        />
      ) : null}

      {mine ? (
        <section className='space-y-3 rounded-xl border border-border/70 bg-card p-5'>
          <h2 className='font-display text-xl font-semibold'>Verify ownership</h2>
          <p className='text-sm leading-relaxed text-muted-foreground'>
            Upload a deed or other proof of ownership in the{' '}
            <Link href='/admin/documents' className='underline'>document library</Link> (or your documents area), then
            paste its document id here. A platform administrator reviews it. Listings can stay up while a review is
            pending; buyers will see the verification status.
          </p>
          <form className='flex flex-wrap gap-2' onSubmit={onVerify}>
            <input
              className='flex h-10 min-w-56 flex-1 rounded-md border border-input bg-background px-3 text-sm'
              placeholder='Document id (optional)'
              value={docId}
              onChange={(event) => setDocId(event.target.value)}
            />
            <Button type='submit'>Submit for review</Button>
          </form>
          {verifications.length ? (
            <ul className='text-sm text-muted-foreground'>
              {verifications.map((row) => (
                <li key={row.id}>{row.status} · {String(row.created_at).slice(0, 10)}</li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}

      {!session ? (
        <p className='text-sm'>
          <button type='button' className='text-primary underline-offset-2 hover:underline' onClick={openSignIn}>Sign in</button> to message the owner through a match.
        </p>
      ) : null}
    </div>
  );
}
