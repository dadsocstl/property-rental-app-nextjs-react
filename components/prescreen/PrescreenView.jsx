'use client';

import RequireSession from '@/components/RequireSession';
import { Button } from '@/components/ui/button';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';

const PETS = { none: 'No pets', cats: 'Cats only', dogs: 'Dogs only', cats_and_dogs: 'Cats and dogs', all: 'Most pets' };
const dollars = (cents) => `$${(Number(cents ?? 0) / 100).toLocaleString('en-US')}`;
const when = (iso) => new Date(iso).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

async function call(url, options) {
  const response = await fetch(url, { cache: 'no-store', ...options, headers: { 'Content-Type': 'application/json' } });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error ?? 'Something went wrong');
  return body;
}

function Criteria({ criteria }) {
  const c = criteria ?? { min_income_to_rent: 3, occupants_per_bedroom: 2, extra_occupants: 1, pet_policy: 'cats_and_dogs', max_pets: 2, max_move_in_days: 90 };
  return (
    <div className='rounded-xl border border-border/70 bg-card/40 p-5 text-sm'>
      <h2 className='mb-2 font-semibold'>Published rental criteria (the same for every applicant)</h2>
      <ul className='list-disc space-y-1 pl-5 text-muted-foreground'>
        <li>Monthly income of at least {Number(c.min_income_to_rent)}× the rent you pay. All lawful income counts, including housing vouchers, benefits and support.</li>
        <li>Up to {c.occupants_per_bedroom} people per bedroom, plus {c.extra_occupants}.</li>
        <li>Pets: {PETS[c.pet_policy] ?? c.pet_policy}{c.pet_policy !== 'none' ? ` (up to ${c.max_pets})` : ''}. Assistance animals are not pets.</li>
        <li>Move-in within {c.max_move_in_days} days.</li>
      </ul>
      {c.notes && <p className='mt-2 text-muted-foreground'>{c.notes}</p>}
      <p className='mt-3 text-xs text-muted-foreground'>
        We never ask about or consider race, color, religion, sex, national origin, familial status, disability, or any other protected characteristic.
      </p>
    </div>
  );
}

