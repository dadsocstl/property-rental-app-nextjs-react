'use client';

import StartApplication from '@/components/apply/StartApplication';
import FeeBreakdown from '@/components/transparency/FeeBreakdown';
import { useProperty } from '@/hooks/use-data';
import RequireSession from '@/components/RequireSession';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';

export default function ApplyView() {
  const params = useSearchParams();
  const propertyId = params.get('property');
  const unitId = params.get('unit');

  return (
    <RequireSession message='Sign in to apply'>
      <section className='container m-auto flex max-w-3xl flex-col gap-8 px-6 py-10'>
        <header className='flex flex-col gap-2'>
          <h1 className='text-balance font-display text-3xl font-bold'>Apply for a rental</h1>
          <p className='text-pretty text-muted-foreground'>
            Fill out the application in a few steps, verify your identity and bank account with Plaid, then sign and submit.
          </p>
        </header>
        {propertyId ? (
          <>
            <ApplicationCostNotice propertyId={propertyId} />
            <StartApplication propertyId={propertyId} initialUnitId={unitId} />
          </>
        ) : (
          <p className='text-muted-foreground'>
            Pick a property to apply for.{' '}
            <Link href='/properties' className='font-medium text-primary hover:underline'>
              Browse properties
            </Link>
          </p>
        )}
        <p className='text-sm text-muted-foreground'>
          Already started?{' '}
          <Link href='/applications' className='font-medium text-primary hover:underline'>
            My applications
          </Link>
        </p>
      </section>
    </RequireSession>
  );
}


function ApplicationCostNotice({ propertyId }) {
  const { data: property } = useProperty(propertyId);
  if (!property) return null;
  return <FeeBreakdown property={property} emphasizeApplication />;
}
