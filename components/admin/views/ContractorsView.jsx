'use client';

import FormDialog from '@/components/admin/FormDialog';
import { EmptyRow, Field, PageHeader, QueryState, Select, StatusBadge, TableShell, Td, Th, humanize, money, shortDate } from '@/components/admin/primitives';
import EscrowDisclosure from '@/components/escrow/EscrowDisclosure';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAdminAction } from '@/hooks/use-admin';
import { useContractors, useEscrowConfig } from '@/hooks/use-escrow';
import * as escrow from '@/lib/escrow';
import { todayIso } from '@/lib/admin';
import { ArrowLeft, Plus } from 'lucide-react';
import Link from 'next/link';

function ContractorFields({ gcs, sub = false }) {
  return (
    <>
      <Field label='Company name' htmlFor='c-company' className='sm:col-span-2'>
        <Input id='c-company' name='companyName' required />
      </Field>
      <Field label='Contact name' htmlFor='c-contact'>
        <Input id='c-contact' name='contactName' />
      </Field>
      <Field label='Email' htmlFor='c-email' hint='They get portal access when they sign in with this email.'>
        <Input id='c-email' name='email' type='email' />
      </Field>
      <Field label='Phone' htmlFor='c-phone'>
        <Input id='c-phone' name='phone' type='tel' />
      </Field>
      <Field label='Trade' htmlFor='c-trade'>
        <Select id='c-trade' name='trade' defaultValue={sub ? 'electrical' : 'general'}>
          {escrow.CONTRACTOR_TRADES.map((t) => (
            <option key={t} value={t}>
              {humanize(t)}
            </option>
          ))}
        </Select>
      </Field>
      {sub && (
        <Field label='Works for (GC)' htmlFor='c-parent'>
          <Select id='c-parent' name='parentId' required defaultValue=''>
            <option value='' disabled>
              Choose…
            </option>
            {gcs.map((g) => (
              <option key={g.id} value={g.id}>
                {g.company_name}
              </option>
            ))}
          </Select>
        </Field>
      )}
      <Field label='License number' htmlFor='c-license'>
        <Input id='c-license' name='licenseNumber' />
      </Field>
      <Field label='License state' htmlFor='c-state'>
        <Input id='c-state' name='licenseState' maxLength={2} placeholder='MO' />
      </Field>
      <Field label='Insurance (COI) expires' htmlFor='c-coi'>
        <Input id='c-coi' name='coiExpiresOn' type='date' />
      </Field>
      <Field label='W-9' htmlFor='c-w9'>
        <Select id='c-w9' name='w9Status' defaultValue='missing'>
          {escrow.W9_STATUSES.map((s) => (
            <option key={s} value={s}>
              {humanize(s)}
            </option>
          ))}
        </Select>
      </Field>
    </>
  );
}

function ComplianceDialog({ contractor }) {
  return (
    <FormDialog
      title={`Compliance: ${contractor.company_name}`}
      description='Verify documents before you approve releases. Contractors cannot change these themselves.'
      submitLabel='Save'
      action={(values) => escrow.updateContractorCompliance(contractor.id, values)}
      trigger={
        <Button size='sm' variant='outline'>
          Compliance<span className='sr-only'> for {contractor.company_name}</span>
        </Button>
      }
    >
      <Field label='Insurance (COI) expires' htmlFor={`coi-${contractor.id}`}>
        <Input id={`coi-${contractor.id}`} name='coiExpiresOn' type='date' defaultValue={contractor.coi_expires_on ?? ''} />
      </Field>
      <Field label='W-9' htmlFor={`w9-${contractor.id}`}>
        <Select id={`w9-${contractor.id}`} name='w9Status' defaultValue={contractor.w9_status}>
          {escrow.W9_STATUSES.map((s) => (
            <option key={s} value={s}>
              {humanize(s)}
            </option>
          ))}
        </Select>
      </Field>
      <Field label='License number' htmlFor={`lic-${contractor.id}`}>
        <Input id={`lic-${contractor.id}`} name='licenseNumber' defaultValue={contractor.license_number ?? ''} />
      </Field>
      <Field label='License state' htmlFor={`ls-${contractor.id}`}>
        <Input id={`ls-${contractor.id}`} name='licenseState' maxLength={2} defaultValue={contractor.license_state ?? ''} />
      </Field>
      <Field label='Status' htmlFor={`st-${contractor.id}`}>
        <Select id={`st-${contractor.id}`} name='status' defaultValue={contractor.status}>
          {['invited', 'active', 'inactive'].map((s) => (
            <option key={s} value={s}>
              {humanize(s)}
            </option>
          ))}
        </Select>
      </Field>
    </FormDialog>
  );
}

