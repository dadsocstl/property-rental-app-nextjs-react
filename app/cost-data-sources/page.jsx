import { WireframeCard, WireframePage } from '@/components/layout/Wireframe';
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
    <WireframePage className='max-w-4xl'>
      <header className='flex min-w-0 flex-col gap-3'>
        <p className='text-sm text-muted-foreground'>Last reviewed 30 November 2026 (America/Chicago)</p>
        <h1 className='text-balance break-words font-display text-3xl font-bold sm:text-4xl'>
          Cost and neighborhood data sources
        </h1>
        <p className='text-pretty leading-relaxed text-muted-foreground'>
          The all-in monthly cost calculator and the daily-life map layers only use sources we could verify as a real public API, GIS service, or official publication. Every figure on a listing shows its source and date. Estimates are labeled as estimates, with the method. If a number cannot be sourced, the app shows “not available” rather than guessing.
        </p>
        <p className='text-pretty text-sm text-muted-foreground'>
          {SOURCE_CATALOG.length} sources are listed below. Core market: St. Louis City, St. Louis County, and St. Charles County, Missouri. This page is a catalog, not legal, tax, or insurance advice.{' '}
          <Link href='/properties' className='underline underline-offset-2'>Back to properties</Link>
        </p>
      </header>

      {groups.map((group) => (
        <section key={group.category} className='flex min-w-0 flex-col gap-4'>
          <h2 className='break-words font-display text-2xl font-bold'>{group.category}</h2>
          <div className='flex min-w-0 flex-col gap-4'>
            {group.sources.map((source) => (
              <WireframeCard key={source.id} className='rounded-xl p-4 shadow-sm sm:p-5'>
                <div className='flex min-w-0 flex-wrap items-baseline justify-between gap-2'>
                  <h3 className='min-w-0 break-words text-lg font-semibold'>{source.name}</h3>
                  <span className='max-w-full break-words text-xs font-semibold uppercase tracking-wide text-muted-foreground'>
                    {STATUS[source.status] ?? source.status}
                  </span>
                </div>
                <dl className='mt-3 grid min-w-0 grid-cols-1 gap-3 text-sm sm:grid-cols-2'>
                  <div className='min-w-0'>
                    <dt className='font-medium'>Used for</dt>
                    <dd className='min-w-0 break-words [overflow-wrap:anywhere] text-muted-foreground'>{source.usedFor}</dd>
                  </div>
                  <div className='min-w-0'>
                    <dt className='font-medium'>Refresh cadence</dt>
                    <dd className='min-w-0 break-words [overflow-wrap:anywhere] text-muted-foreground'>{source.cadence}</dd>
                  </div>
                  <div className='min-w-0'>
                    <dt className='font-medium'>License / terms</dt>
                    <dd className='min-w-0 break-words [overflow-wrap:anywhere] text-muted-foreground'>{source.license}</dd>
                  </div>
                  <div className='min-w-0'>
                    <dt className='font-medium'>Source</dt>
                    <dd className='min-w-0 break-words [overflow-wrap:anywhere] text-muted-foreground'>
                      {source.sourceUrl ? (
                        <a
                          href={source.sourceUrl}
                          className='break-all underline underline-offset-2'
                          target='_blank'
                          rel='noopener noreferrer'
                        >
                          {source.sourceUrl}
                        </a>
                      ) : (
                        'Not applicable'
                      )}
                      {source.also?.length ? (
                        <ul className='mt-1 list-disc space-y-1 pl-5'>
                          {source.also.map((url) => (
                            <li key={url} className='min-w-0'>
                              <a
                                href={url}
                                className='break-all underline underline-offset-2'
                                target='_blank'
                                rel='noopener noreferrer'
                              >
                                {url}
                              </a>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </dd>
                  </div>
                </dl>
                <p className='mt-3 min-w-0 break-words text-sm text-muted-foreground'>
                  <span className='font-medium text-foreground'>Limitations. </span>
                  {source.limitations}
                </p>
              </WireframeCard>
            ))}
          </div>
        </section>
      ))}
    </WireframePage>
  );
}
