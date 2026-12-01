'use client';

import { ScorecardAccuracyNote } from '@/components/transparency/Disclaimer';
import ScorecardCard from '@/components/transparency/ScorecardCard';
import Spinner from '@/components/Spinner';
import { Input } from '@/components/ui/input';
import { useManagementEntities } from '@/hooks/use-transparency';
import Link from 'next/link';
import { useState } from 'react';

export default function ScorecardsPage() {
  const [q, setQ] = useState('');
  const { data, isLoading } = useManagementEntities(q);

  return (
    <section className='container m-auto flex max-w-4xl flex-col gap-8 px-6 py-10'>
      <header className='flex flex-col gap-3'>
        <h1 className='font-display text-3xl font-bold'>Landlord and property-management scorecards</h1>
        <ScorecardAccuracyNote />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder='Search by legal name or DBA' aria-label='Search scorecards' />
      </header>
      {isLoading ? (
        <Spinner loading />
      ) : (
        <div className='grid gap-4'>
          {(data ?? []).map((entity) => (
            <ScorecardCard key={entity.id} entity={entity} />
          ))}
          {(data ?? []).length === 0 && <p className='text-muted-foreground'>No entities match that search.</p>}
        </div>
      )}
      <p className='text-sm text-muted-foreground'>
        Scanning a lease before you sign?{' '}
        <Link href='/lease-scan' className='text-primary hover:underline'>
          Open the lease clause scanner
        </Link>
        .
      </p>
    </section>
  );
}