function PayoutButton({ contractor, enabled }) {
  const { run, pending } = useAdminAction();
  if (contractor.payouts_enabled) return <StatusBadge status='active' className='normal-case' />;
  if (!enabled) return <span className='text-xs text-muted-foreground'>Manual</span>;
  return (
    <Button
      size='sm'
      variant='ghost'
      disabled={pending}
      onClick={() =>
        run(async () => {
          const result = await escrow.payoutOnboarding(contractor.id);
          if (result?.url) window.location.assign(result.url);
          return result;
        })
      }
    >
      Payout setup
    </Button>
  );
}

export default function ContractorsView() {
  const { data, error, isLoading } = useContractors();
  const { data: config } = useEscrowConfig();
  const today = todayIso();
  const gcs = (data ?? []).filter((c) => c.kind === 'general' && c.trade !== 'inspection');
  return (
    <>
      <PageHeader title='Contractors' description='General contractors, their subcontractors, and inspectors you work with.'>
        <Link href='/admin/escrow' className={buttonVariants({ variant: 'ghost' })}>
          <ArrowLeft /> Escrow
        </Link>
        <FormDialog
          title='Add a subcontractor'
          description='Subs are paid through their GC, or directly through a pass-through split you set on a milestone.'
          submitLabel='Add subcontractor'
          action={escrow.inviteContractor}
          trigger={<Button variant='outline'>Add sub</Button>}
        >
          <ContractorFields gcs={gcs} sub />
        </FormDialog>
        <FormDialog
          title='Invite a contractor'
          description='General contractors and inspectors. Ask for their certificate of insurance and W-9 before the first release.'
          submitLabel='Invite'
          action={escrow.inviteContractor}
          trigger={
            <Button>
              <Plus /> Invite contractor
            </Button>
          }
        >
          <ContractorFields gcs={gcs} />
        </FormDialog>
      </PageHeader>

      <QueryState error={error} isLoading={isLoading}>
        <TableShell label='Contractor directory'>
          <thead>
            <tr>
              <Th>Company</Th>
              <Th>Trade</Th>
              <Th>License</Th>
              <Th>Insurance</Th>
              <Th>W-9</Th>
              <Th>Payouts</Th>
              <Th className='text-right'>Paid</Th>
              <Th>
                <span className='sr-only'>Manage</span>
              </Th>
            </tr>
          </thead>
          <tbody>
            {(data ?? []).length === 0 && <EmptyRow colSpan={8}>No contractors yet. Invite your first general contractor.</EmptyRow>}
            {(data ?? []).map((c) => {
              const expired = c.coi_expires_on && c.coi_expires_on < today;
              return (
                <tr key={c.id} className='hover:bg-secondary/20'>
                  <Td className='font-medium'>
                    {c.kind === 'sub' && <span className='mr-1 text-muted-foreground' aria-hidden='true'>↳</span>}
                    {c.company_name}
                    <span className='block text-xs font-normal text-muted-foreground'>
                      {c.kind === 'sub' ? `Sub of ${c.parent_name ?? 'GC'}` : c.trade === 'inspection' ? 'Inspector' : 'General contractor'}
                      {c.contact_name ? ` · ${c.contact_name}` : ''} · <StatusBadge status={c.status} className='ml-1 px-1.5 py-0' />
                    </span>
                  </Td>
                  <Td className='capitalize text-muted-foreground'>{humanize(c.trade)}</Td>
                  <Td className='text-muted-foreground'>{c.license_number ? `${c.license_number}${c.license_state ? ` (${c.license_state})` : ''}` : '—'}</Td>
                  <Td className={expired ? 'font-semibold text-destructive' : 'text-muted-foreground'}>
                    {c.coi_expires_on ? `${expired ? 'Expired ' : ''}${shortDate(c.coi_expires_on)}` : 'Missing'}
                  </Td>
                  <Td>
                    <StatusBadge status={c.w9_status} />
                  </Td>
                  <Td>
                    <PayoutButton contractor={c} enabled={config?.stripe} />
                  </Td>
                  <Td className='text-right tabular-nums'>{money(c.paid_cents)}</Td>
                  <Td className='text-right'>
                    <ComplianceDialog contractor={c} />
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </TableShell>
      </QueryState>
      <EscrowDisclosure demo={config?.demo} stripe={config?.stripe} />
    </>
  );
}
