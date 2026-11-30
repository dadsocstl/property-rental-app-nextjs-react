import { buttonVariants } from '@/components/ui/button';
import Link from 'next/link';
import { FaExclamationTriangle } from 'react-icons/fa';

export const metadata = { title: 'Page not found', robots: { index: false } };

export default function NotFoundPage() {
  return (
    <section className='container max-w-2xl py-24'>
      <div className='flex flex-col items-center gap-4 rounded-md border bg-card px-6 py-20 text-center shadow-md'>
        <FaExclamationTriangle className='text-7xl text-primary' aria-hidden='true' />
        <h1 className='font-display text-3xl font-bold'>Page not found</h1>
        <p className='text-muted-foreground'>The page you are looking for does not exist or has moved.</p>
        <div className='flex flex-wrap justify-center gap-3'>
          <Link href='/' className={buttonVariants()}>
            Go home
          </Link>
          <Link href='/properties' className={buttonVariants({ variant: 'outline' })}>
            Browse properties
          </Link>
        </div>
      </div>
    </section>
  );
}
