'use client';

import { QueryState, StatusBadge, money, shortDate } from '@/components/admin/primitives';
import RenterNav from '@/components/renter/RenterNav';
import RequireSession from '@/components/RequireSession';
import { Button } from '@/components/ui/button';
import { useSession } from '@/context/SessionContext';
import { useMyApplicationsAll } from '@/hooks/use-applications';
import { refreshDb } from '@/hooks/use-data';
import { APPLICATION_STEPS, STATUS_LABELS, discardDraft, setProfileSharing } from '@/lib/applications';
import { withdrawApplication } from '@/lib/apply';
import Link from 'next/link';
import { toast } from 'react-toastify';

const STATUS_COPY = {
  draft: 'Not submitted yet. Pick up where you left off.',
  new: 'Submitted. The landlord has not looked at it yet.',
  screening: 'The landlord is reviewing your application.',
  approved: 'Approved. The landlord will be in touch about the lease.',
  declined: 'Not approved.',
  withdrawn: 'You withdrew this application.',
};

async function act(work) {
  try {
    const result = await work();
    await refreshDb();
    if (result?.message) toast.success(result.message);
  } catch (e) {
    toast.error(e.message);
  }
}

function ApplicationCard({ app }) {
  const open = app.status === 'new' || app.status === 'screening';
  const shared = app.share_profile === true || app.share_profile === 1;
  return (
    <li className='flex min-w-0 max-w-full flex-col gap-3 overflow-hidden rounded-xl border border-border/70 bg-card/40 p-4'>
      <div className='flex flex-wrap items-start justify-between gap-2'>
        <div>
          <p className='font-display text-lg font-bold'>
            {app.property_name ?? 'Unit'} · {app.unit_name ?? '—'}
            {(app.is_sample === true || app.is_sample === 1) && <span className='ml-2 text-xs font-normal text-muted-foreground'>(sample)</span>}
          </p>
          <p className='text-sm text-muted-foreground'>
            {app.market_rent_cents ? `${money(app.market_rent_cents)}/mo · ` : ''}
            {app.status === 'draft' ? `Started ${shortDate(app.created_at)}` : `Submitted ${shortDate(app.submitted_at ?? app.created_at)}`}
          </p>
        </div>
        <StatusBadge status={app.status} label={STATUS_LABELS[app.status]} />
      </div>
      <p className='text-sm'>{STATUS_COPY[app.status]}</p>
      {app.status === 'draft' && (
        <p className='text-xs text-muted-foreground'>
          Next: step {app.current_step} of {APPLICATION_STEPS.length}, {APPLICATION_STEPS[(app.current_step ?? 1) - 1]?.label}
        </p>
      )}
      {app.decision_note && app.status !== 'draft' && <p className='rounded-lg bg-muted p-3 text-sm'>Landlord: {app.decision_note}</p>}
      <div className='flex flex-wrap items-center gap-2'>
        {app.status === 'draft' ? (
          <>
            <Button asChild size='sm'>
              <Link href={`/applications/${app.id}`}>Continue application</Link>
            </Button>
            <Button size='sm' variant='ghost' className='text-destructive' onClick={() => window.confirm('Discard this draft?') && act(() => discardDraft(app.id))}>
              Discard
            </Button>
          </>
        ) : (
          <>
            <Button asChild size='sm' variant='outline'>
              <Link href={`/applications/${app.id}`}>View</Link>
            </Button>
            {app.status !== 'withdrawn' && (
              <label className='flex items-center gap-2 text-sm'>
                <input
                  type='checkbox'
                  className='size-4 accent-primary'
                  checked={shared}
                  onChange={(e) => act(() => setProfileSharing(app.id, e.target.checked))}
                />
                Share my renter profile with this landlord
              </label>
            )}
            {open && (
              <Button size='sm' variant='ghost' className='ml-auto text-destructive' onClick={() => window.confirm('Withdraw this application?') && act(() => withdrawApplication(app.id))}>
                Withdraw
              </Button>
            )}
          </>
        )}
      </div>
    </li>
  );
}

export default function MyApplicationsView() {
  const { userId } = useSession();
  const { data: apps, error, isLoading } = useMyApplicationsAll(userId);
  return (
    <RequireSession message='Sign in to see your applications'>
      <section className='container m-auto flex min-w-0 max-w-4xl flex-col gap-6 px-4 py-8 sm:px-6 sm:py-10'>
        <RenterNav />
        <header className='flex flex-wrap items-end justify-between gap-3'>
          <div>
            <h1 className='text-balance font-display text-3xl font-bold'>My applications</h1>
            <p className='text-muted-foreground'>Drafts, submitted applications and decisions.</p>
          </div>
          <div className='flex flex-wrap gap-2'>
            <Button asChild>
              <Link href='/apply'>Start application</Link>
            </Button>
            <Button asChild variant='outline'>
              <Link href='/renter/profile'>My renter profile</Link>
            </Button>
            <Button asChild variant='secondary'>
              <Link href='/properties'>Find a place</Link>
            </Button>
          </div>
        </header>
        <QueryState error={error} isLoading={isLoading}>
          {apps?.length === 0 ? (
            <p className='rounded-xl border border-dashed border-border p-8 text-center text-muted-foreground'>
              No applications yet. Open a listing and choose Apply to start one.
            </p>
          ) : (
            <ul className='flex flex-col gap-3'>
              {(apps ?? []).map((app) => (
                <ApplicationCard key={app.id} app={app} />
              ))}
            </ul>
          )}
        </QueryState>
      </section>
    </RequireSession>
  );
}
