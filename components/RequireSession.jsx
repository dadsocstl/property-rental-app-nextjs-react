'use client';

import Spinner from '@/components/Spinner';
import { Button } from '@/components/ui/button';
import { useSession } from '@/context/SessionContext';
import { refreshDb } from '@/hooks/use-data';
import { DATABASE_NOT_CONNECTED } from '@/lib/remote';
import { DatabaseZap } from 'lucide-react';

const RequireSession = ({ children, message = 'Sign in to view this page' }) => {
  const { status, error, openSignIn } = useSession();

  if (error) return <DatabaseError error={error} onRetry={() => window.location.reload()} />;
  if (status === 'loading') return <Spinner loading />;
  if (status === 'unauthenticated') {
    return (
      <section className='flex flex-col items-center gap-6 px-4 py-32 text-center'>
        <h1 className='text-balance font-display text-4xl font-bold'>{message}</h1>
        <Button size='lg' onClick={openSignIn}>
          Login or Register
        </Button>
      </section>
    );
  }
  return children;
};

export function DatabaseError({ error, onRetry = () => refreshDb() }) {
  if (error?.message === DATABASE_NOT_CONNECTED) return <DatabaseNotConnected />;
  return (
    <div role='alert' className='mx-auto my-10 flex max-w-xl flex-col items-center gap-4 text-center'>
      <p className='text-destructive'>
        Something went wrong while loading this page: {error?.message ?? 'Unknown error'}
      </p>
      {onRetry && (
        <Button variant='outline' onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}

/** Friendly state for a deployment that has no database configured yet (instead of an error). */
export function DatabaseNotConnected() {
  return (
    <section role='status' className='mx-auto my-10 flex max-w-xl flex-col items-center gap-4 rounded-xl border border-border/70 bg-card/50 p-8 text-center'>
      <DatabaseZap className='size-10 text-primary' aria-hidden='true' />
      <h2 className='text-balance font-display text-2xl font-bold'>Almost ready</h2>
      <p className='text-pretty leading-relaxed text-muted-foreground'>
        This site is not connected to its database yet, so there is nothing to show here. The site owner adds
        DATABASE_URL (Supabase › Connect › Transaction pooler) to the deployment settings and redeploys.
      </p>
      <p className='text-pretty text-sm text-muted-foreground'>
        To preview the dashboards with sample data in the meantime, leave NEXT_PUBLIC_DEMO_DATA unset or set it to true.
      </p>
    </section>
  );
}

export default RequireSession;
