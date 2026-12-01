'use client';

import {
  EmptyRow,
  PageHeader,
  QueryState,
  StatusBadge,
  TableShell,
  Td,
  Th,
  money,
  shortDate,
} from '@/components/admin/primitives';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { refreshDb } from '@/hooks/use-data';
import { decideRenewal, listRenewalAlerts, runLeaseRenewalScan } from '@/lib/property-insights';
import { useState } from 'react';
import { toast } from 'react-toastify';
import useSWR from 'swr';

const options = { revalidateOnFocus: false };

export default function RenewalsView() {
  const { data, error, isLoading, mutate } = useSWR(['db', 'admin', 'renewals'], () => listRenewalAlerts(), options);
  const rows = data ?? [];
  const pending = rows.filter((row) => row.status === 'pending' || row.status === 'insufficient_data');
  const [scanning, setScanning] = useState(false);

  const scan = async () => {
    setScanning(true);
    try {
      const result = await runLeaseRenewalScan();
      toast.success(`Scanned ${result?.scanned ?? 0} expiring lease${result?.scanned === 1 ? '' : 's'}.`);
      mutate();
      refreshDb();
    } catch (error) {
      toast.error(error.message);
    } finally {
      setScanning(false);
    }
  };

  return (
    <div className='space-y-8'>
      <PageHeader
        title='Lease renewals'
        description='Alerts are filed 90 days before a lease ends. The suggested asking rent uses a refreshed RentCast estimate and the HUD Fair Market Rent for that bedroom size. Approving updates the unit asking rent for the next term; the current lease is left unchanged until you write the new one.'
      >
        <Button variant='outline' disabled={scanning} onClick={scan}>
          {scanning ? 'Scanning…' : 'Scan expiring leases'}
        </Button>
      </PageHeader>
      <QueryState error={error} isLoading={isLoading}>
        <TableShell>
          <thead>
            <tr>
              <Th>Property</Th>
              <Th>Tenant</Th>
              <Th>Ends</Th>
              <Th>Current</Th>
              <Th>Suggested</Th>
              <Th>HUD FMR</Th>
              <Th>Status</Th>
              <Th></Th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <EmptyRow cols={8} message='No leases are due for renewal in the next 90 days.' />
            )}
            {rows.map((row) => (
              <RenewalRow key={row.id} row={row} onDone={() => { mutate(); refreshDb(); }} />
            ))}
          </tbody>
        </TableShell>
        {pending.length > 0 && (
          <p className='text-sm text-muted-foreground'>{pending.length} renewal{pending.length === 1 ? '' : 's'} waiting for a decision.</p>
        )}
      </QueryState>
    </div>
  );
}

function RenewalRow({ row, onDone }) {
  const [note, setNote] = useState(row.landlordNote ?? '');
  const [pending, setPending] = useState(false);
  const open = row.status === 'pending' || row.status === 'insufficient_data';

  const decide = async (decision) => {
    setPending(true);
    try {
      const result = await decideRenewal(row.id, { decision, note });
      toast.success(result?.message || 'Saved');
      onDone?.();
    } catch (error) {
      toast.error(error.message);
    } finally {
      setPending(false);
    }
  };

  return (
    <tr className='align-top'>
      <Td>
        <div className='font-medium'>{row.propertyName}</div>
        <div className='text-sm text-muted-foreground'>{row.unitName}</div>
        {row.suggestionNote && <p className='mt-2 max-w-sm text-xs text-muted-foreground'>{row.suggestionNote}</p>}
      </Td>
      <Td>{row.tenantName || '—'}</Td>
      <Td>{shortDate(row.windowEnd)}</Td>
      <Td>{money(row.currentRentCents)}</Td>
      <Td className='font-medium'>{row.suggestedRentCents != null ? money(row.suggestedRentCents) : '—'}</Td>
      <Td>
        {row.hudFmrCents != null ? money(row.hudFmrCents) : '—'}
        {row.hudYear && row.hudYear !== 'sample' ? <span className='block text-xs text-muted-foreground'>{row.hudYear}</span> : null}
      </Td>
      <Td>
        <StatusBadge status={row.status} />
      </Td>
      <Td>
        {open ? (
          <div className='space-y-2'>
            <Textarea
              rows={2}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder='Optional note'
            />
            <div className='flex flex-wrap gap-2'>
              <Button size='sm' disabled={pending || row.suggestedRentCents == null} onClick={() => decide('approved')}>
                Approve
              </Button>
              <Button size='sm' variant='outline' disabled={pending} onClick={() => decide('dismissed')}>
                Dismiss
              </Button>
            </div>
          </div>
        ) : (
          <span className='text-sm text-muted-foreground'>{row.approvedAt ? shortDate(row.approvedAt) : ''}</span>
        )}
      </Td>
    </tr>
  );
}
