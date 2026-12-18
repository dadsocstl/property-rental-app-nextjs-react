'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { createListing, updateListing, setListingStatus, submitVerification, fairHousingCheck } from '@/lib/offmarket';
import { dollarsToCents, centsToInput } from '@/components/offmarket/money';
import Disclaimer from '@/components/offmarket/Disclaimer';
import Link from 'next/link';

const empty = {
  kind: 'fsbo',
  intent: 'sale',
  title: '',
  description: '',
  property_type: 'House',
  beds: '3',
  baths: '2',
  square_feet: '',
  year_built: '',
  street: '',
  city: '',
  state: 'MO',
  zipcode: '',
  county: 'St. Louis County',
  neighborhood: '',
  list_price: '',
  rent: '',
  move_price: '',
  available_on: '',
  contact_email: '',
  contact_phone: '',
  notes: '',
};

export default function ListingForm({ listing, onSaved } = {}) {
  const router = useRouter();
  const [form, setForm] = useState(() =>
    listing
      ? {
          kind: listing.kind,
          intent: listing.intent,
          title: listing.title ?? '',
          description: listing.description ?? '',
          property_type: listing.property_type ?? 'House',
          beds: String(listing.beds ?? ''),
          baths: String(listing.baths ?? ''),
          square_feet: listing.square_feet != null ? String(listing.square_feet) : '',
          year_built: listing.year_built != null ? String(listing.year_built) : '',
          street: listing.street || listing.terms?.street || '',
          city: listing.city ?? '',
          state: listing.state ?? 'MO',
          zipcode: listing.zipcode ?? '',
          county: listing.county ?? '',
          neighborhood: listing.neighborhood ?? '',
          list_price: centsToInput(listing.list_price_cents),
          rent: centsToInput(listing.rent_cents),
          move_price: centsToInput(listing.terms?.move_price_cents),
          available_on: listing.available_on ?? '',
          contact_email: listing.terms?.contact_email ?? '',
          contact_phone: listing.terms?.contact_phone ?? '',
          notes: listing.terms?.notes ?? '',
        }
      : empty
  );
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const screen = fairHousingCheck(`${form.title} ${form.description}`);

  const set = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));

  function payload() {
    return {
      kind: form.kind,
      intent: form.intent,
      title: form.title,
      description: form.description,
      property_type: form.property_type,
      beds: Number(form.beds) || 0,
      baths: Number(form.baths) || 0,
      square_feet: form.square_feet ? Number(form.square_feet) : null,
      year_built: form.year_built ? Number(form.year_built) : null,
      street: form.street,
      city: form.city,
      state: form.state,
      zipcode: form.zipcode,
      county: form.county,
      neighborhood: form.neighborhood,
      list_price_cents: dollarsToCents(form.list_price),
      rent_cents: dollarsToCents(form.rent),
      move_price_cents: dollarsToCents(form.move_price),
      available_on: form.available_on || null,
      contact_email: form.contact_email,
      contact_phone: form.contact_phone,
      notes: form.notes,
    };
  }

  async function onSubmit(status) {
    setError('');
    if (!screen.ok) {
      setError(screen.message);
      return;
    }
    setPending(true);
    try {
      const body = { ...payload(), status };
      const saved = listing ? await updateListing(listing.id, body) : await createListing(body);
      if (onSaved) {
        await onSaved(saved);
      } else {
        router.push(`/off-market/${saved.id}`);
        router.refresh();
      }
    } catch (err) {
      setError(err.message || 'Could not save the listing.');
    } finally {
      setPending(false);
    }
  }

  async function onWithdraw() {
    setPending(true);
    try {
      await setListingStatus(listing.id, 'withdrawn');
      router.refresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setPending(false);
    }
  }

  return (
    <form className='space-y-6' onSubmit={(event) => { event.preventDefault(); onSubmit(listing?.status === 'active' ? 'active' : 'draft'); }}>
      <div className='grid gap-4 sm:grid-cols-2'>
        <div className='space-y-1.5'>
          <Label htmlFor='kind'>Listing type</Label>
          <select id='kind' className='flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm' value={form.kind} onChange={set('kind')}>
            <option value='fsbo'>For sale / rent by owner (public)</option>
            <option value='make_me_move'>Make Me Move (private price, visible only to matched seekers)</option>
          </select>
        </div>
        <div className='space-y-1.5'>
          <Label htmlFor='intent'>I want to</Label>
          <select id='intent' className='flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm' value={form.intent} onChange={set('intent')}>
            <option value='sale'>Sell</option>
            <option value='rent'>Rent out</option>
          </select>
        </div>
      </div>
      <div className='space-y-1.5'>
        <Label htmlFor='title'>Title</Label>
        <Input id='title' value={form.title} onChange={set('title')} required maxLength={120} />
      </div>
      <div className='space-y-1.5'>
        <Label htmlFor='description'>Description</Label>
        <Textarea id='description' value={form.description} onChange={set('description')} rows={5} />
        <p className='text-xs text-muted-foreground'>
          Do not mention race, color, national origin, religion, sex, familial status, or disability as a preference or
          limitation. This automated check is not legal advice.
        </p>
        {!screen.ok ? <p className='text-sm text-destructive'>{screen.message}</p> : null}
      </div>
      <div className='grid gap-4 sm:grid-cols-3'>
        <div className='space-y-1.5'>
          <Label htmlFor='property_type'>Type</Label>
          <Input id='property_type' value={form.property_type} onChange={set('property_type')} />
        </div>
        <div className='space-y-1.5'>
          <Label htmlFor='beds'>Beds</Label>
          <Input id='beds' inputMode='numeric' value={form.beds} onChange={set('beds')} />
        </div>
        <div className='space-y-1.5'>
          <Label htmlFor='baths'>Baths</Label>
          <Input id='baths' inputMode='decimal' value={form.baths} onChange={set('baths')} />
        </div>
      </div>
      <div className='grid gap-4 sm:grid-cols-2'>
        <div className='space-y-1.5'>
          <Label htmlFor='street'>Street</Label>
          <Input id='street' value={form.street} onChange={set('street')} />
          {form.kind === 'make_me_move' ? (
            <p className='text-xs text-muted-foreground'>The street address stays private until you and a matched seeker both opt in.</p>
          ) : null}
        </div>
        <div className='space-y-1.5'>
          <Label htmlFor='city'>City</Label>
          <Input id='city' value={form.city} onChange={set('city')} required placeholder='St. Louis' />
        </div>
        <div className='space-y-1.5'>
          <Label htmlFor='state'>State</Label>
          <Input id='state' value={form.state} onChange={set('state')} maxLength={2} />
        </div>
        <div className='space-y-1.5'>
          <Label htmlFor='zipcode'>ZIP</Label>
          <Input id='zipcode' value={form.zipcode} onChange={set('zipcode')} />
        </div>
        <div className='space-y-1.5'>
          <Label htmlFor='county'>County</Label>
          <select id='county' className='flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm' value={form.county} onChange={set('county')}>
            <option value='St. Louis County'>St. Louis County</option>
            <option value='St. Charles County'>St. Charles County</option>
            <option value='St. Louis City'>St. Louis City</option>
            <option value=''>Other / not sure</option>
          </select>
        </div>
        <div className='space-y-1.5'>
          <Label htmlFor='neighborhood'>Neighborhood (optional)</Label>
          <Input id='neighborhood' value={form.neighborhood} onChange={set('neighborhood')} />
        </div>
      </div>
      {form.kind === 'fsbo' && form.intent === 'sale' ? (
        <div className='space-y-1.5'>
          <Label htmlFor='list_price'>Asking price ($)</Label>
          <Input id='list_price' inputMode='decimal' value={form.list_price} onChange={set('list_price')} />
        </div>
      ) : null}
      {form.kind === 'fsbo' && form.intent === 'rent' ? (
        <div className='space-y-1.5'>
          <Label htmlFor='rent'>Monthly rent ($)</Label>
          <Input id='rent' inputMode='decimal' value={form.rent} onChange={set('rent')} />
        </div>
      ) : null}
      {form.kind === 'make_me_move' ? (
        <div className='space-y-1.5'>
          <Label htmlFor='move_price'>Make Me Move price ($)</Label>
          <Input id='move_price' inputMode='decimal' value={form.move_price} onChange={set('move_price')} />
          <p className='text-xs text-muted-foreground'>This price is visible only to you and to seekers after both of you opt in.</p>
        </div>
      ) : null}
      <div className='grid gap-4 sm:grid-cols-2'>
        <div className='space-y-1.5'>
          <Label htmlFor='contact_email'>Contact email (hidden until both sides opt in)</Label>
          <Input id='contact_email' type='email' value={form.contact_email} onChange={set('contact_email')} />
        </div>
        <div className='space-y-1.5'>
          <Label htmlFor='contact_phone'>Contact phone (hidden until both sides opt in)</Label>
          <Input id='contact_phone' value={form.contact_phone} onChange={set('contact_phone')} />
        </div>
      </div>
      <Disclaimer />
      <p className='text-xs leading-relaxed text-muted-foreground'>
        Owners selling or leasing their own property are generally exempt from Missouri broker licensing (RSMo §
        339.010.9(1)). Timeless Carat Properties does not act as a broker, does not route inquiries through agents, and
        does not take a commission contingent on a sale or lease. See{' '}
        <Link href='/off-market/licensing' className='underline'>the licensing note</Link>.
      </p>
      {error ? <p className='text-sm text-destructive'>{error}</p> : null}
      <div className='flex flex-wrap gap-2'>
        <Button type='submit' disabled={pending || !screen.ok}>Save draft</Button>
        <Button type='button' disabled={pending || !screen.ok} onClick={() => onSubmit('active')}>Publish</Button>
        {listing?.status === 'active' ? (
          <Button type='button' variant='outline' disabled={pending} onClick={onWithdraw}>Withdraw</Button>
        ) : null}
      </div>
    </form>
  );
}
