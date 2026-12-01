'use client';

import ScorecardDetail from '@/components/transparency/ScorecardDetail';
import { use } from 'react';

export default function ScorecardPage({ params }) {
  const { id } = use(params);
  return (
    <section className='container m-auto max-w-3xl px-6 py-10'>
      <ScorecardDetail id={id} />
    </section>
  );
}