function Slots({ prescreenId }) {
  const [state, setState] = useState({ loading: true });
  const [booked, setBooked] = useState(null);
  const load = useCallback(() => {
    call(`/api/automation/prescreen?prescreen=${prescreenId}`).then((data) => setState(data), (error) => setState({ error: error.message }));
  }, [prescreenId]);
  useEffect(load, [load]);
  if (booked) {
    return (
      <p role='status' className='rounded-xl border border-border/70 bg-card/40 p-5'>
        Your tour is booked for <strong>{when(booked.starts_at)}</strong>. You will find it in your notifications.
      </p>
    );
  }
  if (state.loading) return <p className='text-muted-foreground'>Loading tour times…</p>;
  if (state.error) return <p className='text-destructive'>{state.error}</p>;
  if (!state.slots?.length) return <p className='text-muted-foreground'>{state.message}</p>;
  return (
    <div className='flex flex-col gap-3'>
      <h2 className='font-semibold'>Pick a tour time</h2>
      <ul className='flex flex-wrap gap-2'>
        {state.slots.map((s) => (
          <li key={s.id}>
            <Button
              variant='outline'
              size='sm'
              onClick={() =>
                call('/api/automation/prescreen', { method: 'PUT', body: JSON.stringify({ prescreen_id: prescreenId, showing_id: s.id }) }).then(setBooked, (error) => {
                  setState((prev) => ({ ...prev, error: error.message }));
                  load();
                })
              }
            >
              {when(s.starts_at)}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function PrescreenView() {
  const params = useSearchParams();
  const propertyId = params.get('property');
  const unitParam = params.get('unit');
  const existing = params.get('prescreen');
  const [info, setInfo] = useState(null);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(existing ? { result: 'qualified', prescreen_id: Number(existing) } : null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    const q = new URLSearchParams();
    if (propertyId) q.set('property', propertyId);
    if (unitParam) q.set('unit', unitParam);
    call(`/api/automation/prescreen?${q}`).then(setInfo, (e) => setError(e.message));
  }, [propertyId, unitParam]);

  async function onSubmit(event) {
    event.preventDefault();
    const f = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    try {
      const petTypes = f.getAll('pet_types');
      setResult(
        await call('/api/automation/prescreen', {
          method: 'POST',
          body: JSON.stringify({
            unit_id: Number(f.get('unit_id')),
            move_in_date: f.get('move_in_date'),
            monthly_income: Number(f.get('monthly_income')),
            housing_assistance_monthly: f.get('housing_assistance_monthly') ? Number(f.get('housing_assistance_monthly')) : 0,
            pets_count: Number(f.get('pets_count') || 0),
            pet_types: petTypes,
            occupants: Number(f.get('occupants')),
          }),
        })
      );
    } catch (e) {
      setError(e.message);
    } finally {
      setPending(false);
    }
  }

  return (
    <RequireSession message='Sign in to check availability and book a tour'>
      <section className='container m-auto flex max-w-3xl flex-col gap-8 px-6 py-10'>
        <header className='flex flex-col gap-2'>
          <h1 className='text-balance font-display text-3xl font-bold'>Check availability & book a tour</h1>
          <p className='text-pretty text-muted-foreground'>Four quick questions against the published criteria. It takes about two minutes and does not affect your credit.</p>
        </header>
        {error && (
          <p role='alert' className='text-destructive'>
            {error}
          </p>
        )}
        {result?.result === 'qualified' && result.prescreen_id ? (
          <div className='flex flex-col gap-4'>
            {result.message && <p className='rounded-xl border border-border/70 bg-card/40 p-5'>{result.message}</p>}
            <Slots prescreenId={result.prescreen_id} />
          </div>
        ) : result?.result === 'not_qualified' ? (
          <div className='flex flex-col gap-4 rounded-xl border border-border/70 bg-card/40 p-5'>
            <p>{result.message}</p>
            {result.other_homes?.length > 0 && (
              <div>
                <h2 className='mb-2 font-semibold'>Homes that match your answers</h2>
                <ul className='flex flex-col gap-1'>
                  {result.other_homes.map((h) => (
                    <li key={h.unit_id}>
                      <Link href={h.link} className='font-medium text-primary hover:underline'>
                        {h.property} · {h.unit}
                      </Link>{' '}
                      <span className='text-muted-foreground'>
                        {h.bedrooms} bd · {h.rent}/mo
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <Button variant='outline' onClick={() => setResult(null)} className='self-start'>
              Change answers
            </Button>
          </div>
        ) : info ? (
          info.units.length === 0 ? (
            <p className='text-muted-foreground'>
              No homes are open at this listing right now.{' '}
              <Link href='/properties' className='font-medium text-primary hover:underline'>
                Browse other homes
              </Link>
            </p>
          ) : (
            <>
              <Criteria criteria={info.criteria} />
              <form onSubmit={onSubmit} className='grid gap-4 sm:grid-cols-2'>
                <label className='flex flex-col gap-1 text-sm sm:col-span-2'>
                  <span>Home</span>
                  <select name='unit_id' defaultValue={unitParam ?? info.units[0].id} className='h-10 rounded-md border border-input bg-background px-2'>
                    {info.units.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.property_name} · {u.name} · {u.bedrooms} bd · {dollars(u.market_rent_cents)}/mo
                      </option>
                    ))}
                  </select>
                </label>
                <label className='flex flex-col gap-1 text-sm'>
                  <span>Desired move-in date</span>
                  <input type='date' name='move_in_date' required className='h-10 rounded-md border border-input bg-background px-2' />
                </label>
                <label className='flex flex-col gap-1 text-sm'>
                  <span>Number of people who will live there</span>
                  <input type='number' name='occupants' min={1} max={20} required className='h-10 rounded-md border border-input bg-background px-2' />
                </label>
                <label className='flex flex-col gap-1 text-sm'>
                  <span>Total monthly income ($, all lawful sources)</span>
                  <input type='number' name='monthly_income' min={0} step='1' required className='h-10 rounded-md border border-input bg-background px-2' />
                </label>
                <label className='flex flex-col gap-1 text-sm'>
                  <span>Housing assistance paid to the landlord ($/mo, optional)</span>
                  <input type='number' name='housing_assistance_monthly' min={0} step='1' className='h-10 rounded-md border border-input bg-background px-2' />
                </label>
                <label className='flex flex-col gap-1 text-sm'>
                  <span>Pets (not counting assistance animals)</span>
                  <input type='number' name='pets_count' min={0} max={10} defaultValue={0} className='h-10 rounded-md border border-input bg-background px-2' />
                </label>
                <fieldset className='flex flex-col gap-1 text-sm'>
                  <legend>Pet types</legend>
                  <div className='flex gap-4 pt-1'>
                    {['cat', 'dog', 'other'].map((t) => (
                      <label key={t} className='flex items-center gap-1 capitalize'>
                        <input type='checkbox' name='pet_types' value={t} /> {t}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <div className='sm:col-span-2'>
                  <Button type='submit' disabled={pending}>
                    {pending ? 'Checking…' : 'Check and see tour times'}
                  </Button>
                </div>
              </form>
            </>
          )
        ) : (
          <p className='text-muted-foreground'>Loading…</p>
        )}
      </section>
    </RequireSession>
  );
}
