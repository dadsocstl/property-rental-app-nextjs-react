import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import Link from 'next/link';

/** Friendly "nothing here yet" panel with an optional next step. */
export default function EmptyState({ title, children, actionHref, actionLabel, className }) {
  return (
    <div
      role='status'
      className={cn('flex flex-col items-start gap-3 rounded-xl border border-dashed border-border p-8', className)}
    >
      <p className='font-display text-xl font-bold'>{title}</p>
      {children && <p className='max-w-xl text-pretty leading-relaxed text-muted-foreground'>{children}</p>}
      {actionHref && (
        <Link href={actionHref} className={buttonVariants({ variant: 'outline', size: 'sm' })}>
          {actionLabel}
        </Link>
      )}
    </div>
  );
}
