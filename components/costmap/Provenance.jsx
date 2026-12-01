export default function Provenance({ source, asOf, isEstimate, isOverride, isSample, method }) {
  if (!source && !method && !asOf) return null;
  return (
    <p className='mt-1 text-xs leading-relaxed text-muted-foreground'>
      {isSample ? <span className='mr-1 font-semibold uppercase tracking-wide text-amber-800'>Sample. </span> : null}
      {isOverride ? <span className='mr-1 font-medium'>Your figure. </span> : null}
      {isEstimate && !isOverride ? <span className='mr-1 font-medium'>Estimate. </span> : null}
      {method}
      {source?.name ? (
        <>
          {' '}
          Source{asOf || source.as_of ? ` (${asOf || source.as_of})` : ''}:{' '}
          {source.url ? (
            <a href={source.url} className='underline underline-offset-2 hover:text-foreground' target='_blank' rel='noopener noreferrer'>
              {source.name}
            </a>
          ) : (
            source.name
          )}
          {source.citation ? ` — ${source.citation}` : null}
        </>
      ) : asOf ? (
        <> As of {asOf}.</>
      ) : null}
    </p>
  );
}
