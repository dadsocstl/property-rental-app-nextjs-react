'use client';

import { Button, buttonVariants } from '@/components/ui/button';
import Link from 'next/link';
import { useEffect } from 'react';
import { FaExclamationCircle } from 'react-icons/fa';

export default function ErrorPage({ error, reset }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <section className='container max-w-2xl py-24'>
      <div role='alert' className='flex flex-col items-center gap-4 rounded-md border bg-card px-6 py-20 text-center shadow-md'>
        <FaExclamationCircle className='text-7xl text-primary' aria-hidden='true' />
        <h1 className='font-display text-3xl font-bold'>Something went wrong</h1>
        <p className='max-w-md text-pretty text-muted-foreground'>
          This page hit an unexpected error. Try again, or head back to the home page.
          {error?.digest && <span className='mt-2 block text-xs'>Reference: {error.digest}</span>}
        </p>
        <div className='flex flex-wrap justify-center gap-3'>
          <Button onClick={() => reset()}>Try again</Button>
          <Link href='/' className={buttonVariants({ variant: 'outline' })}>
            Go home
          </Link>
        </div>
      </div>
    </section>
  );
}
