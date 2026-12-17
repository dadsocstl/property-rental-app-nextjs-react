import { cn } from '@/lib/utils';

/**
 * Deterministic wireframe layout primitives that enforce explicit grid tracks,
 * min-w-0 containment, and non-overlapping vertical rhythm across all viewports.
 */
export function WireframePage({ children, className }) {
  return (
    <div className={cn('wireframe-page container flex min-w-0 flex-col gap-10 py-10 md:py-14', className)}>
      {children}
    </div>
  );
}

export function WireframeSection({ children, className, id }) {
  return (
    <section id={id} className={cn('relative isolate min-w-0 overflow-x-clip', className)}>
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
    <div className={cn('grid min-w-0 gap-6 [&>*]:min-w-0', map[cols] || map['3'], className)}>
      {children}
    </div>
  );
}

export function WireframeCard({ children, className }) {
  return (
    <div className={cn('min-w-0 overflow-hidden rounded-2xl border border-border/80 bg-card p-6 text-card-foreground', className)}>
      {children}
    </div>
  );
}
