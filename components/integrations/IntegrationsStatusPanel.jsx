'use client';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { WireframeCard, WireframeGrid } from '@/components/layout/Wireframe';
import { useSession } from '@/context/SessionContext';
import { ArrowRight, Building2, CreditCard, Landmark, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import useSWR from 'swr';

const fetcher = (url) => fetch(url).then((r) => r.json());

function StatusPill({ ok, label }) {
  return (
    <Badge
      variant={ok ? 'default' : 'outline'}
      className={ok ? 'bg-primary/20 text-primary border border-primary/40' : 'text-muted-foreground'}
    >
      {label}
    </Badge>
  );
}

export default function IntegrationsStatusPanel({ compact = false }) {
  const { data } = useSWR('/api/integrations/status', fetcher, { revalidateOnFocus: false });
  const { session, openSignIn } = useSession();

  const cards = [
    {
      key: 'escrow',
      icon: Landmark,
      title: 'Contractor Escrow',
      statusOk: true,
      statusLabel: data?.escrow?.mode === 'stripe-connect' ? 'Stripe Connect' : 'Ledger Active',
      summary: 'Milestone-based double-entry escrow ledger, lien waivers, change orders, and inspector sign-off.',
      href: session ? '/admin/escrow' : '/escrow',
      cta: session ? 'Open Escrow Dashboard' : 'Explore Escrow Hub',
      secondaryHref: '/contractor',
      secondaryLabel: 'Contractor Portal',
    },
    {
      key: 'plaid',
      icon: Building2,
      title: 'Plaid Bank & Verification',
      statusOk: Boolean(data?.plaid?.configured),
      statusLabel: data?.plaid?.configured ? `Connected (${data.plaid.env})` : 'Not configured',
      summary: 'Applicant bank verification, income checks, identity verification (IDV), and renter bank linking.',
      href: '/apply',
      cta: 'Applicant Verification',
      secondaryHref: '/renter',
      secondaryLabel: 'Renter Bank Link',
    },
    {
      key: 'stripe',
      icon: CreditCard,
      title: 'Stripe Payments',
      statusOk: Boolean(data?.stripe?.configured),
      statusLabel:
        data?.stripe?.mode === 'live'
          ? 'Live Mode'
          : data?.stripe?.mode === 'test'
            ? 'Test Mode'
            : 'Not configured',
      summary: 'Card & ACH rent checkout, automated payment receipts, and rent ledger reconciliation.',
      href: '/renter',
      cta: 'Renter Checkout',
      secondaryHref: '/admin/rent',
      secondaryLabel: 'Rent Ledger',
    },
    {
      key: 'oidc',
      icon: ShieldCheck,
      title: 'AletheLabs SSO (OIDC)',
      statusOk: Boolean(data?.oidc?.enabled),
      statusLabel: data?.oidc?.enabled ? 'Enabled' : 'Ready',
      summary: 'Verified git.alethelabs.dev & @dadsoc.com sign-in bridged directly into Supabase RLS sessions.',
      href: null,
      cta: session ? 'Signed In' : 'Sign In with SSO',
    },
  ];

  return (
    <div className='flex min-w-0 flex-col gap-5'>
      <div className='flex flex-wrap items-end justify-between gap-4'>
        <div className='min-w-0'>
          <p className='text-xs font-semibold uppercase tracking-[0.24em] text-primary'>Connected Services</p>
          <h2 className={compact ? 'font-display text-2xl font-bold' : 'font-display text-3xl font-bold'}>
            Escrow, Plaid & Stripe Readiness
          </h2>
        </div>
        {!session && (
          <Button size='sm' onClick={openSignIn}>
            Sign in to connect features
          </Button>
        )}
      </div>

      <WireframeGrid cols={compact ? '2' : '4'}>
        {cards.map(({ key, icon: Icon, title, statusOk, statusLabel, summary, href, cta, secondaryHref, secondaryLabel }) => (
          <WireframeCard key={key} className='flex flex-col justify-between gap-4'>
            <div className='flex flex-col gap-3'>
              <div className='flex items-center justify-between gap-2'>
                <span className='flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-primary'>
                  <Icon className='size-4' aria-hidden='true' />
                </span>
                <StatusPill ok={statusOk} label={statusLabel} />
              </div>
              <h3 className='font-display text-lg font-semibold leading-snug'>{title}</h3>
              <p className='text-sm leading-relaxed text-muted-foreground'>{summary}</p>
            </div>
            <div className='flex flex-wrap items-center gap-2 border-t border-border/60 pt-3'>
              {href ? (
                <Button asChild size='sm' variant='secondary' className='max-w-full'>
                  <Link href={href}>
                    {cta} <ArrowRight className='size-3.5' />
                  </Link>
                </Button>
              ) : (
                <Button size='sm' variant='outline' disabled={Boolean(session)} onClick={openSignIn}>
                  {cta}
                </Button>
              )}
              {secondaryHref && (
                <Button asChild size='sm' variant='ghost'>
                  <Link href={secondaryHref}>{secondaryLabel}</Link>
                </Button>
              )}
            </div>
          </WireframeCard>
        ))}
      </WireframeGrid>
    </div>
  );
}
