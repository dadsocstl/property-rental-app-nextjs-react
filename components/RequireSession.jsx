'use client';

import Spinner from '@/components/Spinner';
import { Button } from '@/components/ui/button';
import { useSession } from '@/context/SessionContext';
import { refreshDb } from '@/hooks/use-data';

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

export default RequireSession;
