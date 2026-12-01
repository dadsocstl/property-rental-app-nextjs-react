'use client';

import { SampleBadge, ScorecardAccuracyNote } from '@/components/transparency/Disclaimer';
import { MetricChip } from '@/components/transparency/ScorecardCard';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { useSession } from '@/context/SessionContext';
import { useManagementEntity, useTransparencyAction } from '@/hooks/use-transparency';
import * as transparency from '@/lib/transparency';
import { useState } from 'react';
import Link from 'next/link';
import Spinner from '@/components/Spinner';
import { DatabaseError } from '@/components/RequireSession';

function Provenance({ metric }) {
  if (!metric) return null;
  const provenance = typeof metric.provenance === 'string' ? safeJson(metric.provenance) : metric.provenance;
  return (
    <div className='rounded-lg border border-border/60 p-4'>
      <MetricChip metric={metric} />
      <p className='mt-2 text-sm leading-relaxed text-muted-foreground'>{metric.methodology}</p>
      <p className='mt-1 text-xs text-muted-foreground'>
        Window {String(metric.window_start).slice(0, 10)} to {String(metric.window_end).slice(0, 10)}. Sample size{' '}
        {metric.sample_size}.
        {provenance?.computed_at ? ` Computed ${String(provenance.computed_at).slice(0, 10)}.` : ''}
        {provenance?.source ? ` Source key: ${provenance.source}.` : ''}
      </p>
    </div>
  );
}

function safeJson(value) {
  try {
    return JSON.parse(value);
  } catch {
    return {};
  }
}

