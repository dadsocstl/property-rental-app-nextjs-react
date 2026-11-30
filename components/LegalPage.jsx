import Link from 'next/link';

/** Visually marked stand-in for a value that legal counsel must supply. */
export function LegalPlaceholder({ children }) {
  return (
    <span className='mx-0.5 inline-block rounded-sm bg-accent px-1.5 py-0.5 align-baseline font-mono text-[0.8em] font-semibold uppercase tracking-wide text-accent-foreground'>
      {children}
    </span>
  );
}

const LegalPage = ({ title, description, relatedHref, relatedLabel, children }) => {
  return (
    <section className='container max-w-3xl py-12 sm:py-16'>
      <div
        role='status'
        className='mb-8 rounded-md border border-accent bg-accent/20 px-4 py-3 text-sm font-semibold text-accent'
      >
        Draft: pending legal review
      </div>

      <p className='text-sm text-muted-foreground'>
        Effective date: <LegalPlaceholder>[EFFECTIVE DATE]</LegalPlaceholder>
      </p>
      <h1 className='mt-3 text-balance font-display text-3xl font-bold sm:text-4xl'>{title}</h1>
      {description ? <p className='mt-3 text-pretty text-muted-foreground'>{description}</p> : null}

      <article
        className={[
          'mt-10 flex flex-col gap-4 text-pretty text-[0.95rem] leading-relaxed text-foreground/90',
          '[&_h2]:mt-10 [&_h2]:font-display [&_h2]:text-xl [&_h2]:font-bold [&_h2]:text-foreground',
          '[&_h3]:mt-6 [&_h3]:font-display [&_h3]:text-lg [&_h3]:font-semibold [&_h3]:text-foreground',
          '[&_ul]:my-1 [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-5',
          '[&_ol]:my-1 [&_ol]:list-decimal [&_ol]:space-y-2 [&_ol]:pl-5',
          '[&_li]:text-pretty',
          '[&_a]:font-medium [&_a]:text-primary [&_a]:underline [&_a]:underline-offset-2 hover:[&_a]:text-accent',
        ].join(' ')}
      >
        {children}
      </article>

      {relatedHref && relatedLabel ? (
        <p className='mt-12 text-sm text-muted-foreground'>
          Also see our{' '}
          <Link href={relatedHref} className='font-medium text-primary underline underline-offset-2 hover:text-accent'>
            {relatedLabel}
          </Link>
          .
        </p>
      ) : null}
    </section>
  );
};

export default LegalPage;
