'use client';

import RequireSession from '@/components/RequireSession';
import { useSession } from '@/context/SessionContext';
import FlatIcon from '@/components/FlatIcon';
import { cn } from '@/lib/utils';
import { ShieldAlert } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

const NAV = [
  { href: '/contractor', label: 'Projects', icon: 'hammer', exact: true },
  { href: '/contractor/documents', label: 'Documents', icon: 'folder' },
];
const isActive = (pathname, { href, exact }) => (exact ? pathname === href || pathname.startsWith('/contractor/projects') : pathname.startsWith(href));

function Gate({ children }) {
  const { session } = useSession();
  const role = session?.user?.role;
  if (!['contractor', 'subcontractor', 'inspector', 'admin', 'landlord'].includes(role)) {
    return (
      <section className='flex flex-col items-center gap-4 px-4 py-32 text-center'>
        <ShieldAlert className='size-10 text-primary' aria-hidden='true' />
        <h1 className='text-balance font-display text-3xl font-bold'>Contractors only</h1>
        <p className='max-w-md text-pretty leading-relaxed text-muted-foreground'>
          This area is for contractors, subcontractors and inspectors working on a project. If you were invited, ask the property
          manager to grant you access.
        </p>
      </section>
    );
  }
  return children;
}

export default function ContractorShell({ children }) {
  const pathname = usePathname();
  return (
    <RequireSession message='Sign in to see your projects'>
      <Gate>
        <div className='container flex flex-col gap-6 py-8 lg:grid lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-10 lg:py-12'>
          <nav aria-label='Contractor' className='lg:sticky lg:top-28 lg:self-start'>
            <p className='mb-3 hidden px-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground lg:block'>
              Projects
            </p>
            <ul className='-mx-4 flex gap-1 overflow-x-auto px-4 pb-2 lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0 lg:pb-0'>
              {NAV.map((item) => {
                const { href, label, icon } = item;
                const active = isActive(pathname, item);
                return (
                <li key={href} className='shrink-0'>
                  <Link
                    href={href}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-secondary/50 hover:text-foreground',
                      active && 'bg-secondary text-foreground'
                    )}
                  >
                    <FlatIcon name={icon} />
                    {label}
                  </Link>
                </li>
                );
              })}
            </ul>
          </nav>
          <div className='flex min-w-0 flex-col gap-8'>{children}</div>
        </div>
      </Gate>
    </RequireSession>
  );
}
