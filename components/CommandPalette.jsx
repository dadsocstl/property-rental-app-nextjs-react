'use client';

import { useRecentProperties } from '@/hooks/use-data';
import { formatRate } from '@/lib/utils';
import {
  ArrowRight,
  Building2,
  Calculator,
  Compass,
  FileSearch,
  HardHat,
  Home,
  Landmark,
  LayoutDashboard,
  Search,
  ShieldCheck,
  Sparkles,
  Wallet,
  X,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';

const DESTINATIONS = [
  { href: '/', label: 'Home', section: 'Explore', keywords: 'start landing hero', icon: Home },
  { href: '/properties', label: 'Browse Properties (Split Map)', section: 'Explore', keywords: 'listings apartments homes map', icon: Building2 },
  { href: '/escrow', label: 'Contractor Escrow & Payments Hub', section: 'Platform', keywords: 'escrow plaid stripe milestones ledger', icon: Landmark },
  { href: '/sell', label: 'Seller Net-Sheet & Rent vs. Sell', section: 'Calculators', keywords: 'calculator proceeds tax commission slider', icon: Calculator },
  { href: '/off-market', label: 'Off-Market & Make Me Move', section: 'Explore', keywords: 'fsbo direct owner match', icon: Sparkles },
  { href: '/neighborhoods', label: 'St. Louis Neighborhood Guides', section: 'Explore', keywords: 'st louis cwe tower grove cherokee soulard flood walk score hud', icon: Compass },
  { href: '/scorecards', label: 'Neighborhood & Property Scorecards', section: 'Transparency', keywords: 'violations walk score ratings', icon: Compass },
  { href: '/lease-scan', label: 'Plain-English Lease Scan', section: 'Transparency', keywords: 'pdf audit clauses', icon: FileSearch },
  { href: '/applications', label: 'My Applications (Drafts & Status)', section: 'Renter', keywords: 'applications status drafts renter apply', icon: ShieldCheck },
  { href: '/renter/applications', label: 'Renter Applications Portal', section: 'Renter', keywords: 'renter applications portal status drafts', icon: ShieldCheck },
  { href: '/apply', label: 'Start Rental Application & Plaid Verification', section: 'Renter', keywords: 'apply income identity bank', icon: ShieldCheck },
  { href: '/prescreen', label: 'Rental Prescreen & Tour Booking', section: 'Renter', keywords: 'prescreen criteria tour showing qualify', icon: Compass },
  { href: '/off-market/new', label: 'Post Off-Market / Make Me Move Listing', section: 'Off-Market', keywords: 'post fsbo seller make me move new listing', icon: Sparkles },
  { href: '/off-market/criteria', label: 'Off-Market Buyer & Renter Criteria', section: 'Off-Market', keywords: 'criteria search match alert', icon: Search },
  { href: '/off-market/matches', label: 'Off-Market Matches & Threads', section: 'Off-Market', keywords: 'matches opt in messages off market', icon: Sparkles },
  { href: '/renter/profile', label: 'Renter Profile & Reviews', section: 'Renter', keywords: 'profile reviews landlord rating', icon: Sparkles },
  { href: '/renter', label: 'My Rent & Stripe Checkout', section: 'Renter', keywords: 'pay rent ach card receipts', icon: Wallet },
  { href: '/admin', label: 'Landlord Management Overview', section: 'Management', keywords: 'dashboard admin crm leases', icon: LayoutDashboard },
  { href: '/admin/applications', label: 'Admin: Tenant Applications Review', section: 'Management', keywords: 'applications review screening approve', icon: ShieldCheck },
  { href: '/admin/rent', label: 'Admin: Rent Ledger & Payments', section: 'Management', keywords: 'rent ledger charges payments', icon: Wallet },
  { href: '/admin/units', label: 'Admin: Units & Availability', section: 'Management', keywords: 'units vacant occupied turnover', icon: Building2 },
  { href: '/admin/tenants', label: 'Admin: Tenants Directory', section: 'Management', keywords: 'tenants directory contact balances', icon: LayoutDashboard },
  { href: '/admin/leases', label: 'Admin: Leases & Terms', section: 'Management', keywords: 'leases terms rent deposit end', icon: FileSearch },
  { href: '/admin/maintenance', label: 'Admin: Maintenance & Vendors', section: 'Management', keywords: 'work orders tickets repairs vendors', icon: HardHat },
  { href: '/admin/documents', label: 'Admin: Document Library', section: 'Management', keywords: 'documents uploads leases receipts', icon: FileSearch },
  { href: '/admin/fees', label: 'Admin: Listing Fees Editor', section: 'Management', keywords: 'fees itemized mandatory move in', icon: Calculator },
  { href: '/admin/deposits', label: 'Admin: Security Deposit Ledger', section: 'Management', keywords: 'deposits ledger returned withheld', icon: Wallet },
  { href: '/admin/scorecards', label: 'Admin: Landlord Scorecards & Entities', section: 'Management', keywords: 'scorecards entities llc matching', icon: Compass },
  { href: '/admin/escrow', label: 'Landlord Escrow Dashboard', section: 'Management', keywords: 'projects milestones funding', icon: Landmark },
  { href: '/contractor', label: 'Contractor Portal', section: 'Management', keywords: 'gc sub waivers evidence', icon: HardHat },
];

export function openCommandPalette() {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('tc:open-command-palette'));
}

