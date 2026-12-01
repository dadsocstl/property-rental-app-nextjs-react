'use client';

import { SampleBadge } from '@/components/transparency/Disclaimer';
import { money } from '@/components/admin/primitives';
import { useFeeBreakdown } from '@/hooks/use-transparency';
import Link from 'next/link';

function Row({ label, cents, hint, strong }) {
  return (
    <div className={`flex items-start justify-between gap-4 ${strong ? 'font-semibold' : ''}`}>
      <div>
        <p>{label}</p>
        {hint && <p className='text-xs font-normal text-muted-foreground'>{hint}</p>}
      </div>
      <p className='tabular-nums'>{money(cents, { precise: true })}</p>
    </div>
  );
}

export default function FeeBreakdown({ property, emphasizeApplication = false }) {
  const { data, isLoading } = useFeeBreakdown(property);
  if (isLoading) return <p className='text-sm text-muted-foreground'>Loading move-in costs…</p>;
  if (!data) return null;

  return (
    <div className='rounded-xl border border-border/70 bg-card/40 p-5'>
      <div className='mb-4 flex items-center justify-between gap-3'>
        <h3 className='font-display text-lg font-bold'>Move-in and monthly costs</h3>
        <SampleBadge show={data.is_sample} />
      </div>
      {!data.has_itemization ? (
        <p className='text-sm text-muted-foreground'>
          The landlord has not itemized mandatory add-on fees for this listing yet. Only the advertised base rent is
          shown. Ask for a written fee list before you apply or sign.
        </p>
      ) : null}
      <div className='flex flex-col gap-2 text-sm'>
        <Row label='Base rent' cents={data.base_rent_cents} />
        {data.monthly_mandatory.map((fee) => (
          <Row key={fee.id} label={fee.name} cents={fee.amount_cents} hint={fee.applies_when} />
        ))}
        <Row label='Total mandatory monthly' cents={data.total_mandatory_monthly_cents} strong />
        {data.monthly_conditional.length > 0 && (
          <div className='mt-2 border-t border-border/60 pt-2'>
            <p className='mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground'>If they apply</p>
            {data.monthly_conditional.map((fee) => (
              <Row
                key={fee.id}
                label={fee.name}
                cents={fee.amount_cents}
                hint={fee.applies_when || 'Conditional (for example, pet rent)'}
              />
            ))}
          </div>
        )}
        <div className='mt-2 border-t border-border/60 pt-2'>
          <p className='mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground'>One-time move-in cash</p>
          {data.one_time.length === 0 && data.has_itemization ? (
            <p className='text-muted-foreground'>No one-time fees have been itemized.</p>
          ) : (
            data.one_time.map((fee) => (
              <Row
                key={fee.id}
                label={fee.name}
                cents={fee.amount_cents}
                hint={
                  /application/i.test(fee.name)
                    ? fee.refundable
                      ? `Application fee — refundable${fee.refund_policy ? `: ${fee.refund_policy}` : ''}`
                      : `Application fee — not refundable${fee.refund_policy ? `: ${fee.refund_policy}` : ''}`
                    : fee.refundable
                      ? `Refundable${fee.refund_policy ? `: ${fee.refund_policy}` : ''}`
                      : fee.applies_when
                }
              />
            ))
          )}
          <Row label='Total move-in cash (itemized)' cents={data.total_move_in_cash_cents} strong />
        </div>
      </div>
      {emphasizeApplication && (
        <div className='mt-4 rounded-lg border border-border bg-background/80 p-3 text-sm'>
          <p className='font-medium'>Application fee (before you apply)</p>
          {data.application_fees.length === 0 ? (
            <p className='text-muted-foreground'>No application fee has been itemized on this listing.</p>
          ) : (
            data.application_fees.map((fee) => (
              <p key={fee.name}>
                {fee.name}: {money(fee.amount_cents, { precise: true })} — {fee.refundable ? 'refundable' : 'not refundable'}
                {fee.refund_policy ? `. ${fee.refund_policy}` : ''}
              </p>
            ))
          )}
        </div>
      )}
      <p className='mt-3 text-xs text-muted-foreground'>
        Figures come from the landlord&apos;s itemization plus advertised base rent. They are not a legal finding that a
        fee is allowed.{' '}
        <Link href='/scorecards' className='text-primary hover:underline'>
          View landlord scorecards
        </Link>
        .
      </p>
    </div>
  );
}
