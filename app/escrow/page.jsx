import EscrowDisclosure from '@/components/escrow/EscrowDisclosure';
import IntegrationsStatusPanel from '@/components/integrations/IntegrationsStatusPanel';
import { WireframeCard, WireframeGrid, WireframePage } from '@/components/layout/Wireframe';
import SectionHeading from '@/components/SectionHeading';
import { Button } from '@/components/ui/button';
import { ArrowRight, CheckCircle2, FileCheck2, HardHat, Landmark, Scale } from 'lucide-react';
import Link from 'next/link';

export const metadata = {
  title: 'Contractor Escrow & Payments Hub',
  description:
    'Milestone-based contractor escrow ledger, lien waivers, inspector sign-offs, and Plaid & Stripe payment readiness.',
};

const WORKFLOW_STEPS = [
  {
    index: '01',
    icon: Landmark,
    title: 'Project & Milestone Schedule',
    body: 'Set contract value, retainage %, and per-milestone or full funding across mobilization, rough-in, inspection, completion, and punch list.',
  },
  {
    index: '02',
    icon: HardHat,
    title: 'Evidence & Lien Waivers',
    body: 'General contractors and subcontractors upload photo evidence, invoices, and conditional lien waivers tied directly to each milestone.',
  },
  {
    index: '03',
    icon: FileCheck2,
    title: 'Inspector & Owner Approval',
    body: 'Inspectors sign off inspection gates; owners approve, request revisions, or open structured milestone disputes with full audit history.',
  },
  {
    index: '04',
    icon: Scale,
    title: 'Append-Only Double-Entry Ledger',
    body: 'Every cent is tracked across owner_funding, escrow_clearing, escrow_held, retainage_held, and contractor_payout with Postgres immutability triggers.',
  },
];

export default function EscrowHubPage() {
  return (
    <WireframePage>
      <div className='flex flex-col gap-6 rounded-2xl border border-border/70 bg-card/60 p-6 md:p-10'>
        <SectionHeading
          as='h1'
          index='01'
          eyebrow='Contractor Escrow'
          title='Milestone escrow built into property management'
        >
          Fund renovations, turnovers, and capital repairs in stages. Contractors and subcontractors get paid as work is
          proven, backed by an append-only double-entry ledger, lien waivers, and compliance tracking.
        </SectionHeading>

        <div className='flex flex-wrap items-center gap-3'>
          <Button asChild>
            <Link href='/admin/escrow'>
              Open Landlord Escrow Dashboard <ArrowRight className='size-4' />
            </Link>
          </Button>
          <Button asChild variant='secondary'>
            <Link href='/contractor'>Open Contractor Portal</Link>
          </Button>
          <Button asChild variant='outline'>
            <Link href='/admin/escrow/contractors'>Contractors & Compliance</Link>
          </Button>
        </div>

        <EscrowDisclosure />
      </div>

      <WireframeGrid cols='4'>
        {WORKFLOW_STEPS.map(({ index, icon: Icon, title, body }) => (
          <WireframeCard key={index} className='flex flex-col gap-3'>
            <div className='flex items-center justify-between'>
              <span className='font-serif text-sm italic tracking-[0.2em] text-accent'>{index}</span>
              <Icon className='size-4 text-primary' aria-hidden='true' />
            </div>
            <h2 className='font-display text-lg font-semibold'>{title}</h2>
            <p className='text-sm leading-relaxed text-muted-foreground'>{body}</p>
          </WireframeCard>
        ))}
      </WireframeGrid>

      <IntegrationsStatusPanel />

      <WireframeCard className='flex flex-col gap-4 bg-muted/40 md:flex-row md:items-center md:justify-between'>
        <div className='flex items-start gap-3'>
          <CheckCircle2 className='mt-0.5 size-5 shrink-0 text-primary' aria-hidden='true' />
          <div>
            <h2 className='font-display text-lg font-semibold'>Row-Level Security & Compliance</h2>
            <p className='text-sm text-muted-foreground'>
              Tenants never see contractor escrow agreements or invoices. General contractors see their full project;
              subcontractors see only milestones assigned to their split.
            </p>
          </div>
        </div>
        <Button asChild variant='outline' className='shrink-0'>
          <Link href='/admin'>Go to Management Overview</Link>
        </Button>
      </WireframeCard>
    </WireframePage>
  );
}
