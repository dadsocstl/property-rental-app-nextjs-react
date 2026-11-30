'use client';

import FormDialog from '@/components/admin/FormDialog';
import {
  EmptyRow,
  Field,
  PageHeader,
  QueryState,
  Select,
  StatusBadge,
  TableShell,
  Td,
  Th,
  humanize,
  money,
  shortDate,
} from '@/components/admin/primitives';
import EscrowDisclosure from '@/components/escrow/EscrowDisclosure';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { usePortfolio, useUnits } from '@/hooks/use-admin';
import { useContractors, useEscrowConfig, useEscrowOverview } from '@/hooks/use-escrow';
import * as escrow from '@/lib/escrow';
import { ArrowRight, Plus, ShieldAlert } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

export function EscrowKpis({ totals, extra }) {
  const items = [
    ['Funded', totals.funded_cents, 'Deposited by the owner, net of refunds'],
    ['Held', totals.held_cents + (totals.pending_cents ?? 0), totals.pending_cents ? `${money(totals.pending_cents)} still settling` : 'Available for approved milestones'],
    ['Released', totals.released_cents, 'Paid to contractors'],
    ['Retainage', totals.retained_cents, 'Held until final completion'],
  ];
  return (
    <dl className='grid grid-cols-2 gap-3 xl:grid-cols-4'>
      {items.map(([label, value, hint]) => (
        <div key={label} className='flex flex-col gap-1 rounded-xl border border-border/70 bg-card/50 p-4'>
          <dt className='text-xs font-semibold uppercase tracking-wider text-muted-foreground'>{label}</dt>
          <dd className='font-display text-2xl font-bold tabular-nums'>{money(value)}</dd>
          <dd className='text-xs text-muted-foreground'>{hint}</dd>
        </div>
      ))}
      {extra}
    </dl>
  );
}

