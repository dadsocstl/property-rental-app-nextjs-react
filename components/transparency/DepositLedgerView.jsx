'use client';

import AdminShell from '@/components/admin/AdminShell';
import { PageHeader, money, shortDate } from '@/components/admin/primitives';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useLeases } from '@/hooks/use-admin';
import { useDepositLedger, useTransparencyAction } from '@/hooks/use-transparency';
import * as transparency from '@/lib/transparency';
import { useState } from 'react';

const KINDS = ['collected', 'returned', 'withheld', 'interest', 'other'];

export default function DepositLedgerView() {
  const { data: leases } = useLeases();
  const { data: events, mutate } = useDepositLedger();
  const { run, pending } = useTransparencyAction();
  const [leaseId, setLeaseId] = useState('');
  const [kind, setKind] = useState('returned');
  const [amount, setAmount] = useState('');
  const [occurredOn, setOccurredOn] = useState('');
  const [notes, setNotes] = useState('');

  return (
    <AdminShell>
      <PageHeader
        title='Security deposits'
        description='Record deposits collected, returned, or withheld. These events are the only in-app source for the deposit-return scorecard metric. Leases with no ledger entry are omitted, not treated as a zero return.'
      />

      <form
        className='grid gap-3 rounded-xl border border-border/70 p-4 md:grid-cols-2'
        onSubmit={async (event) => {
          event.preventDefault();
          const result = await run(() =>
            transparency.addDepositEvent({
              lease_id: Number(leaseId),
              kind,
              amount_cents: Math.round(Number(amount) * 100),
              occurred_on: occurredOn,
              notes,
            })
          );
          if (result) {
            setAmount('');
            setNotes('');
            mutate();
          }
        }}
      >
        <div className='flex flex-col gap-1 md:col-span-2'>
          <Label htmlFor='dep-lease'>Lease</Label>
          <select id='dep-lease' className='h-10 rounded-md border border-input bg-background px-3 text-sm' value={leaseId} onChange={(e) => setLeaseId(e.target.value)} required>
            <option value=''>Select a lease</option>
            {(leases ?? []).map((lease) => (
              <option key={lease.id} value={lease.id}>
                {lease.property_name} {lease.unit_name} · {lease.first_name} {lease.last_name} · deposit {money(lease.deposit_cents)}
              </option>
            ))}
          </select>
        </div>
        <div className='flex flex-col gap-1'>
          <Label htmlFor='dep-kind'>Event</Label>
          <select id='dep-kind' className='h-10 rounded-md border border-input bg-background px-3 text-sm' value={kind} onChange={(e) => setKind(e.target.value)}>
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        </div>
        <div className='flex flex-col gap-1'>
          <Label htmlFor='dep-amount'>Amount (USD)</Label>
          <Input id='dep-amount' type='number' min='0' step='0.01' value={amount} onChange={(e) => setAmount(e.target.value)} required />
        </div>
        <div className='flex flex-col gap-1'>
          <Label htmlFor='dep-date'>Date</Label>
          <Input id='dep-date' type='date' value={occurredOn} onChange={(e) => setOccurredOn(e.target.value)} required />
        </div>
        <div className='flex flex-col gap-1'>
          <Label htmlFor='dep-notes'>Notes</Label>
          <Input id='dep-notes' value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
        <div className='md:col-span-2'>
          <Button type='submit' disabled={pending}>
            Record event
          </Button>
        </div>
      </form>

      <ul className='flex flex-col gap-2'>
        {(events ?? []).map((event) => (
          <li key={event.id} className='rounded-lg border border-border/60 p-3 text-sm'>
            <p className='font-medium'>
              {event.kind} {money(event.amount_cents, { precise: true })} · {shortDate(event.occurred_on)}
            </p>
            <p className='text-muted-foreground'>
              {event.property_name} {event.unit_name} · {event.first_name} {event.last_name} · lease deposit {money(event.deposit_cents)}
            </p>
            {event.notes && <p>{event.notes}</p>}
          </li>
        ))}
        {(events ?? []).length === 0 && <li className='text-sm text-muted-foreground'>No deposit events recorded yet.</li>}
      </ul>
    </AdminShell>
  );
}