export default function CommandPalette() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef(null);
  const { data: recentProperties = [] } = useRecentProperties();

  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    const onCustomOpen = () => setOpen(true);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('tc:open-command-palette', onCustomOpen);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('tc:open-command-palette', onCustomOpen);
    };
  }, []);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    const pages = DESTINATIONS.filter(
      (d) =>
        !q ||
        d.label.toLowerCase().includes(q) ||
        d.section.toLowerCase().includes(q) ||
        d.keywords.includes(q)
    ).map((d) => ({ ...d, kind: 'page' }));

    const props = (Array.isArray(recentProperties) ? recentProperties : [])
      .filter((p) => {
        if (!q) return true;
        const loc = `${p.location?.city || ''} ${p.location?.state || ''} ${p.location?.street || ''}`.toLowerCase();
        return (p.name || '').toLowerCase().includes(q) || loc.includes(q) || (p.type || '').toLowerCase().includes(q);
      })
      .slice(0, 5)
      .map((p) => {
        const rate = formatRate(p.rates);
        return {
          href: `/properties/${p._id}`,
          label: p.name,
          section: 'Properties',
          subtitle: `${p.location?.city || ''}, ${p.location?.state || ''} · ${rate.amount}${rate.unit}`,
          icon: Building2,
          kind: 'property',
        };
      });

    const combined = [...props, ...pages];
    if (q) {
      combined.push({
        href: `/properties/search-results?location=${encodeURIComponent(query.trim())}&propertyType=All`,
        label: `Search all listings for "${query.trim()}"`,
        section: 'Search',
        icon: Search,
        kind: 'search',
      });
    }
    return combined;
  }, [query, recentProperties]);

  const selectItem = (item) => {
    if (!item) return;
    setOpen(false);
    router.push(item.href);
  };

  if (!open) return null;

  return (
    <div
      role='dialog'
      aria-modal='true'
      aria-label='Quick search and navigation'
      className='fixed inset-0 z-[55] flex items-start justify-center bg-background/80 px-4 pt-[12vh] backdrop-blur-md'
      onClick={(e) => {
        if (e.target === e.currentTarget) setOpen(false);
      }}
    >
      <div className='flex w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-border bg-card text-card-foreground shadow-2xl'>
        <div className='flex items-center gap-3 border-b border-border/70 px-4 py-3.5'>
          <Search className='size-4 shrink-0 text-primary' aria-hidden='true' />
          <input
            ref={inputRef}
            type='text'
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIndex((i) => Math.min(items.length - 1, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIndex((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                selectItem(items[activeIndex]);
              }
            }}
            placeholder='Jump to properties, escrow, net-sheet calculator, or admin…'
            className='w-full min-w-0 bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none'
          />
          <button
            type='button'
            onClick={() => setOpen(false)}
            aria-label='Close quick search'
            className='rounded-md p-1 text-muted-foreground hover:bg-secondary hover:text-foreground'
          >
            <X className='size-4' />
          </button>
        </div>

        <ul className='max-h-[55vh] overflow-y-auto p-2' role='listbox'>
          {items.length === 0 ? (
            <li className='px-4 py-8 text-center text-sm text-muted-foreground'>No matching destinations.</li>
          ) : (
            items.map((item, idx) => {
              const Icon = item.icon;
              const active = idx === activeIndex;
              return (
                <li key={`${item.kind}-${item.href}`} role='option' aria-selected={active}>
                  <button
                    type='button'
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => selectItem(item)}
                    className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${
                      active ? 'bg-secondary text-foreground' : 'text-muted-foreground hover:bg-secondary/50 hover:text-foreground'
                    }`}
                  >
                    <div className='flex min-w-0 items-center gap-3'>
                      <Icon className='size-4 shrink-0 text-primary' aria-hidden='true' />
                      <div className='min-w-0'>
                        <p className='truncate text-sm font-medium text-foreground'>{item.label}</p>
                        {item.subtitle && <p className='truncate text-xs text-muted-foreground'>{item.subtitle}</p>}
                      </div>
                    </div>
                    <div className='flex shrink-0 items-center gap-2'>
                      <span className='rounded-md border border-border/60 px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-muted-foreground'>
                        {item.section}
                      </span>
                      <ArrowRight className='size-3.5 text-muted-foreground' aria-hidden='true' />
                    </div>
                  </button>
                </li>
              );
            })
          )}
        </ul>

        <div className='flex items-center justify-between border-t border-border/70 bg-muted/40 px-4 py-2 text-[11px] text-muted-foreground'>
          <span>↑↓ Navigate · ↵ Open · Esc Close</span>
          <span className='font-mono'>⌘K</span>
        </div>
      </div>
    </div>
  );
}
