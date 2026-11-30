'use client';

import { money, monthLabel, shortDate, titleCase } from '@/components/admin/primitives';
import { Button } from '@/components/ui/button';
import { useReceiptSummary, useDocumentAction } from '@/hooks/use-documents';
import { RECEIPT_ACCEPT, uploadDocument } from '@/lib/documents';
import { Camera, Download } from 'lucide-react';
import { useRef, useState } from 'react';

function exportCsv(receipts) {
  const header = ['Date', 'Vendor', 'Category', 'Property', 'Method', 'Amount', 'Title'];
  const rows = receipts.map((r) => [
    r.receipt_date ?? r.created_at?.slice(0, 10) ?? '',
    r.vendor_name ?? '',
    r.tax_category ?? '',
    r.property_name ?? '',
    r.payment_method ?? '',
    ((r.amount_cents ?? 0) / 100).toFixed(2),
    r.title ?? '',
  ]);
  const escape = (v) => `"${String(v).replaceAll('"', '""')}"`;
  const csv = [header, ...rows].map((row) => row.map(escape).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'receipts.csv';
  a.click();
  URL.revokeObjectURL(url);
}

export default function ReceiptsView({ filters, onOpen }) {
  const { data, error, isLoading } = useReceiptSummary(filters);
  const { run, pending } = useDocumentAction();
  const cameraRef = useRef(null);
  const [snapOpen, setSnapOpen] = useState(false);
  const [draft, setDraft] = useState({ vendorName: '', amount: '', receiptDate: '', taxCategory: 'supplies' });

  async function onSnap(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const amountCents = draft.amount ? Math.round(Number(draft.amount) * 100) : null;
    const ok = await run(() =>
      uploadDocument(file, {
        title: draft.vendorName ? `Receipt — ${draft.vendorName}` : file.name.replace(/\.[^.]+$/, ''),
        category: 'receipt',
        vendorName: draft.vendorName,
        amountCents,
        receiptDate: draft.receiptDate || new Date().toISOString().slice(0, 10),
        taxCategory: draft.taxCategory,
        propertyId: filters?.propertyId || undefined,
      })
    );
    if (ok) setSnapOpen(false);
  }

  if (error) return <p className='text-sm text-destructive'>{error.message}</p>;
  if (isLoading || !data) {
    return (
      <div role='status' className='h-40 animate-pulse rounded-xl bg-muted'>
        <span className='sr-only'>Loading receipts…</span>
      </div>
    );
  }

  return (
    <div className='flex flex-col gap-6'>
      <div className='flex flex-wrap items-center justify-between gap-3'>
        <p className='text-sm text-muted-foreground'>
          Total <span className='font-semibold text-foreground tabular-nums'>{money(data.totalCents, { precise: true })}</span> across{' '}
          {data.receipts.length} receipt{data.receipts.length === 1 ? '' : 's'}.
        </p>
        <div className='flex flex-wrap gap-2'>
          <Button size='sm' variant='outline' onClick={() => setSnapOpen((v) => !v)}>
            <Camera /> Snap or upload a receipt
          </Button>
          <Button size='sm' variant='outline' onClick={() => exportCsv(data.receipts)} disabled={!data.receipts.length}>
            <Download /> Export CSV
          </Button>
        </div>
      </div>

      {snapOpen && (
        <form
          className='grid gap-3 rounded-xl border border-border/70 bg-card/50 p-4 sm:grid-cols-2 lg:grid-cols-4'
          onSubmit={(e) => e.preventDefault()}
        >
          <label className='flex flex-col gap-1 text-sm'>
            Vendor
            <input
              className='rounded-md border border-input bg-background px-3 py-2'
              value={draft.vendorName}
              onChange={(e) => setDraft({ ...draft, vendorName: e.target.value })}
            />
          </label>
          <label className='flex flex-col gap-1 text-sm'>
            Amount (USD)
            <input
              type='number'
              min='0'
              step='0.01'
              className='rounded-md border border-input bg-background px-3 py-2'
              value={draft.amount}
              onChange={(e) => setDraft({ ...draft, amount: e.target.value })}
            />
          </label>
          <label className='flex flex-col gap-1 text-sm'>
            Date
            <input
              type='date'
              className='rounded-md border border-input bg-background px-3 py-2'
              value={draft.receiptDate}
              onChange={(e) => setDraft({ ...draft, receiptDate: e.target.value })}
            />
          </label>
          <label className='flex flex-col gap-1 text-sm'>
            Category
            <select
              className='rounded-md border border-input bg-background px-3 py-2'
              value={draft.taxCategory}
              onChange={(e) => setDraft({ ...draft, taxCategory: e.target.value })}
            >
              <option value='repairs'>Repairs and maintenance</option>
              <option value='supplies'>Supplies</option>
              <option value='utilities'>Utilities</option>
              <option value='insurance'>Insurance</option>
              <option value='professional'>Professional services</option>
              <option value='travel'>Travel</option>
              <option value='rent'>Rent</option>
              <option value='other'>Other</option>
            </select>
          </label>
          <div className='sm:col-span-2 lg:col-span-4'>
            <input ref={cameraRef} type='file' accept={RECEIPT_ACCEPT} capture='environment' className='sr-only' onChange={onSnap} />
            <Button type='button' disabled={pending} onClick={() => cameraRef.current?.click()}>
              <Camera /> Choose photo or PDF
            </Button>
          </div>
        </form>
      )}

      <dl className='grid gap-4 sm:grid-cols-3'>
        {[
          ['By month', data.byMonth, (k) => (k.includes('-') ? monthLabel(k) : k)],
          ['By category', data.byCategory, titleCase],
          ['By property', data.byProperty, (k) => k],
        ].map(([label, list, fmt]) => (
          <div key={label} className='rounded-xl border border-border/70 bg-card/40 p-4'>
            <dt className='text-xs font-semibold uppercase tracking-wider text-muted-foreground'>{label}</dt>
            <dd className='mt-3 flex flex-col gap-2 text-sm'>
              {list.length === 0 && <span className='text-muted-foreground'>No receipts yet.</span>}
              {list.map((row) => (
                <div key={row.key} className='flex justify-between gap-3'>
                  <span className='truncate'>{fmt(row.key)}</span>
                  <span className='tabular-nums font-medium'>{money(row.amount_cents, { precise: true })}</span>
                </div>
              ))}
            </dd>
          </div>
        ))}
      </dl>

      <ul className='flex flex-col divide-y divide-border/50 rounded-xl border border-border/70'>
        {data.receipts.length === 0 && <li className='p-6 text-center text-sm text-muted-foreground'>No receipts in this view.</li>}
        {data.receipts.map((r) => (
          <li key={r.id}>
            <button
              type='button'
              onClick={() => onOpen?.(r)}
              className='flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-secondary/40'
            >
              <span className='min-w-0'>
                <span className='block truncate font-medium'>{r.vendor_name || r.title}</span>
                <span className='block text-sm text-muted-foreground'>
                  {shortDate(r.receipt_date || r.created_at)}
                  {r.property_name ? ` · ${r.property_name}` : ''}
                  {r.tax_category ? ` · ${titleCase(r.tax_category)}` : ''}
                </span>
              </span>
              <span className='font-semibold tabular-nums'>{money(r.amount_cents, { precise: true })}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
