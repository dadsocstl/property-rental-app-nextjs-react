'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { isPlatformAdmin, listPendingVerifications, reviewVerification, listOpenReports, reviewReport, listFairHousingFlags } from '@/lib/offmarket';

export default function OffMarketAdminView() {
  const [allowed, setAllowed] = useState(null);
  const [verifications, setVerifications] = useState([]);
  const [reports, setReports] = useState([]);
  const [flags, setFlags] = useState([]);
  const [error, setError] = useState('');

  async function load() {
    const ok = await isPlatformAdmin();
    setAllowed(ok);
    if (!ok) return;
    const [nextV, nextR, nextF] = await Promise.all([
      listPendingVerifications(),
      listOpenReports(),
      listFairHousingFlags(),
    ]);
    setVerifications(nextV);
    setReports(nextR);
    setFlags(nextF);
  }
  useEffect(() => { load().catch((err) => setError(err.message)); }, []);

  if (allowed === false) {
    return (
      <p className='text-sm text-muted-foreground'>
        Ownership reviews, abuse reports, and Fair Housing flags are limited to administrators of the platform operator
        organization (set <code>organizations.is_operator</code> on the primary organization). Ordinary landlords
        cannot review their own proof of ownership.
      </p>
    );
  }
  if (allowed == null) return <p className='text-sm text-muted-foreground'>Loading…</p>;

  return (
    <div className='space-y-10'>
      <div>
        <h1 className='font-display text-3xl font-bold'>Off-market review</h1>
        <p className='mt-2 text-sm text-muted-foreground'>Ownership verifications, abuse reports, and Fair Housing flags.</p>
      </div>
      {error ? <p className='text-sm text-destructive'>{error}</p> : null}
      <section className='space-y-3'>
        <h2 className='font-display text-xl font-semibold'>Ownership verifications</h2>
        {verifications.length ? verifications.map((row) => (
          <div key={row.id} className='rounded-lg border border-border/70 p-4 text-sm'>
            <p className='font-medium'>{row.title} · {row.city}, {row.state}</p>
            <p className='text-muted-foreground'>{row.status} · document {row.document_id || 'not attached'}</p>
            <div className='mt-2 flex gap-2'>
              <Button size='sm' onClick={() => reviewVerification(row.id, 'approved').then(load)}>Approve</Button>
              <Button size='sm' variant='outline' onClick={() => reviewVerification(row.id, 'needs_more').then(load)}>Need more</Button>
              <Button size='sm' variant='outline' onClick={() => reviewVerification(row.id, 'rejected').then(load)}>Reject</Button>
            </div>
          </div>
        )) : <p className='text-sm text-muted-foreground'>No pending reviews.</p>}
      </section>
      <section className='space-y-3'>
        <h2 className='font-display text-xl font-semibold'>Reports</h2>
        {reports.length ? reports.map((row) => (
          <div key={row.id} className='rounded-lg border border-border/70 p-4 text-sm'>
            <p>{row.reason}</p>
            <p className='text-muted-foreground'>{row.status} · {String(row.created_at).slice(0, 10)}</p>
            <div className='mt-2 flex gap-2'>
              <Button size='sm' variant='outline' onClick={() => reviewReport(row.id, 'reviewed').then(load)}>Mark reviewed</Button>
              <Button size='sm' variant='outline' onClick={() => reviewReport(row.id, 'actioned').then(load)}>Actioned</Button>
              <Button size='sm' variant='ghost' onClick={() => reviewReport(row.id, 'dismissed').then(load)}>Dismiss</Button>
            </div>
          </div>
        )) : <p className='text-sm text-muted-foreground'>No reports.</p>}
      </section>
      <section className='space-y-3'>
        <h2 className='font-display text-xl font-semibold'>Fair Housing flags</h2>
        {flags.length ? flags.map((row) => (
          <div key={row.id} className='rounded-lg border border-border/70 p-4 text-sm'>
            <p className='font-medium'>{row.source}: {(Array.isArray(row.hits) ? row.hits : []).join(', ')}</p>
            <p className='text-muted-foreground'>{row.excerpt}</p>
          </div>
        )) : <p className='text-sm text-muted-foreground'>No flags recorded.</p>}
      </section>
    </div>
  );
}
