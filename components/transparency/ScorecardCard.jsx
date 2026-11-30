import { SampleBadge } from '@/components/transparency/Disclaimer';
import Link from 'next/link';

const LABELS = {
  code_violations: 'Code violations',
  eviction_filings: 'Eviction filings',
  maintenance_response: 'Maintenance response',
  deposit_return: 'Deposit returns',
};

export function MetricChip({ metric }) {
  if (!metric) {
    return <p className='text-sm text-muted-foreground'>No data</p>;
  }
  const noData = metric.status !== 'ok';
  return (
    <div>
      <p className='text-xs font-semibold uppercase tracking-wide text-muted-foreground'>{LABELS[metric.metric_key] ?? metric.metric_key}</p>
      <p className={noData ? 'text-sm text-muted-foreground' : 'text-sm font-medium'}>{metric.value_label || 'No data'}</p>
      <p className='text-xs text-muted-foreground'>As of {String(metric.as_of).slice(0, 10)}</p>
    </div>
  );
}

export default function ScorecardCard({ entity }) {
  const metrics = Object.fromEntries((entity.metrics ?? []).map((m) => [m.metric_key, m]));
  return (
    <article className='flex flex-col gap-4 rounded-xl border border-border/70 bg-card/40 p-5'>
      <div className='flex items-start justify-between gap-3'>
        <div>
          <h2 className='font-display text-xl font-bold'>
            <Link href={`/scorecards/${entity.id}`} className='hover:text-primary'>
              {entity.legal_name}
            </Link>
          </h2>
          {entity.dba && <p className='text-sm text-muted-foreground'>Doing business as {entity.dba}</p>}
        </div>
        <SampleBadge show={entity.is_sample} />
      </div>
      <div className='grid gap-3 sm:grid-cols-2'>
        <MetricChip metric={metrics.code_violations} />
        <MetricChip metric={metrics.eviction_filings} />
        <MetricChip metric={metrics.maintenance_response} />
        <MetricChip metric={metrics.deposit_return} />
      </div>
    </article>
  );
}