function NewProjectDialog() {
  const router = useRouter();
  const { data: properties } = usePortfolio();
  const { data: units } = useUnits();
  const { data: contractors } = useContractors();
  const gcs = (contractors ?? []).filter((c) => c.kind === 'general' && c.status !== 'inactive' && c.trade !== 'inspection');
  return (
    <FormDialog
      title='New milestone project'
      description='Funds are held per project and released milestone by milestone after you approve the work.'
      submitLabel='Create project'
      action={async (values) => {
        const result = await escrow.createEscrowProject(values);
        if (result?.id) router.push(`/admin/escrow/${result.id}`);
        return result;
      }}
      trigger={
        <Button>
          <Plus /> New project
        </Button>
      }
    >
      <Field label='Project title' htmlFor='ep-title' className='sm:col-span-2'>
        <Input id='ep-title' name='title' required placeholder='Unit 2B kitchen renovation' />
      </Field>
      <Field label='Property' htmlFor='ep-property'>
        <Select id='ep-property' name='propertyId' required defaultValue=''>
          <option value='' disabled>
            Choose…
          </option>
          {(properties ?? []).map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label='Unit (optional)' htmlFor='ep-unit'>
        <Select id='ep-unit' name='unitId' defaultValue=''>
          <option value=''>Whole property</option>
          {(units ?? []).map((u) => (
            <option key={u.id} value={u.id}>
              {u.property_name} · {u.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label='Type' htmlFor='ep-kind'>
        <Select id='ep-kind' name='kind' defaultValue='renovation'>
          {escrow.PROJECT_KINDS.map((k) => (
            <option key={k} value={k}>
              {humanize(k)}
            </option>
          ))}
        </Select>
      </Field>
      <Field label='General contractor' htmlFor='ep-gc' hint={gcs.length ? undefined : 'Invite one from the contractor directory first.'}>
        <Select id='ep-gc' name='gcContractorId' defaultValue=''>
          <option value=''>Choose later</option>
          {gcs.map((c) => (
            <option key={c.id} value={c.id}>
              {c.company_name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label='Contract amount ($)' htmlFor='ep-contract'>
        <Input id='ep-contract' name='contract' inputMode='decimal' required placeholder='48,500' />
      </Field>
      <Field label='Retainage (%)' htmlFor='ep-retainage' hint='Held from each release until final completion (5–10% is typical).'>
        <Input id='ep-retainage' name='retainagePct' inputMode='decimal' defaultValue='10' />
      </Field>
      <Field label='Funding' htmlFor='ep-funding'>
        <Select id='ep-funding' name='fundingMode' defaultValue='per_milestone'>
          <option value='per_milestone'>Fund each milestone as it comes up</option>
          <option value='full'>Fund the whole contract up front</option>
        </Select>
      </Field>
      <Field label='Start' htmlFor='ep-start'>
        <Input id='ep-start' name='startsOn' type='date' />
      </Field>
      <Field label='Target completion' htmlFor='ep-target'>
        <Input id='ep-target' name='targetCompletionOn' type='date' />
      </Field>
      <Field label='Scope of work' htmlFor='ep-scope' className='sm:col-span-2'>
        <Textarea id='ep-scope' name='scope' rows={3} placeholder='What is included, materials, exclusions…' />
      </Field>
      <label className='flex items-start gap-2 text-sm sm:col-span-2'>
        <input type='checkbox' name='standardSchedule' defaultChecked className='mt-1' />
        <span>
          Use the standard schedule: mobilization 10%, rough-in 30%, inspection passed 20%, substantial completion 30%,
          punch list / final 10%.
        </span>
      </label>
    </FormDialog>
  );
}

export default function EscrowOverviewView() {
  const { data, error, isLoading } = useEscrowOverview();
  const { data: config } = useEscrowConfig();
  return (
    <>
      <PageHeader
        title='Escrow*'
        description='Milestone payments for renovations, turnovers, repairs and capital projects: fund, approve, release.'
      >
        <Link href='/admin/escrow/contractors' className={buttonVariants({ variant: 'outline' })}>
          Contractors
        </Link>
        <NewProjectDialog />
      </PageHeader>

      <QueryState error={error} isLoading={isLoading}>
        {data && (
          <>
            <EscrowKpis totals={data.totals} />

            {(data.awaitingReview > 0 || data.openDisputes > 0) && (
              <p role='status' className='rounded-xl border border-primary/40 bg-primary/10 px-4 py-3 text-sm'>
                {data.awaitingReview > 0 && `${data.awaitingReview} milestone${data.awaitingReview === 1 ? '' : 's'} waiting for your review. `}
                {data.openDisputes > 0 && `${data.openDisputes} in dispute (releases paused).`}
              </p>
            )}

            <div className='grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]'>
              <section aria-labelledby='projects-heading' className='flex flex-col gap-3'>
                <h2 id='projects-heading' className='text-xl font-semibold'>
                  Projects
                </h2>
                <TableShell label='Escrow projects'>
                  <thead>
                    <tr>
                      <Th>Project</Th>
                      <Th>Contractor</Th>
                      <Th>Status</Th>
                      <Th className='text-right'>Contract</Th>
                      <Th className='text-right'>Held</Th>
                      <Th className='text-right'>Released</Th>
                      <Th>
                        <span className='sr-only'>Open</span>
                      </Th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.projects.length === 0 && (
                      <EmptyRow colSpan={7}>No projects yet. Create one to start holding funds against milestones.</EmptyRow>
                    )}
                    {data.projects.map((p) => (
                      <tr key={p.id} className='hover:bg-secondary/20'>
                        <Td className='font-medium'>
                          <Link href={`/admin/escrow/${p.id}`} className='underline-offset-4 hover:underline'>
                            {p.title}
                          </Link>
                          <span className='block text-xs font-normal text-muted-foreground'>
                            {p.property_name}
                            {p.unit_name ? ` · ${p.unit_name}` : ''} · {humanize(p.kind)} · {p.milestones_released}/{p.milestone_count} milestones
                          </span>
                        </Td>
                        <Td className='text-muted-foreground'>{p.gc_name ?? '—'}</Td>
                        <Td>
                          <StatusBadge status={p.status} />
                        </Td>
                        <Td className='text-right tabular-nums'>{money(p.contract_cents)}</Td>
                        <Td className='text-right tabular-nums'>{money(p.held_cents + p.pending_cents)}</Td>
                        <Td className='text-right tabular-nums'>{money(p.released_cents)}</Td>
                        <Td className='text-right'>
                          <Link href={`/admin/escrow/${p.id}`} className={buttonVariants({ variant: 'outline', size: 'sm' })}>
                            Open<span className='sr-only'> {p.title}</span>
                          </Link>
                        </Td>
                      </tr>
                    ))}
                  </tbody>
                </TableShell>
              </section>

              <div className='flex flex-col gap-6'>
                <section aria-labelledby='upcoming-heading' className='flex flex-col gap-3 rounded-2xl border border-border/70 bg-card/50 p-5'>
                  <h2 id='upcoming-heading' className='text-lg font-semibold'>
                    Upcoming milestones
                  </h2>
                  {data.upcoming.length === 0 ? (
                    <p className='py-4 text-center text-sm text-muted-foreground'>Nothing scheduled.</p>
                  ) : (
                    <ul className='flex flex-col divide-y divide-border/50'>
                      {data.upcoming.map((m) => (
                        <li key={m.id} className='flex items-center justify-between gap-3 py-2.5'>
                          <Link href={`/admin/escrow/${m.project_id}`} className='min-w-0 text-sm hover:underline'>
                            <span className='block truncate font-medium'>{m.title}</span>
                            <span className='block truncate text-xs text-muted-foreground'>
                              {m.project_title} · due {shortDate(m.due_on)}
                            </span>
                          </Link>
                          <span className='flex shrink-0 flex-col items-end gap-1'>
                            <span className='text-sm font-semibold tabular-nums'>{money(m.amount_cents)}</span>
                            <StatusBadge status={m.status} />
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
                <section aria-labelledby='compliance-heading' className='flex flex-col gap-3 rounded-2xl border border-border/70 bg-card/50 p-5'>
                  <div className='flex items-center justify-between gap-2'>
                    <h2 id='compliance-heading' className='text-lg font-semibold'>
                      Contractor compliance
                    </h2>
                    <Link href='/admin/escrow/contractors' className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
                      Directory <ArrowRight />
                    </Link>
                  </div>
                  {data.complianceAlerts.length === 0 ? (
                    <p className='py-4 text-center text-sm text-muted-foreground'>Insurance and W-9s are all current.</p>
                  ) : (
                    <ul className='flex flex-col gap-2 text-sm'>
                      {data.complianceAlerts.slice(0, 6).map((a) => (
                        <li key={`${a.id}-${a.issue}`} className='flex items-start gap-2'>
                          <ShieldAlert className='mt-0.5 size-4 shrink-0 text-primary' aria-hidden='true' />
                          <span>
                            <span className='font-medium'>{a.name}</span>: {a.issue}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>
            </div>
          </>
        )}
      </QueryState>
      <EscrowDisclosure demo={config?.demo} stripe={config?.stripe} />
    </>
  );
}
