'use client';

import { cn } from '@/lib/utils';
import { CalendarCheck, ClipboardList, FilePlus2, FileSearch, IdCard, Wallet } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

const RENTER_LINKS = [
  { href: '/renter', label: 'My Rent', icon: Wallet, match: (p) => p === '/renter' },
  {
    href: '/applications',
    label: 'My Applications',
    icon: ClipboardList,
    match: (p) => p === '/applications' || p.startsWith('/applications/') || p === '/renter/applications',
  },
  { href: '/apply', label: 'Apply to Rent', icon: FilePlus2, match: (p) => p === '/apply' },
  { href: '/prescreen', label: 'Prescreen & Tours', icon: CalendarCheck, match: (p) => p === '/prescreen' },
  { href: '/renter/profile', label: 'Renter Profile', icon: IdCard, match: (p) => p === '/renter/profile' },
  { href: '/lease-scan', label: 'Lease Scan', icon: FileSearch, match: (p) => p === '/lease-scan' },
];

export default function RenterNav() {
  const pathname = usePathname() || '';
  return (
    <nav
      aria-label='Renter portal'
      className='flex min-w-0 max-w-full flex-wrap items-center gap-1.5 rounded-2xl border border-border/70 bg-card/50 p-1.5'
    >
      {RENTER_LINKS.map(({ href, label, icon: Icon, match }) => {
        const active = match(pathname);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'inline-flex min-w-0 items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold transition-colors sm:text-sm',
              active
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'text-muted-foreground hover:bg-secondary/60 hover:text-foreground'
            )}
          >
            <Icon className='size-4 shrink-0' aria-hidden='true' />
            <span className='truncate'>{label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
