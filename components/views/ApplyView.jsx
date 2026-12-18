'use client';

import StartApplication from '@/components/apply/StartApplication';
import { WireframeCard, WireframeGrid } from '@/components/layout/Wireframe';
import RenterNav from '@/components/renter/RenterNav';
import RequireSession from '@/components/RequireSession';
import FeeBreakdown from '@/components/transparency/FeeBreakdown';
import { Button } from '@/components/ui/button';
import { useProperty, useRecentProperties } from '@/hooks/use-data';
import { formatRate } from '@/lib/utils';
import { ArrowRight, Building2, ClipboardList, MapPin } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';

export default function ApplyView() {
  const params = useSearchParams();
  const propertyId = params.get('property');
  const unitId = params.get('unit');
  const { data: recentProperties = [], isLoading: loadingProps } = useRecentProperties();

  return (
    <RequireSession message='Sign in to apply'>
      <section className='container m-auto flex min-w-0 max-w-4xl flex-col gap-6 px-4 py-8 sm:gap-8 sm:px-6 sm:py-10'>
        <RenterNav />

        <header className='flex min-w-0 flex-wrap items-end justify-between gap-4 border-b border-border/60 pb-5'>
          <div className='min-w-0 flex-1'>
            <h1 className='text-balance break-words font-display text-2xl font-bold sm:text-3xl'>Apply for a rental</h1>
            <p className='mt-1 text-pretty text-sm text-muted-foreground sm:text-base'>
              Fill out the application in a few steps, verify your identity and bank account with Plaid, then sign and submit.
            </p>
          </div>
          <Button asChild variant='outline' size='sm'>
            <Link href='/applications'>
              <ClipboardList className='size-4' /> My applications
            </Link>
          </Button>
        </header>

        {propertyId ? (
          <>
            <ApplicationCostNotice propertyId={propertyId} />
            <StartApplication propertyId={propertyId} initialUnitId={unitId} />
          </>
        ) : (
          <div className='flex min-w-0 flex-col gap-5'>
            <WireframeCard className='flex flex-col gap-4 bg-card/60'>
              <div className='flex min-w-0 flex-col gap-1'>
                <h2 className='font-display text-xl font-bold'>Select a property to apply for</h2>
                <p className='text-sm text-muted-foreground'>
                  Choose an available residence below to open its unit selector, transparent fee breakdown, and Plaid-verified application.
                </p>
              </div>
              {loadingProps ? (
                <p className='text-sm text-muted-foreground'>Loading available residences…</p>
              ) : recentProperties.length > 0 ? (
                <WireframeGrid cols='2'>
                  {recentProperties.slice(0, 6).map((p) => {
                    const rate = formatRate(p.rates);
                    return (
                      <div
                        key={p._id}
                        className='flex min-w-0 flex-col justify-between gap-3 rounded-xl border border-border/70 bg-background/60 p-4'
                      >
                        <div className='min-w-0'>
                          <p className='break-words font-display text-base font-bold text-foreground'>{p.name}</p>
                          <p className='mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground'>
                            <MapPin className='size-3.5 shrink-0 text-primary' aria-hidden='true' />
                            <span className='truncate'>
                              {p.location?.city}, {p.location?.state}
                            </span>
                            {rate?.amount ? <span>· {rate.amount}{rate.unit}</span> : null}
                          </p>
                        </div>
                        <div className='flex flex-wrap gap-2'>
                          <Button asChild size='sm'>
                            <Link href={`/apply?property=${p._id}`}>
                              Start application <ArrowRight className='size-3.5' />
                            </Link>
                          </Button>
                          <Button asChild size='sm' variant='ghost'>
                            <Link href={`/properties/${p._id}`}>View listing</Link>
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </WireframeGrid>
              ) : (
                <div className='flex flex-wrap items-center gap-3'>
                  <Button asChild>
                    <Link href='/properties'>
                      <Building2 className='size-4' /> Browse properties
                    </Link>
                  </Button>
                  <Button asChild variant='outline'>
                    <Link href='/applications'>View my applications</Link>
                  </Button>
                </div>
              )}
            </WireframeCard>
          </div>
        )}
      </section>
    </RequireSession>
  );
}

function ApplicationCostNotice({ propertyId }) {
  const { data: property } = useProperty(propertyId);
  if (!property) return null;
  return <FeeBreakdown property={property} emphasizeApplication />;
}
