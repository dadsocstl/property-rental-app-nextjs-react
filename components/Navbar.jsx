'use client';

import { BrandLockup } from '@/components/BrandLogo';
import { openCommandPalette } from '@/components/CommandPalette';
import profileDefault from '@/assets/images/profile.png';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useSession } from '@/context/SessionContext';
import { cn } from '@/lib/utils';
import { Bell, Bookmark, Search, Building2, ClipboardList, FileSearch, Folder, HardHat, IdCard, LogOut, Menu, Plus, User, UserRoundCog, Wallet, X } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import UnreadMessageCount from './UnreadMessageCount';

const NAV_LINKS = [
  { href: '/', label: 'Home' },
  { href: '/properties', label: 'Properties' },
  { href: '/off-market', label: 'Off-market' },
  { href: '/escrow', label: 'Escrow' },
  { href: '/sell', label: 'Net sheet' },
  { href: '/properties/add', label: 'Add Property', auth: true },
  { href: '/renter', label: 'My Rent', auth: true },
  { href: '/applications', label: 'Applications', auth: true },
  { href: '/scorecards', label: 'Scorecards' },
  { href: '/lease-scan', label: 'Lease scan', auth: true },
];

const Navbar = () => {
  const { session, status, openSignIn, signOut, isDevBypass } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => setIsMobileMenuOpen(false), [pathname]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (!isMobileMenuOpen) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setIsMobileMenuOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isMobileMenuOpen]);

  const links = NAV_LINKS.filter((link) => !link.auth || session);

  return (
    <header className={cn(
        'sticky top-0 z-40 border-b transition-all duration-300',
        scrolled
          ? 'border-border/80 bg-background/95 shadow-lg shadow-black/25 backdrop-blur-xl'
          : 'border-border/40 bg-background/75 backdrop-blur-md'
      )}>
      <nav className='container flex h-20 min-w-0 items-center justify-between gap-2 sm:gap-4' aria-label='Main'>
        <div className='flex min-w-0 items-center gap-6 lg:gap-8'>
          <Link href='/' className='flex shrink-0 items-center rounded-lg'>
            <BrandLockup priority />
          </Link>
          <ul className='hidden min-w-0 items-center gap-0.5 lg:flex'>
            {links.map((link) => (
              <li key={link.href}>
                <Link
                  href={link.href}
                  aria-current={
                    pathname === link.href || (link.href === '/applications' && (pathname?.startsWith('/applications/') || pathname === '/renter/applications'))
                      ? 'page'
                      : undefined
                  }
                  className={cn(
                    'whitespace-nowrap rounded-full px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground',
                    (pathname === link.href || (link.href === '/applications' && (pathname?.startsWith('/applications/') || pathname === '/renter/applications'))) &&
                      'bg-secondary text-foreground'
                  )}
                >
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>

        <div className='flex shrink-0 items-center gap-2'>
          <button
            type='button'
            onClick={openCommandPalette}
            aria-label='Quick search (Command K)'
            className='inline-flex items-center gap-2 rounded-full border border-border/70 bg-background/60 px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:border-primary/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
          >
            <Search className='size-3.5 text-primary' aria-hidden='true' />
            <span className='hidden sm:inline'>Search</span>
            <kbd className='hidden rounded border border-border/70 bg-muted/60 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground md:inline'>⌘K</kbd>
          </button>
          {isDevBypass && (
            <span className='hidden rounded-full border border-dashed border-primary/70 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-primary lg:inline'>
              Dev mode
            </span>
          )}

          {status === 'unauthenticated' && (
            <Button onClick={openSignIn} className='hidden lg:inline-flex'>
              <User />
              Login or Register
            </Button>
          )}

          {session && (
            <>
              <Link
                href='/messages'
                className='relative flex size-10 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground'
              >
                <Bell className='size-5' />
                <span className='sr-only'>Messages</span>
                <UnreadMessageCount />
              </Link>

              <DropdownMenu>
                <DropdownMenuTrigger className='rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'>
                  <Image
                    className='size-9 rounded-full border-2 border-primary object-cover'
                    src={session.user.image || profileDefault}
                    alt=''
                    width={36}
                    height={36}
                  />
                  <span className='sr-only'>Open user menu</span>
                </DropdownMenuTrigger>
                <DropdownMenuContent align='end'>
                  <DropdownMenuLabel className='normal-case tracking-normal'>
                    <span className='block text-sm text-foreground'>{session.user.username}</span>
                    <span className='block text-xs font-normal text-muted-foreground'>{session.user.email}</span>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  {(session.user.role === 'admin' || session.user.role === 'landlord') && (
                    <DropdownMenuItem asChild>
                      <Link href='/admin'>
                        <Building2 /> Management
                      </Link>
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem asChild>
                    <Link href='/renter'>
                      <Wallet /> My Rent
                    </Link>
                  </DropdownMenuItem>
                  {['contractor', 'subcontractor', 'inspector'].includes(session.user.role) && (
                    <DropdownMenuItem asChild>
                      <Link href='/contractor'>
                        <HardHat /> Contractor portal
                      </Link>
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem asChild>
                    <Link
                      href={
                        ['contractor', 'subcontractor', 'inspector'].includes(session.user.role)
                          ? '/contractor/documents'
                          : session.user.role === 'admin' || session.user.role === 'landlord'
                            ? '/admin/documents'
                            : '/renter#documents'
                      }
                    >
                      <Folder /> Documents
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link href='/applications'>
                      <ClipboardList /> My Applications
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link href='/renter/profile'>
                      <IdCard /> Renter Profile & Reviews
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link href='/profile'>
                      <User /> Your Profile
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link href='/lease-scan'>
                      <FileSearch /> Lease scan
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link href='/properties/saved'>
                      <Bookmark /> Saved Properties
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link href='/off-market'>
                      Off-market & FSBO
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link href='/sell'>
                      Seller net sheet
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link href='/properties/add'>
                      <Plus /> Add Property
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  {isDevBypass && (
                    <DropdownMenuItem onSelect={openSignIn}>
                      <UserRoundCog /> Switch dev account
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem onSelect={() => signOut().then(() => router.push('/'))}>
                    <LogOut /> Sign Out
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          )}

          <Button
            variant='ghost'
            size='icon'
            className='lg:hidden'
            aria-controls='mobile-menu'
            aria-expanded={isMobileMenuOpen}
            onClick={() => setIsMobileMenuOpen((open) => !open)}
          >
            {isMobileMenuOpen ? <X /> : <Menu />}
            <span className='sr-only'>Toggle main menu</span>
          </Button>
        </div>
      </nav>

      {isMobileMenuOpen && (
        <div id='mobile-menu' className='fixed inset-x-0 bottom-0 top-20 z-40 overflow-y-auto border-t border-border/60 bg-background/95 backdrop-blur-xl lg:hidden'>
          <ul className='container flex flex-col gap-1 py-4'>
            {links.map((link) => (
              <li key={link.href}>
                <Link
                  href={link.href}
                  className={cn(
                    'block rounded-lg px-4 py-3 font-medium text-muted-foreground',
                    pathname === link.href && 'bg-secondary text-foreground'
                  )}
                >
                  {link.label}
                </Link>
              </li>
            ))}
            {session && (
              <>
                <li className='mt-3 border-t border-border/60 pt-3 px-4 text-xs font-semibold uppercase tracking-wider text-muted-foreground'>
                  Account & Portals
                </li>
                {(session.user.role === 'admin' || session.user.role === 'landlord') && (
                  <li>
                    <Link href='/admin' className={cn('block rounded-lg px-4 py-2.5 text-sm font-medium text-muted-foreground', pathname?.startsWith('/admin') && 'bg-secondary text-foreground')}>
                      Management Dashboard
                    </Link>
                  </li>
                )}
                {['contractor', 'subcontractor', 'inspector'].includes(session.user.role) && (
                  <li>
                    <Link href='/contractor' className={cn('block rounded-lg px-4 py-2.5 text-sm font-medium text-muted-foreground', pathname?.startsWith('/contractor') && 'bg-secondary text-foreground')}>
                      Contractor Portal
                    </Link>
                  </li>
                )}
                <li>
                  <Link href='/apply' className={cn('block rounded-lg px-4 py-2.5 text-sm font-medium text-muted-foreground', pathname === '/apply' && 'bg-secondary text-foreground')}>
                    Apply to Rent
                  </Link>
                </li>
                <li>
                  <Link href='/renter/profile' className={cn('block rounded-lg px-4 py-2.5 text-sm font-medium text-muted-foreground', pathname === '/renter/profile' && 'bg-secondary text-foreground')}>
                    Renter Profile & Reviews
                  </Link>
                </li>
                <li>
                  <Link href='/properties/saved' className={cn('block rounded-lg px-4 py-2.5 text-sm font-medium text-muted-foreground', pathname === '/properties/saved' && 'bg-secondary text-foreground')}>
                    Saved Properties
                  </Link>
                </li>
                <li>
                  <Link href='/messages' className={cn('block rounded-lg px-4 py-2.5 text-sm font-medium text-muted-foreground', pathname === '/messages' && 'bg-secondary text-foreground')}>
                    Messages
                  </Link>
                </li>
                <li>
                  <Link
                    href={
                      ['contractor', 'subcontractor', 'inspector'].includes(session.user.role)
                        ? '/contractor/documents'
                        : session.user.role === 'admin' || session.user.role === 'landlord'
                          ? '/admin/documents'
                          : '/renter#documents'
                    }
                    className='block rounded-lg px-4 py-2.5 text-sm font-medium text-muted-foreground'
                  >
                    Documents
                  </Link>
                </li>
                <li>
                  <Link href='/profile' className={cn('block rounded-lg px-4 py-2.5 text-sm font-medium text-muted-foreground', pathname === '/profile' && 'bg-secondary text-foreground')}>
                    Your Profile
                  </Link>
                </li>
              </>
            )}
            {status === 'unauthenticated' && (
              <li className='pt-2'>
                <Button onClick={openSignIn} className='w-full'>
                  <User /> Login or Register
                </Button>
              </li>
            )}
          </ul>
        </div>
      )}
    </header>
  );
};

export default Navbar;
