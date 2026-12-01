'use client';

import { SampleBadge } from '@/components/transparency/Disclaimer';
import { MetricChip } from '@/components/transparency/ScorecardCard';
import { usePropertyScorecard } from '@/hooks/use-transparency';
import Link from 'next/link';

export default function PropertyScorecardTeaser({ propertyId }) {
  const { data, isLoading } = usePropertyScorecard(propertyId);
  if (isLoading) return <p className='text-sm text-muted-foreground'>Loading scorecard…</p>;
  const entities = data?.entities ?? [];
  if (!entities.length) {
    return (
      <div className='rounded-xl border border-border/70 bg-card/40 p-5'>
        <h3 className='font-display text-lg font-bold'>Landlord scorecard</h3>
        <p className='mt-2 text-sm text-muted-foreground'>
          No confirmed management-company link is on file for this listing, so there is no scorecard to show. That is
          &quot;no data,&quot; not a clean record.{' '}
          <Link href='/scorecards' className='text-primary hover:underline'>
            Browse scorecards
          </Link>
          .
        </p>
      </div>
    );
  }
  return (
    <div className='flex flex-col gap-4'>
      {entities.map((entity) => {
        const metrics = Object.fromEntries((entity.metrics ?? []).map((m) => [m.metric_key, m]));
        return (
          <div key={entity.id} className='rounded-xl border border-border/70 bg-card/40 p-5'>
            <div className='mb-3 flex flex-wrap items-center gap-2'>
              <h3 className='font-display text-lg font-bold'>
                <Link href={`/scorecards/${entity.id}`} className='hover:text-primary'>
                  {entity.legal_name}
                </Link>
              </h3>
              <SampleBadge show={entity.is_sample || entity.link?.is_sample} />
            </div>
            <p className='mb-3 text-xs text-muted-foreground'>
              Linked by {entity.link?.match_method || 'review'}. Matches are listed on the scorecard and can be
              disputed by the landlord.
            </p>
            <div className='grid gap-3 sm:grid-cols-2'>
              <MetricChip metric={metrics.code_violations} />
              <MetricChip metric={metrics.eviction_filings} />
              <MetricChip metric={metrics.maintenance_response} />
              <MetricChip metric={metrics.deposit_return} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