export default function ScorecardDetail({ id }) {
  const { data: entity, error, isLoading, mutate } = useManagementEntity(id);
  const { session } = useSession();
  const { run, pending } = useTransparencyAction();
  const [claim, setClaim] = useState('');
  const isManager = session?.user?.role === 'admin' || session?.user?.role === 'landlord';

  if (error) return <DatabaseError error={error} />;
  if (isLoading) return <Spinner loading />;
  if (!entity) return <p className='py-10 text-center text-lg'>Scorecard not found.</p>;

  const latest = Object.fromEntries((entity.metrics ?? []).map((m) => [m.metric_key, m]));

  return (
    <article className='flex flex-col gap-8'>
      <header className='flex flex-col gap-2'>
        <p className='text-sm'>
          <Link href='/scorecards' className='text-primary hover:underline'>
            All scorecards
          </Link>
        </p>
        <div className='flex flex-wrap items-center gap-3'>
          <h1 className='font-display text-3xl font-bold'>{entity.legal_name}</h1>
          <SampleBadge show={entity.is_sample} />
        </div>
        {entity.dba && <p className='text-muted-foreground'>Doing business as {entity.dba}</p>}
        <p className='text-sm text-muted-foreground'>
          {entity.entity_type.replace(/_/g, ' ')}
          {entity.formation_state ? ` formed in ${entity.formation_state}` : ''}
          {entity.sos_file_number ? ` · SOS file ${entity.sos_file_number}` : ''}
        </p>
      </header>

      <ScorecardAccuracyNote />

      <section className='grid gap-3 md:grid-cols-2'>
        <Provenance metric={latest.code_violations} />
        <Provenance metric={latest.eviction_filings} />
        <Provenance metric={latest.maintenance_response} />
        <Provenance metric={latest.deposit_return} />
      </section>

      <section>
        <h2 className='mb-3 font-display text-xl font-bold'>How this entity is linked to listings</h2>
        <p className='mb-3 text-sm text-muted-foreground'>
          Only confirmed matches are shown to the public. Proposed matches stay in the landlord review queue until
          someone accepts or rejects them.
        </p>
        {entity.links.filter((l) => l.match_status === 'confirmed').length === 0 ? (
          <p className='text-sm text-muted-foreground'>No confirmed listing links yet.</p>
        ) : (
          <ul className='flex flex-col gap-2 text-sm'>
            {entity.links
              .filter((l) => l.match_status === 'confirmed')
              .map((link) => (
                <li key={link.id} className='rounded-lg border border-border/60 p-3'>
                  <Link href={`/properties/${link.property_id}`} className='font-medium text-primary hover:underline'>
                    {link.property_name}
                  </Link>
                  <p className='text-muted-foreground'>
                    {[link.street, link.city, link.state].filter(Boolean).join(', ')} · method: {link.match_method}
                    {link.evidence ? ` · ${link.evidence}` : ''}
                  </p>
                </li>
              ))}
          </ul>
        )}
      </section>

      <section>
        <h2 className='mb-3 font-display text-xl font-bold'>Imported municipal records</h2>
        {entity.violations.length === 0 ? (
          <p className='text-sm text-muted-foreground'>No data. No imported code-violation records are attributed to this entity.</p>
        ) : (
          <ul className='flex flex-col gap-2 text-sm'>
            {entity.violations.map((row) => (
              <li key={row.id} className='rounded-lg border border-border/60 p-3'>
                <div className='flex items-center gap-2'>
                  <p className='font-medium'>{row.violation_item || row.violation_type || 'Violation'}</p>
                  <SampleBadge show={row.is_sample} />
                </div>
                <p className='text-muted-foreground'>
                  {row.address} {row.inspected_on ? `· inspected ${String(row.inspected_on).slice(0, 10)}` : ''} · {row.status || 'status unknown'}
                </p>
                <p className='text-xs text-muted-foreground'>
                  Source: {row.source_name}
                  {row.last_verified_on ? ` (verified ${String(row.last_verified_on).slice(0, 10)})` : ''}
                  {row.source_url ? (
                    <>
                      {' '}
                      ·{' '}
                      <a href={row.source_url} className='text-primary hover:underline' target='_blank' rel='noreferrer'>
                        Record page
                      </a>
                    </>
                  ) : null}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2 className='mb-3 font-display text-xl font-bold'>Case-level eviction filings</h2>
        <p className='mb-3 text-sm text-muted-foreground'>
          Only filings that name this entity and come from a case-level import are listed. Tract- or ZIP-level
          statistics are never assigned to a landlord or LLC.
        </p>
        {entity.filings.length === 0 ? (
          <p className='text-sm text-muted-foreground'>No data. No case-level filings are attributed to this entity.</p>
        ) : (
          <ul className='flex flex-col gap-2 text-sm'>
            {entity.filings.map((row) => (
              <li key={row.id} className='rounded-lg border border-border/60 p-3'>
                <div className='flex items-center gap-2'>
                  <p className='font-medium'>{row.filing_type || 'Filing'} {row.case_number ? `· ${row.case_number}` : ''}</p>
                  <SampleBadge show={row.is_sample} />
                </div>
                <p className='text-muted-foreground'>
                  {row.court} {row.filing_date ? `· filed ${String(row.filing_date).slice(0, 10)}` : ''} · {row.disposition || 'disposition unknown'}
                </p>
                <p className='text-xs text-muted-foreground'>
                  Plaintiff as filed: {row.plaintiff_name_as_filed || 'not stated'} · Source: {row.source_name}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2 className='mb-3 font-display text-xl font-bold'>Landlord responses</h2>
        {(entity.disputes ?? []).filter((d) => d.is_public_response && d.response).length === 0 ? (
          <p className='text-sm text-muted-foreground'>No published responses yet.</p>
        ) : (
          <ul className='flex flex-col gap-3 text-sm'>
            {entity.disputes
              .filter((d) => d.is_public_response && d.response)
              .map((d) => (
                <li key={d.id} className='rounded-lg border border-border/60 p-3'>
                  <p className='font-medium'>Claim</p>
                  <p className='text-muted-foreground'>{d.claim}</p>
                  <p className='mt-2 font-medium'>Response</p>
                  <p>{d.response}</p>
                  {d.responded_at && <p className='mt-1 text-xs text-muted-foreground'>Responded {String(d.responded_at).slice(0, 10)}</p>}
                </li>
              ))}
          </ul>
        )}
        {isManager && (
          <form
            className='mt-4 flex flex-col gap-2'
            onSubmit={async (event) => {
              event.preventDefault();
              const result = await run(() => transparency.fileScorecardDispute({ entity_id: entity.id, claim }));
              if (result) {
                setClaim('');
                mutate();
              }
            }}
          >
            <label htmlFor='dispute-claim' className='text-sm font-medium'>
              Dispute or add context (visible to your organization until you publish a response)
            </label>
            <Textarea id='dispute-claim' value={claim} onChange={(e) => setClaim(e.target.value)} rows={4} required minLength={10} />
            <Button type='submit' disabled={pending || claim.trim().length < 10}>
              Submit dispute
            </Button>
          </form>
        )}
      </section>
    </article>
  );
}
