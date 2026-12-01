'use client';

import { PageHeader, QueryState, StatusBadge, TableShell, Td, Th, EmptyRow, humanize, money, shortDate } from '@/components/admin/primitives';
import EscrowDisclosure from '@/components/escrow/EscrowDisclosure';
import { Button, buttonVariants } from '@/components/ui/button';
import { useAdminAction } from '@/hooks/use-admin';
import { useContractorPortal, useEscrowConfig } from '@/hooks/use-escrow';
import * as escrow from '@/lib/escrow';
import { ArrowRight, ClipboardCheck, ShieldAlert } from 'lucide-react';
import Link from 'next/link';

const ROLE_LABEL = { gc: 'General contractor', sub: 'Subcontractor', inspector: 'Inspector' };

function PayoutSetup({ contractor, enabled }) {
  const { run, pending } = useAdminAction();
  if (contractor.trade === 'inspection') return null;
  if (contractor.payouts_enabled) return <span className='text-xs text-muted-foreground'>Payouts are on</span>;
  if (!enabled) return <span className='text-xs text-muted-foreground'>Payments are sent manually by the landlord</span>;
  return (
    <Button
      size='sm'
      variant='outline'
      disabled={pending}
      onClick={() =>
        run(async () => {
          const result = await escrow.payoutOnboarding(contractor.id);
          if (result?.url) window.location.assign(result.url);
          return result;
        })
      }
    >
      Set up payouts
    </Button>
  );
}

export default function ContractorPortal() {
  const { data, error, isLoading } = useContractorPortal();
  const { data: config } = useEscrowConfig();
  const paid = (data?.payouts ?? []).reduce((s, p) => s + (p.entry_type === 'reversed' ? -p.amount_cents : p.amount_cents), 0);
  return (
    <>
      <PageHeader title='Your projects' description='Milestones to submit, approvals, lien waivers and payouts for the work you do with us.' />
      <QueryState error={error} isLoading={isLoading}>
        {data && data.contractors.length === 0 && (
          <section className='flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border p-10 text-center'>
            <ShieldAlert className='size-8 text-primary' aria-hidden='true' />
            <h2 className='text-lg font-semibold'>No contractor profile yet</h2>
            <p className='max-w-md text-sm text-muted-foreground'>
              Ask the property manager to invite you with the email you signed in with. Your projects appear here as soon as they do.
            </p>
          </section>
        )}
        {data && data.contractors.length > 0 && (
          <>
            <div className='flex flex-wrap gap-3'>
              {data.contractors.map((c) => (
                <div key={c.id} className='flex flex-col gap-1 rounded-xl border border-border/70 bg-card/50 p-4'>
                  <span className='font-semibold'>{c.company_name}</span>
                  <span className='text-xs text-muted-foreground'>
                    {c.trade === 'inspection' ? 'Inspector' : c.kind === 'sub' ? 'Subcontractor' : 'General contractor'} · {humanize(c.trade)}
                  </span>
                  <PayoutSetup contractor={c} enabled={config?.stripe} />
                </div>
              ))}
              <div className='flex flex-col gap-1 rounded-xl border border-border/70 bg-card/50 p-4'>
                <span className='text-xs font-semibold uppercase tracking-wider text-muted-foreground'>Paid to you</span>
                <span className='font-display text-2xl font-bold tabular-nums'>{money(paid)}</span>
              </div>
            </div>

            <section aria-labelledby='todo-heading' className='flex flex-col gap-3'>
              <h2 id='todo-heading' className='text-xl font-semibold'>
                To do
              </h2>
              {data.todo.length === 0 ? (
                <p className='text-sm text-muted-foreground'>You are all caught up.</p>
              ) : (
                <ul className='flex flex-col gap-2'>
                  {data.todo.map((t, i) => (
                    <li key={`${t.milestone_id}-${i}`}>
                      <Link
                        href={`/contractor/projects/${t.project_id}`}
                        className='flex items-center gap-3 rounded-xl border border-border/70 bg-card/50 px-4 py-3 text-sm hover:bg-secondary/20'
                      >
                        <ClipboardCheck className='size-4 shrink-0 text-primary' aria-hidden='true' />
                        <span className='flex-1'>{t.title}</span>
                        <ArrowRight className='size-4 text-muted-foreground' aria-hidden='true' />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section aria-labelledby='projects-heading' className='flex flex-col gap-3'>
              <h2 id='projects-heading' className='text-xl font-semibold'>
                Projects
              </h2>
              {data.projects.length === 0 ? (
                <p className='text-sm text-muted-foreground'>You are not on any project yet.</p>
              ) : (
                <ul className='grid gap-3 md:grid-cols-2'>
                  {data.projects.map((p) => {
                    const mine = data.milestones.filter((m) => m.project_id === p.id);
                    const next = mine.find((m) => !['released', 'cancelled'].includes(m.status));
                    return (
                      <li key={p.id} className='flex flex-col gap-2 rounded-2xl border border-border/70 bg-card/50 p-5'>
                        <div className='flex items-start justify-between gap-2'>
                          <div>
                            <h3 className='font-semibold'>{p.title}</h3>
                            <p className='text-xs text-muted-foreground'>
                              {p.property_name} · {ROLE_LABEL[p.role]}
                            </p>
                          </div>
                          <StatusBadge status={p.status} />
                        </div>
                        <p className='text-sm text-muted-foreground'>
                          {mine.filter((m) => m.status === 'released').length} of {mine.length} milestones paid
                          {next ? ` · next: ${next.title} (${money(next.amount_cents)})` : ''}
                        </p>
                        <Link href={`/contractor/projects/${p.id}`} className={buttonVariants({ variant: 'outline', size: 'sm', className: 'self-start' })}>
                          Open<span className='sr-only'> {p.title}</span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <section aria-labelledby='payouts-heading' className='flex flex-col gap-3'>
              <h2 id='payouts-heading' className='text-xl font-semibold'>
                Payouts
              </h2>
              <TableShell label='Payouts'>
                <thead>
                  <tr>
                    <Th>Date</Th>
                    <Th>For</Th>
                    <Th>Type</Th>
                    <Th className='text-right'>Amount</Th>
                  </tr>
                </thead>
                <tbody>
                  {data.payouts.length === 0 && <EmptyRow colSpan={4}>No payouts yet.</EmptyRow>}
                  {data.payouts.map((p) => (
                    <tr key={p.id}>
                      <Td className='whitespace-nowrap text-muted-foreground'>{shortDate(p.created_at)}</Td>
                      <Td>
                        {p.memo}
                        {p.contractor_name && <span className='block text-xs text-muted-foreground'>{p.contractor_name}</span>}
                      </Td>
                      <Td>
                        <StatusBadge status={p.entry_type} />
                      </Td>
                      <Td className='text-right tabular-nums'>{money(p.amount_cents)}</Td>
                    </tr>
                  ))}
                </tbody>
              </TableShell>
            </section>
          </>
        )}
      </QueryState>
      <EscrowDisclosure demo={config?.demo} stripe={config?.stripe} />
    </>
  );
}
