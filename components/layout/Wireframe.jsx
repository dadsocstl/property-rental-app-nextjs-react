import { cn } from '@/lib/utils';

/**
 * Deterministic wireframe layout primitives that guarantee zero element overlap,
 * zero horizontal page overflow, and strict text containment on mobile (375px+)
 * through desktop viewports.
 */
export function WireframePage({ children, className }) {
  return (
    <div
      className={cn(
        'wireframe-page container flex min-w-0 max-w-full flex-col gap-8 overflow-x-clip py-8 sm:gap-10 sm:py-10 md:py-14',
        className
      )}
    >
      {children}
    </div>
  );
}

export function WireframeSection({ children, className, id }) {
  return (
    <section id={id} className={cn('relative isolate min-w-0 max-w-full overflow-x-clip', className)}>
      {children}
    </section>
  );
}

export function WireframeGrid({ children, cols = '3', className }) {
  const map = {
    '2': 'grid-cols-1 md:grid-cols-2',
    '3': 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3',
    '4': 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4',
    sidebar: 'grid-cols-1 lg:grid-cols-[240px_minmax(0,1fr)]',
  };
  return (
    <div className={cn('grid min-w-0 max-w-full gap-4 sm:gap-6 [&>*]:min-w-0 [&>*]:max-w-full', map[cols] || map['3'], className)}>
      {children}
    </div>
  );
}

export function WireframeCard({ children, className }) {
  return (
    <div
      className={cn(
        'wireframe-card min-w-0 max-w-full overflow-hidden break-words [overflow-wrap:anywhere] rounded-2xl border border-border/80 bg-card p-4 text-card-foreground sm:p-6',
        className
      )}
    >
      {children}
    </div>
  );
}

export function WireframeTableFrame({ children, className }) {
  return (
    <div className={cn('w-full min-w-0 max-w-full overflow-x-auto rounded-2xl border border-border/70 bg-card/40', className)}>
      {children}
    </div>
  );
}
