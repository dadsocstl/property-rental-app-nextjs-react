'use client';

import SectionHeading from '@/components/SectionHeading';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { AlertTriangle, ArrowRight, CheckCircle2, FileSearch } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';

const EXAMPLES = [
  {
    id: 'fees',
    tab: 'Hidden Monthly Fees',
    risk: 'High Impact · Cost Clarity',
    beforeTitle: 'Original Lease Clause (Illustrative)',
    beforeText:
      '"Tenant shall remit monthly Base Rent plus an administrative portal convenience fee ($29.00), mandatory valet waste assessment ($45.00), and common-area utility allocation billed at Landlord’s sole discretion."',
    afterTitle: 'Plain-English Audit Flag',
    afterSummary:
      'Adds $74+/month in mandatory non-rent fees and leaves common-area utility billing uncapped.',
    bullets: [
      'True monthly cost is at least $74/mo higher than the advertised rent.',
      'Ask for a written cap or itemized prior-12-month utility history before signing.',
    ],
  },
  {
    id: 'renewal',
    tab: 'Auto-Renewal Trap',
    risk: 'Medium Impact · Notice Window',
    beforeTitle: 'Original Lease Clause (Illustrative)',
    beforeText:
      '"Unless written notice of non-renewal is received via certified mail at least ninety (90) days prior to expiration, this Agreement automatically renews for an additional twelve (12) month term at a 9% increase."',
    afterTitle: 'Plain-English Audit Flag',
    afterSummary:
      'Locks you into a full extra year with a 9% rent hike if you miss a 90-day certified-mail deadline.',
    bullets: [
      'Standard month-to-month holdover with 30–60 days email notice is far more flexible.',
      'Calendar the opt-out date immediately or negotiate renewal terms in writing.',
    ],
  },
  {
    id: 'deposit',
    tab: 'Deposit Return Rules',
    risk: 'High Impact · Statutory Protection',
    beforeTitle: 'Original Lease Clause (Illustrative)',
    beforeText:
      '"Security deposit shall be refunded within sixty (60) days following surrender, less a non-refundable $350 turnover cleaning charge regardless of unit condition."',
    afterTitle: 'Plain-English Audit Flag',
    afterSummary:
      '60-day refund window exceeds Missouri’s 30-day statutory return limit (RSMo § 535.300) and deducts routine wear.',
    bullets: [
      'Missouri law requires itemized accounting and deposit return within 30 days.',
      'Document move-in condition with timestamped photos in your Document Library.',
    ],
  },
];

export default function LeaseScanShowcase() {
  const [selected, setSelected] = useState(EXAMPLES[0].id);
  const current = EXAMPLES.find((e) => e.id === selected) || EXAMPLES[0];

  return (
    <section className='border-y border-border/60 bg-muted/35 py-20'>
      <div className='container flex min-w-0 flex-col gap-10'>
        <div className='flex flex-col justify-between gap-6 md:flex-row md:items-end'>
          <SectionHeading
            index='03'
            eyebrow='Renter Protection'
            title='Plain-English Lease Scan'
          >
            Upload any residential lease PDF to surface hidden fees, auto-renewal traps, and deposit clauses before you
            sign.
          </SectionHeading>
          <div className='flex flex-wrap gap-3'>
            <Button asChild>
              <Link href='/lease-scan'>
                <FileSearch className='size-4' /> Scan Your Lease <ArrowRight className='size-4' />
              </Link>
            </Button>
            <Button asChild variant='outline'>
              <Link href='/neighborhoods'>Neighborhood Guides</Link>
            </Button>
          </div>
        </div>

        <div className='flex flex-col gap-5'>
          <div className='flex flex-wrap items-center justify-between gap-3'>
            <div
              role='tablist'
              aria-label='Illustrative lease clause examples'
              className='inline-flex flex-wrap gap-1.5 rounded-xl border border-border/70 bg-card p-1'
            >
              {EXAMPLES.map((item) => {
                const active = item.id === current.id;
                return (
                  <button
                    key={item.id}
                    type='button'
                    role='tab'
                    aria-selected={active}
                    onClick={() => setSelected(item.id)}
                    className={cn(
                      'rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-sm',
                      active ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {item.tab}
                  </button>
                );
              })}
            </div>
            <span className='text-xs text-muted-foreground'>
              Illustrative example only — not legal advice
            </span>
          </div>

          <div className='grid min-w-0 grid-cols-1 gap-6 lg:grid-cols-2 [&>*]:min-w-0'>
            <article className='flex flex-col gap-4 rounded-2xl border border-border/80 bg-card/70 p-6'>
              <div className='flex items-center justify-between gap-2'>
                <span className='inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground'>
                  <AlertTriangle className='size-4 text-accent' aria-hidden='true' />
                  Before · Dense Legalese
                </span>
                <Badge variant='outline'>Illustrative</Badge>
              </div>
              <h3 className='font-display text-lg font-semibold'>{current.beforeTitle}</h3>
              <blockquote className='rounded-xl border border-border/60 bg-background/60 p-4 font-serif text-base italic leading-relaxed text-muted-foreground'>
                {current.beforeText}
              </blockquote>
            </article>

            <article className='flex flex-col gap-4 rounded-2xl border border-primary/50 bg-card p-6 shadow-lg'>
              <div className='flex items-center justify-between gap-2'>
                <span className='inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-primary'>
                  <CheckCircle2 className='size-4 text-primary' aria-hidden='true' />
                  After · Plain-English Audit
                </span>
                <Badge className='bg-primary/20 text-primary border border-primary/40'>{current.risk}</Badge>
              </div>
              <h3 className='font-display text-lg font-semibold'>{current.afterTitle}</h3>
              <p className='text-sm font-medium leading-relaxed text-foreground'>{current.afterSummary}</p>
              <ul className='space-y-2 border-t border-border/60 pt-3 text-sm text-muted-foreground'>
                {current.bullets.map((b) => (
                  <li key={b} className='flex items-start gap-2'>
                    <span className='mt-1.5 size-1.5 shrink-0 rounded-full bg-primary' aria-hidden='true' />
                    <span>{b}</span>
                  </li>
                ))}
              </ul>
            </article>
          </div>
        </div>
      </div>
    </section>
  );
}
