'use client';

import AdminShell from '@/components/admin/AdminShell';
import { PageHeader } from '@/components/admin/primitives';
import { SampleBadge, ScorecardAccuracyNote } from '@/components/transparency/Disclaimer';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useMatchingCatalog, usePendingMatches, useTransparencyAction } from '@/hooks/use-transparency';
import * as transparency from '@/lib/transparency';
import { useState } from 'react';
import Link from 'next/link';

export default function EntityReview() {
  const { data: pending, mutate } = usePendingMatches();
  const { data: catalog, mutate: mutateCatalog } = useMatchingCatalog();
  const { run, pending: busy } = useTransparencyAction();
  const [legalName, setLegalName] = useState('');
  const [dba, setDba] = useState('');
  const [entityId, setEntityId] = useState('');
  const [propertyId, setPropertyId] = useState('');
  const [evidence, setEvidence] = useState('');

  const rows = pending?.rows ?? [];
  const entities = catalog?.entities ?? [];
  const properties = catalog?.properties ?? [];

  return (
    <AdminShell>
      <PageHeader
        title='Landlord scorecards'
        description='Link a management company or LLC to listings. Automated suggestions stay proposed until you confirm or reject them. Confirmed links feed in-app maintenance and deposit metrics.'
      />
      <ScorecardAccuracyNote />

      <section className='flex flex-col gap-3'>
        <h2 className='font-display text-xl font-bold'>Matches to review</h2>
        {rows.length === 0 ? (
          <p className='text-sm text-muted-foreground'>No proposed matches right now.</p>
        ) : (
          <ul className='flex flex-col gap-3'>
            {rows.map((row) => (
              <li key={row.id} className='rounded-xl border border-border/70 p-4 text-sm'>
                <div className='flex flex-wrap items-center gap-2'>
                  <Link href={`/scorecards/${row.entity_id}`} className='font-medium text-primary hover:underline'>
                    {row.legal_name}
                  </Link>
                  <span>↔</span>
                  <span>{row.property_name}</span>
                  <SampleBadge show={row.is_sample} />
                </div>
                <p className='text-muted-foreground'>
                  {row.match_method} · {row.match_status}
                  {row.confidence != null ? ` · confidence ${row.confidence}` : ''}
                </p>
                {row.evidence && <p className='mt-1'>{row.evidence}</p>}
                <div className='mt-3 flex flex-wrap gap-2'>
                  {['confirmed', 'rejected', 'in_review'].map((status) => (
                    <Button
                      key={status}
                      size='sm'
                      variant={status === 'confirmed' ? 'default' : 'outline'}
                      disabled={busy}
                      onClick={async () => {
                        const result = await run(() => transparency.reviewEntityLink({ id: row.id, match_status: status }));
                        if (result) mutate();
                      }}
                    >
                      Mark {status}
                    </Button>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className='grid gap-4 rounded-xl border border-border/70 p-4 md:grid-cols-2'>
        <h2 className='font-display text-xl font-bold md:col-span-2'>Create an entity</h2>
        <div className='flex flex-col gap-1'>
          <Label htmlFor='entity-legal'>Legal name</Label>
          <Input id='entity-legal' value={legalName} onChange={(e) => setLegalName(e.target.value)} />
        </div>
        <div className='flex flex-col gap-1'>
          <Label htmlFor='entity-dba'>DBA (optional)</Label>
          <Input id='entity-dba' value={dba} onChange={(e) => setDba(e.target.value)} />
        </div>
        <div className='md:col-span-2'>
          <Button
            disabled={busy || !legalName.trim()}
            onClick={async () => {
              const result = await run(() => transparency.upsertManagementEntity({ legal_name: legalName, dba }));
              if (result) {
                setLegalName('');
                setDba('');
                mutateCatalog();
              }
            }}
          >
            Save entity
          </Button>
        </div>
      </section>

      <section className='grid gap-4 rounded-xl border border-border/70 p-4 md:grid-cols-2'>
        <h2 className='font-display text-xl font-bold md:col-span-2'>Propose a listing link</h2>
        <div className='flex flex-col gap-1'>
          <Label htmlFor='link-entity'>Entity</Label>
          <select id='link-entity' className='h-10 rounded-md border border-input bg-background px-3 text-sm' value={entityId} onChange={(e) => setEntityId(e.target.value)}>
            <option value=''>Select</option>
            {entities.map((e) => (
              <option key={e.id} value={e.id}>
                {e.legal_name}{e.is_sample ? ' (sample)' : ''}
              </option>
            ))}
          </select>
        </div>
        <div className='flex flex-col gap-1'>
          <Label htmlFor='link-property'>Property</Label>
          <select id='link-property' className='h-10 rounded-md border border-input bg-background px-3 text-sm' value={propertyId} onChange={(e) => setPropertyId(e.target.value)}>
            <option value=''>Select</option>
            {properties.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        <div className='md:col-span-2 flex flex-col gap-1'>
          <Label htmlFor='link-evidence'>Evidence (required for a reviewable match)</Label>
          <Textarea id='link-evidence' rows={3} value={evidence} onChange={(e) => setEvidence(e.target.value)} />
        </div>
        <div className='md:col-span-2'>
          <Button
            disabled={busy || !entityId || !propertyId}
            onClick={async () => {
              const result = await run(() =>
                transparency.linkEntityToProperty({
                  entity_id: entityId,
                  property_id: propertyId,
                  match_method: 'manual',
                  evidence,
                })
              );
              if (result) {
                setEvidence('');
                mutate();
              }
            }}
          >
            Save proposed match
          </Button>
        </div>
      </section>
    </AdminShell>
  );
}
