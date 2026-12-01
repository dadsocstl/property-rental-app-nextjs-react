import { sourceList } from '@/lib/offmarket/sources';

export default function SourcesList({ compact = false }) {
  const sources = sourceList();
  return (
    <section className={compact ? 'space-y-2' : 'space-y-3'}>
      <h2 className='font-display text-lg font-semibold'>Sources</h2>
      <p className='text-sm text-muted-foreground'>
        Every default is cited. Retrieved {sources[0]?.retrieved ?? '2026-11-30'} (America/Chicago). All figures are
        editable.
      </p>
      <ul className='space-y-3 text-sm leading-relaxed'>
        {sources.map((source) => (
          <li key={source.id} id={source.id} className='rounded-lg border border-border/70 bg-card/40 p-3'>
            <p className='font-medium text-foreground'>{source.label}</p>
            {source.summary ? <p className='mt-1 text-muted-foreground'>{source.summary}</p> : null}
            <p className='mt-1 text-xs text-muted-foreground'>
              {source.url ? (
                <a href={source.url} className='underline decoration-primary/60 underline-offset-2 hover:text-foreground' target='_blank' rel='noreferrer'>
                  {source.source}
                </a>
              ) : (
                source.source
              )}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}
