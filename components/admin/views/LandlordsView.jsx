'use client';

import { EmptyRow, PageHeader, QueryState, TableShell, Td, Th, money } from '@/components/admin/primitives';
import { Button } from '@/components/ui/button';
import { useSession } from '@/context/SessionContext';
import { useAdminAction, useLandlords, useUsers } from '@/hooks/use-admin';
import * as admin from '@/lib/admin';

function TeamAccess() {
  const { userId } = useSession();
  const { data: users, error, isLoading, mutate } = useUsers();
  const { run, pending } = useAdminAction();
  return (
    <section aria-labelledby='team-access-heading' className='flex flex-col gap-4'>
      <div className='flex flex-col gap-1'>
        <h2 id='team-access-heading' className='text-xl font-semibold'>
          Team access
        </h2>
        <p className='text-sm text-muted-foreground'>
          Administrators can open this management console. Accounts appear here after they sign in at least once.
        </p>
      </div>
      <QueryState error={error} isLoading={isLoading} onRetry={() => mutate()}>
        <TableShell label='Accounts and roles'>
          <thead>
            <tr>
              <Th>Account</Th>
              <Th className='text-right'>Listings</Th>
              <Th>Joined</Th>
              <Th>Role</Th>
              <Th className='text-right'>
                <span className='sr-only'>Actions</span>
              </Th>
            </tr>
          </thead>
          <tbody>
            {users?.length === 0 && <EmptyRow colSpan={5}>No accounts yet.</EmptyRow>}
            {(users ?? []).map((u) => {
              const isAdmin = u.role === 'admin';
              const isSelf = u.id === userId;
              return (
                <tr key={u.id} className='hover:bg-secondary/20'>
                  <Td className='font-medium'>
                    {u.username}
                    {isSelf && <span className='ml-2 text-xs font-normal text-muted-foreground'>(you)</span>}
                    <span className='block text-xs font-normal text-muted-foreground'>{u.email}</span>
                  </Td>
                  <Td className='text-right tabular-nums'>{u.listing_count}</Td>
                  <Td className='text-muted-foreground'>
                    {u.created_at
                      ? new Date(u.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
                      : '—'}
                  </Td>
                  <Td className='capitalize'>{isAdmin ? 'Administrator' : 'Member'}</Td>
                  <Td className='text-right'>
                    <Button
                      variant='outline'
                      size='sm'
                      disabled={pending || (isAdmin && isSelf)}
                      title={isAdmin && isSelf ? 'You cannot remove your own admin access' : undefined}
                      onClick={() => run(() => admin.setUserRole(u.id, isAdmin ? 'user' : 'admin'))}
                    >
                      {isAdmin ? 'Remove admin' : 'Make admin'}
                    </Button>
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </TableShell>
      </QueryState>
    </section>
  );
}

export default function LandlordsView() {
  const { data: landlords, error, isLoading, mutate } = useLandlords();
  return (
    <>
      <PageHeader
        title='Landlords'
        description='Each owner’s portfolio: listings, units, occupancy, monthly rent roll, arrears, and open repairs. Manage who can administer the console below.'
      />
      <QueryState error={error} isLoading={isLoading} onRetry={() => mutate()}>
        <TableShell label='Landlord portfolios'>
          <thead>
            <tr>
              <Th>Landlord</Th>
              <Th className='text-right'>Listings</Th>
              <Th className='text-right'>Units</Th>
              <Th>Occupancy</Th>
              <Th className='text-right'>Rent roll</Th>
              <Th className='text-right'>Arrears</Th>
              <Th className='text-right'>Open repairs</Th>
            </tr>
          </thead>
          <tbody>
            {landlords?.length === 0 && <EmptyRow colSpan={7}>No landlords own listings yet.</EmptyRow>}
            {(landlords ?? []).map((l) => {
              const pct = l.unit_count ? Math.round((l.occupied_count / l.unit_count) * 100) : 0;
              return (
                <tr key={l.id} className='hover:bg-secondary/20'>
                  <Td className='font-medium'>
                    {l.username}
                    {l.role === 'admin' && <span className='ml-2 text-xs font-semibold text-primary'>admin</span>}
                    <span className='block text-xs font-normal text-muted-foreground'>{l.email}</span>
                  </Td>
                  <Td className='text-right tabular-nums'>{l.listing_count}</Td>
                  <Td className='text-right tabular-nums'>{l.unit_count}</Td>
                  <Td>
                    <div className='flex items-center gap-3'>
                      <div
                        className='h-2 w-24 overflow-hidden rounded-full bg-muted'
                        role='img'
                        aria-label={`${l.occupied_count} of ${l.unit_count} units occupied`}
                      >
                        <div className='h-full bg-primary' style={{ width: `${pct}%` }} />
                      </div>
                      <span className='text-sm tabular-nums text-muted-foreground'>
                        {l.occupied_count}/{l.unit_count}
                      </span>
                    </div>
                  </Td>
                  <Td className='text-right font-semibold tabular-nums'>{money(l.rent_roll_cents)}</Td>
                  <Td className={`text-right tabular-nums ${l.arrears_cents ? 'font-semibold text-destructive' : 'text-muted-foreground'}`}>
                    {money(l.arrears_cents)}
                  </Td>
                  <Td className='text-right tabular-nums'>{l.open_work_orders}</Td>
                </tr>
              );
            })}
          </tbody>
        </TableShell>
      </QueryState>
      <TeamAccess />
    </>
  );
}
