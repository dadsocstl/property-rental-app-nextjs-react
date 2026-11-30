'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { listMyCriteria, saveCriteria, deleteCriteria } from '@/lib/offmarket';
import { dollarsToCents } from '@/components/offmarket/money';

const blank = { intent: 'buy', label: '', state: 'MO', cities: 'St. Louis', counties: '', zipcodes: '', min_price: '', max_price: '', min_beds: '', min_baths: '', min_square_feet: '', property_types: '' };

export default function CriteriaForm() {
  const [rows, setRows] = useState([]);
  const [form, setForm] = useState(blank);
  const [error, setError] = useState('');

  async function load() {
    setRows(await listMyCriteria());
  }
  useEffect(() => { load().catch((err) => setError(err.message)); }, []);

  const set = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));
  const split = (value) => String(value ?? '').split(',').map((part) => part.trim()).filter(Boolean);

  async function onSubmit(event) {
    event.preventDefault();
    setError('');
    try {
      await saveCriteria({
        intent: form.intent,
        label: form.label,
        state: form.state,
        cities: split(form.cities),
        counties: split(form.counties),
        zipcodes: split(form.zipcodes),
        min_price_cents: dollarsToCents(form.min_price),
        max_price_cents: dollarsToCents(form.max_price),
        min_beds: form.min_beds ? Number(form.min_beds) : null,
        min_baths: form.min_baths ? Number(form.min_baths) : null,
        min_square_feet: form.min_square_feet ? Number(form.min_square_feet) : null,
        property_types: split(form.property_types),
      });
      setForm(blank);
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className='space-y-8'>
      <div>
        <p className='text-xs font-semibold uppercase tracking-wider text-primary'>Off-market</p>
        <h1 className='mt-2 font-display text-4xl font-bold'>Save a search</h1>
        <p className='mt-3 max-w-2xl text-pretty leading-relaxed text-muted-foreground'>
          We match you with public owner listings and with private Make Me Move posts that fit. Search filters do not
          include race, color, national origin, religion, sex, familial status, disability, or any other protected class.
        </p>
      </div>
      <form className='grid gap-4 rounded-xl border border-border/70 bg-card p-5 sm:grid-cols-2' onSubmit={onSubmit}>
        <div className='space-y-1.5'>
          <Label htmlFor='intent'>I am looking to</Label>
          <select id='intent' className='flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm' value={form.intent} onChange={set('intent')}>
            <option value='buy'>Buy</option>
            <option value='rent'>Rent</option>
          </select>
        </div>
        <div className='space-y-1.5'>
          <Label htmlFor='label'>Name</Label>
          <Input id='label' value={form.label} onChange={set('label')} placeholder='St. Louis starter home' />
        </div>
        <div className='space-y-1.5 sm:col-span-2'>
          <Label htmlFor='cities'>Cities (comma separated)</Label>
          <Input id='cities' value={form.cities} onChange={set('cities')} placeholder='St. Louis, St. Charles' />
        </div>
        <div className='space-y-1.5'>
          <Label htmlFor='counties'>Counties (comma separated)</Label>
          <Input id='counties' value={form.counties} onChange={set('counties')} placeholder='St. Louis County' />
        </div>
        <div className='space-y-1.5'>
          <Label htmlFor='zipcodes'>ZIP codes (comma separated)</Label>
          <Input id='zipcodes' value={form.zipcodes} onChange={set('zipcodes')} />
        </div>
        <div className='space-y-1.5'>
          <Label htmlFor='min_price'>Minimum price or rent ($)</Label>
          <Input id='min_price' inputMode='decimal' value={form.min_price} onChange={set('min_price')} />
        </div>
        <div className='space-y-1.5'>
          <Label htmlFor='max_price'>Maximum price or rent ($)</Label>
          <Input id='max_price' inputMode='decimal' value={form.max_price} onChange={set('max_price')} />
        </div>
        <div className='space-y-1.5'>
          <Label htmlFor='min_beds'>Minimum beds</Label>
          <Input id='min_beds' inputMode='numeric' value={form.min_beds} onChange={set('min_beds')} />
        </div>
        <div className='space-y-1.5'>
          <Label htmlFor='min_baths'>Minimum baths</Label>
          <Input id='min_baths' inputMode='decimal' value={form.min_baths} onChange={set('min_baths')} />
        </div>
        {error ? <p className='sm:col-span-2 text-sm text-destructive'>{error}</p> : null}
        <div className='sm:col-span-2'>
          <Button type='submit'>Save and match</Button>
        </div>
      </form>
      <section className='space-y-3'>
        <h2 className='font-display text-xl font-semibold'>Your searches</h2>
        {rows.length ? (
          <ul className='space-y-2'>
            {rows.map((row) => (
              <li key={row.id} className='flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 p-3 text-sm'>
                <span>
                  {row.label} · {row.intent} · {(row.cities || []).join(', ') || row.state}
                  {row.is_sample ? ' · Sample' : ''}
                </span>
                <Button type='button' variant='outline' size='sm' onClick={() => deleteCriteria(row.id).then(load)}>Remove</Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className='text-sm text-muted-foreground'>No saved searches yet.</p>
        )}
        <p className='text-sm'><Link href='/off-market/matches' className='underline'>See your matches</Link></p>
      </section>
    </div>
  );
}
