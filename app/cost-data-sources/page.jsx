import { SOURCE_CATALOG, sourcesByCategory } from '@/lib/costmap/sources';
import Link from 'next/link';

export const metadata = {
  title: 'Cost and neighborhood data sources',
  description: 'Every official source used by the all-in monthly cost calculator and neighborhood map layers, with licenses, refresh cadence and limitations.',
};

const STATUS = {
  verified: 'Verified official source',
  keyed: 'Official source; requires a key',
  unavailable: 'Looked for; not available',
  omitted: 'Omitted — no verified dataset',
};

export default function CostDataSourcesPage() {
  const groups = sourcesByCategory();
  return (
    <section className='container max-w-4xl py-12 sm:py-16'>
      <p className='text-sm text-muted-foreground'>Last reviewed 30 November 2026 (America/Chicago)</p>
      <h1 className='mt-3 text-balance font-display text-3xl font-bold sm:text-4xl'>Cost and neighborhood data sources</h1>
      <p className='mt-3 text-pretty text-muted-foreground'>
        The all-in monthly cost calculator and the daily-life map layers only use sources we could verify as a real public API, GIS service, or official publication. Every figure on a listing shows its source and date. Estimates are labeled as estimates, with the method. If a number cannot be sourced, the app shows “not available” rather than guessing.
      </p>
      <p className='mt-3 text-pretty text-sm text-muted-foreground'>
        {SOURCE_CATALOG.length} sources are listed below. Core market: St. Louis City, St. Louis County, and St. Charles County, Missouri. This page is a catalog, not legal, tax, or insurance advice.{' '}
        <Link href='/properties' className='underline underline-offset-2'>Back to properties</Link>
      </p>

      {groups.map((group) => (
        <div key={group.category} className='mt-12'>
          <h2 className='font-display text-2xl font-bold'>{group.category}</h2>
          <div className='mt-4 flex flex-col gap-4'>
            {group.sources.map((source) => (
              <article key={source.id} className='rounded-lg border border-border bg-card p-5 shadow-sm'>
                <div className='flex flex-wrap items-baseline justify-between gap-2'>
                  <h3 className='text-lg font-semibold'>{source.name}</h3>
                  <span className='text-xs font-semibold uppercase tracking-wide text-muted-foreground'>{STATUS[source.status] ?? source.status}</span>
                </div>
                <dl className='mt-3 grid gap-2 text-sm sm:grid-cols-2'>
                  <div>
                    <dt className='font-medium'>Used for</dt>
                    <dd className='text-muted-foreground'>{source.usedFor}</dd>
                  </div>
                  <div>
                    <dt className='font-medium'>Refresh cadence</dt>
                    <dd className='text-muted-foreground'>{source.cadence}</dd>
                  </div>
                  <div>
                    <dt className='font-medium'>License / terms</dt>
                    <dd className='text-muted-foreground'>{source.license}</dd>
                  </div>
                  <div>
                    <dt className='font-medium'>Source</dt>
                    <dd className='text-muted-foreground'>
                      {source.sourceUrl ? (
                        <a href={source.sourceUrl} className='underline underline-offset-2' target='_blank' rel='noopener noreferrer'>
                          {source.sourceUrl}
                        </a>
                      ) : (
                        'Not applicable'
                      )}
                      {source.also?.length ? (
                        <ul className='mt-1 list-disc pl-5'>
                          {source.also.map((url) => (
                            <li key={url}>
                              <a href={url} className='underline underline-offset-2' target='_blank' rel='noopener noreferrer'>{url}</a>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </dd>
                  </div>
                </dl>
                <p className='mt-3 text-sm text-muted-foreground'><span className='font-medium text-foreground'>Limitations. </span>{source.limitations}</p>
              </article>
            ))}
          </div>
        </div>
      ))}
    </section>
  );
}
