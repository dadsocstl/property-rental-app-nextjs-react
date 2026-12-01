'use client';

import { SampleBadge } from '@/components/transparency/Disclaimer';
import { money } from '@/components/admin/primitives';
import { useFeeComparison } from '@/hooks/use-transparency';
import Link from 'next/link';

export default function FeeComparison({ properties }) {
  const { data, isLoading } = useFeeComparison(properties);
  if (!properties?.length) return null;
  if (isLoading) return <p className='text-sm text-muted-foreground'>Comparing move-in costs…</p>;
  const rows = data ?? [];

  return (
    <div className='overflow-x-auto rounded-xl border border-border/70'>
      <table className='w-full min-w-[36rem] text-left text-sm'>
        <caption className='sr-only'>Side-by-side base rent, mandatory monthly cost, and move-in cash for saved listings</caption>
        <thead className='bg-secondary/40 text-xs uppercase tracking-wide text-muted-foreground'>
          <tr>
            <th className='px-4 py-3 font-medium'>Listing</th>
            <th className='px-4 py-3 font-medium'>Base rent</th>
            <th className='px-4 py-3 font-medium'>Total mandatory monthly</th>
            <th className='px-4 py-3 font-medium'>Total move-in cash</th>
            <th className='px-4 py-3 font-medium'>Fees itemized?</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.property_id} className='border-t border-border/60'>
              <td className='px-4 py-3'>
                <Link href={`/properties/${row.property_id}`} className='font-medium text-primary hover:underline'>
                  {row.name}
                </Link>
                <div className='flex items-center gap-2 text-xs text-muted-foreground'>
                  {[row.street, row.city].filter(Boolean).join(', ')}
                  <SampleBadge show={row.is_sample} />
                </div>
              </td>
              <td className='px-4 py-3 tabular-nums'>{money(row.base_rent_cents, { precise: true })}</td>
              <td className='px-4 py-3 tabular-nums font-medium'>{money(row.total_mandatory_monthly_cents, { precise: true })}</td>
              <td className='px-4 py-3 tabular-nums font-medium'>{money(row.total_move_in_cash_cents, { precise: true })}</td>
              <td className='px-4 py-3'>{row.has_itemization ? 'Yes' : 'No — only base rent'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
