'use client';

import Provenance from '@/components/costmap/Provenance';
import CostInputsForm from '@/components/costmap/CostInputsForm';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { useSession } from '@/context/SessionContext';

const money = (cents) =>
  cents == null
    ? 'Not available'
    : (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });

function LineRow({ line }) {
  return (
    <li className='border-b border-border/60 py-3 last:border-0'>
      <div className='flex items-baseline justify-between gap-4'>
        <span className='font-medium'>{line.label}</span>
        <span className={line.available ? 'tabular-nums font-semibold' : 'text-sm text-muted-foreground'}>
          {line.available ? line.monthly_display : 'Not available'}
        </span>
      </div>
      <Provenance
        source={line.source}
        asOf={line.as_of}
        isEstimate={line.is_estimate}
        isOverride={line.is_override}
        isSample={line.is_sample}
        method={line.method}
      />
      {line.caveats?.length ? (
        <ul className='mt-1 list-disc space-y-1 pl-5 text-xs text-muted-foreground'>
          {line.caveats.slice(0, 3).map((c) => (
            <li key={c.slice(0, 40)}>{c}</li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

export default function AllInCostCard({ property }) {
  const { session } = useSession();
  const [mode, setMode] = useState('buyer');
  const [rate, setRate] = useState('6.5');
  const [term, setTerm] = useState('30');
  const [down, setDown] = useState('');
  const [payload, setPayload] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);

  const id = property?._id ?? property?.id;
  const query = useMemo(() => {
    const params = new URLSearchParams();
    if (rate) params.set('rate', rate);
    if (term) params.set('term', term);
    if (down) params.set('down', down);
    return params.toString();
  }, [rate, term, down]);

  useEffect(() => {
    if (!id) return undefined;
    const controller = new AbortController();
    setLoading(true);
    fetch(`/api/costmap/property/${id}?${query}`, { signal: controller.signal })
      .then((res) => res.json().then((body) => ({ ok: res.ok, body })))
      .then(({ ok, body }) => {
        if (!ok) throw new Error(body.error || 'Could not load the cost breakdown.');
        setPayload(body);
        setError(null);
      })
      .catch((err) => {
        if (err.name === 'AbortError') return;
        setError(err.message);
      })
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, [id, query]);

  const view = mode === 'renter' ? payload?.renter : payload?.buyer;
  const tax = payload?.buyer?.tax;
  const canEdit = Boolean(session && (session.role === 'admin' || session.role === 'landlord'));

  return (
    <div className='bg-card mt-6 rounded-lg p-6 shadow-md'>
      <div className='mb-4 flex flex-col gap-2 md:flex-row md:items-end md:justify-between'>
        <div>
          <h3 className='text-lg font-bold'>All-in monthly cost</h3>
          <p className='mt-1 text-sm text-muted-foreground'>
            Figures show their source and date. Estimates are labeled. Missing official data is shown as not
            available, not filled in.{' '}
            <Link href='/cost-data-sources' className='underline underline-offset-2'>
              Data sources
            </Link>
          </p>
        </div>
        <div className='flex rounded-full border border-border p-1 text-sm'>
          {['buyer', 'renter'].map((value) => (
            <button
              key={value}
              type='button'
              onClick={() => setMode(value)}
              className={`rounded-full px-4 py-1.5 capitalize ${mode === value ? 'bg-secondary font-semibold' : 'text-muted-foreground'}`}
            >
              {value}
            </button>
          ))}
        </div>
      </div>

      {payload?.is_sample ? (
        <p className='mb-4 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950' role='status'>
          Sample data for demo rendering only. These numbers are not a live lookup of this address, a tax bill, or an insurance quote.
        </p>
      ) : null}

      {mode === 'buyer' ? (
        <fieldset className='mb-4 grid gap-3 rounded-md border border-border p-3 sm:grid-cols-3'>
          <legend className='px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground'>Mortgage estimate inputs</legend>
          <label className='text-sm'>
            Interest rate (%)
            <input className='mt-1 w-full rounded-md border border-input bg-background px-2 py-1' value={rate} onChange={(e) => setRate(e.target.value)} inputMode='decimal' />
          </label>
          <label className='text-sm'>
            Term (years)
            <input className='mt-1 w-full rounded-md border border-input bg-background px-2 py-1' value={term} onChange={(e) => setTerm(e.target.value)} inputMode='numeric' />
          </label>
          <label className='text-sm'>
            Down payment ($)
            <input className='mt-1 w-full rounded-md border border-input bg-background px-2 py-1' value={down} onChange={(e) => setDown(e.target.value)} inputMode='decimal' placeholder='Optional' />
          </label>
        </fieldset>
      ) : null}

      {loading && !payload ? <p className='text-sm text-muted-foreground'>Loading the cost breakdown…</p> : null}
      {error ? <p className='text-sm text-destructive'>{error}</p> : null}

      {view ? (
        <>
          <ul>{view.lines.map((line) => <LineRow key={line.id} line={line} />)}</ul>
          <div className='mt-4 flex items-baseline justify-between border-t border-border pt-4'>
            <div>
              <p className='text-lg font-bold'>All-in monthly {view.total_is_complete ? 'total' : 'subtotal'}</p>
              <p className='text-xs text-muted-foreground'>{view.total_method}</p>
            </div>
            <p className='text-2xl font-bold tabular-nums'>{money(view.total_monthly_cents)}</p>
          </div>
        </>
      ) : null}

      {tax?.available && mode === 'buyer' ? (
        <div className='mt-6 rounded-md border border-border p-4 text-sm'>
          <h4 className='font-bold'>Property tax: year 1 vs the first reassessment</h4>
          <p className='mt-1 text-muted-foreground'>
            Closing year {tax.closing_year}. First cited reassessment year: {tax.first_reassessment_year ?? 'not available'}.
            {tax.rule?.sale_resets_assessment
              ? ' This state resets assessed value after a sale.'
              : ' This state does not reset assessed value automatically on sale.'}
          </p>
          <dl className='mt-3 grid gap-2 sm:grid-cols-3'>
            <div>
              <dt className='text-xs uppercase text-muted-foreground'>Year 1 (monthly escrow)</dt>
              <dd className='font-semibold tabular-nums'>{money(tax.year1?.monthly_cents)}</dd>
            </div>
            <div>
              <dt className='text-xs uppercase text-muted-foreground'>Year 2 (monthly escrow)</dt>
              <dd className='font-semibold tabular-nums'>{money(tax.year2?.monthly_cents)}</dd>
            </div>
            <div>
              <dt className='text-xs uppercase text-muted-foreground'>Change at first reassessment (monthly)</dt>
              <dd className='font-semibold tabular-nums'>{money(tax.monthly_increase_cents)}</dd>
            </div>
          </dl>
          {tax.year2?.is_estimate || tax.first_reassessment?.is_estimate ? (
            <p className='mt-2 text-xs text-muted-foreground'>The post-reassessment figures are estimates. {tax.first_reassessment?.method || tax.year2?.method}</p>
          ) : null}
          {tax.rule ? (
            <Provenance source={{ name: tax.rule.source_name ?? tax.rule.citation, url: tax.rule.source_url, citation: tax.rule.citation }} asOf={tax.rule.source_as_of} method='State rule used for this projection.' />
          ) : null}
        </div>
      ) : null}

      {payload?.buyer?.hoa_rental_cap ? (
        <p className='mt-4 rounded-md border border-border px-3 py-2 text-sm'>
          <span className='font-semibold'>HOA rental cap: </span>
          {payload.buyer.hoa_rental_cap}
        </p>
      ) : null}

      {canEdit ? <CostInputsForm propertyId={id} initial={payload?.inputs} onSaved={() => {
        fetch(`/api/costmap/property/${id}?${query}`).then((r) => r.json()).then(setPayload);
      }} /> : null}
    </div>
  );
}
