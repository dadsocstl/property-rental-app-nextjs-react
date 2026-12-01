'use client';

import ApplicationWizard from '@/components/apply/ApplicationWizard';
import { QueryState, StatusBadge, money, shortDate } from '@/components/admin/primitives';
import RequireSession from '@/components/RequireSession';
import { useMyApplication } from '@/hooks/use-applications';
import { STATUS_LABELS } from '@/lib/applications';
import Link from 'next/link';

function Submitted({ app }) {
  const d = app.details ?? {};
  return (
    <div className='flex flex-col gap-4'>
      <div className='flex flex-wrap items-center gap-2'>
        <StatusBadge status={app.status} label={STATUS_LABELS[app.status]} />
        <span className='text-sm text-muted-foreground'>Submitted {shortDate(app.submitted_at ?? app.created_at)}</span>
      </div>
      <dl className='grid gap-2 text-sm sm:grid-cols-2'>
        <div><dt className='text-muted-foreground'>Applicant</dt><dd>{app.first_name} {app.last_name}</dd></div>
        <div><dt className='text-muted-foreground'>Stated income</dt><dd>{app.monthly_income_cents ? `${money(app.monthly_income_cents)}/mo` : '—'}</dd></div>
        <div><dt className='text-muted-foreground'>Identity</dt><dd><StatusBadge status={app.idv_status} /></dd></div>
        <div><dt className='text-muted-foreground'>Bank</dt><dd>{app.bank_mask ? `${app.bank_institution ?? 'Bank'} ••${app.bank_mask}` : <StatusBadge status={app.bank_status} />}</dd></div>
        <div><dt className='text-muted-foreground'>Rental history</dt><dd>{d.rentalHistory?.length ?? 0} address(es)</dd></div>
        <div><dt className='text-muted-foreground'>References</dt><dd>{d.references?.length ?? 0}</dd></div>
        <div><dt className='text-muted-foreground'>Signed</dt><dd>{app.esign_name} · {shortDate(app.esign_at)}</dd></div>
        <div><dt className='text-muted-foreground'>Documents</dt><dd>{app.documents.map((x) => x.file_name).join(', ') || '—'}</dd></div>
      </dl>
      {app.decision_note && <p className='rounded-lg bg-muted p-3 text-sm'>Landlord: {app.decision_note}</p>}
      <p className='text-sm text-muted-foreground'>Submitted answers can no longer be edited. To change something, withdraw and apply again.</p>
    </div>
  );
}

export default function ApplicationView({ id }) {
  const { data: app, error, isLoading } = useMyApplication(id);
  return (
    <RequireSession message='Sign in to see your application'>
      <section className='container m-auto flex max-w-3xl flex-col gap-6 px-6 py-10'>
        <header className='flex flex-col gap-1'>
          <Link href='/applications' className='text-sm text-primary hover:underline'>
            ← My applications
          </Link>
          <h1 className='text-balance font-display text-3xl font-bold'>
            {app ? `${app.property_name ?? 'Application'} · ${app.unit_name ?? ''}` : 'Application'}
          </h1>
        </header>
        <QueryState error={error} isLoading={isLoading}>
          {app && (app.status === 'draft' ? <ApplicationWizard key={app.id} app={app} /> : <Submitted app={app} />)}
        </QueryState>
      </section>
    </RequireSession>
  );
}
