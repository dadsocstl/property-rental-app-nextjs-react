'use client';

import EmptyState from '@/components/EmptyState';
import Pagination from '@/components/Pagination';
import PropertyCard from '@/components/PropertyCard';
import { DatabaseError } from '@/components/RequireSession';
import Spinner from '@/components/Spinner';
import { Button } from '@/components/ui/button';
import { useProperties } from '@/hooks/use-data';
import { cn, formatRate } from '@/lib/utils';
import { ArrowUpRight, LayoutGrid, MapPin, SplitSquareHorizontal } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';

/** Deterministic normalized coordinates on the architectural neighborhood canvas (0-100%). */
function pinPosition(property, index, total) {
  const seed = String(property._id || property.name || index)
    .split('')
    .reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  const cols = Math.max(2, Math.ceil(Math.sqrt(Math.max(total, 1))));
  const row = Math.floor(index / cols);
  const col = index % cols;
  const x = Math.min(84, Math.max(16, 18 + ((col + 0.5) / cols) * 64 + ((seed % 11) - 5)));
  const y = Math.min(82, Math.max(18, 20 + ((row + 0.5) / Math.max(1, Math.ceil(total / cols))) * 60 + (((seed * 7) % 11) - 5)));
  return { x, y };
}

const PropertiesView = ({ page, pageSize }) => {
  const { data, error, isLoading } = useProperties(page, pageSize);
  const [viewMode, setViewMode] = useState('split');
  const [activeId, setActiveId] = useState(null);

  if (error) return <DatabaseError error={error} />;
  if (isLoading) return <Spinner loading />;

  const { total, properties } = data;
  const activeProperty = properties.find((p) => p._id === activeId) || properties[0] || null;

  return (
    <div className='flex min-w-0 flex-col gap-6'>
      {properties.length > 0 && (
        <div className='flex flex-wrap items-center justify-between gap-3'>
          <p className='text-sm text-muted-foreground'>
            Showing <span className='font-semibold text-foreground tabular-nums'>{properties.length}</span> of{' '}
            <span className='font-semibold text-foreground tabular-nums'>{total}</span> residences
          </p>
          <div className='inline-flex rounded-full border border-border/70 bg-card p-1' role='group' aria-label='Listing layout'>
            <button
              type='button'
              onClick={() => setViewMode('split')}
              aria-pressed={viewMode === 'split'}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-colors',
                viewMode === 'split' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <SplitSquareHorizontal className='size-3.5' aria-hidden='true' />
              Split Map
            </button>
            <button
              type='button'
              onClick={() => setViewMode('grid')}
              aria-pressed={viewMode === 'grid'}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-colors',
                viewMode === 'grid' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <LayoutGrid className='size-3.5' aria-hidden='true' />
              Grid
            </button>
          </div>
        </div>
      )}

      {properties.length === 0 ? (
        <EmptyState title='No properties listed yet' actionHref='/properties/add' actionLabel='List a property'>
          New listings will appear here as soon as they are published.
        </EmptyState>
      ) : viewMode === 'grid' ? (
        <div className='grid min-w-0 grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3 [&>*]:min-w-0'>
          {properties.map((property) => (
            <PropertyCard property={property} key={property._id} />
          ))}
        </div>
      ) : (
        <div className='grid min-w-0 grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_380px] xl:grid-cols-[minmax(0,1fr)_420px] [&>*]:min-w-0'>
          <div className='grid min-w-0 grid-cols-1 gap-6 md:grid-cols-2 [&>*]:min-w-0'>
            {properties.map((property) => {
              const isHighlighted = activeProperty?._id === property._id;
              return (
                <div
                  key={property._id}
                  id={`listing-card-${property._id}`}
                  onMouseEnter={() => setActiveId(property._id)}
                  onFocus={() => setActiveId(property._id)}
                  className={cn(
                    'min-w-0 rounded-2xl transition-all duration-200',
                    isHighlighted && 'ring-2 ring-primary/70 ring-offset-2 ring-offset-background'
                  )}
                >
                  <PropertyCard property={property} />
                </div>
              );
            })}
          </div>

          <aside className='min-w-0 lg:sticky lg:top-24 lg:self-start'>
            <div className='flex flex-col gap-4 overflow-hidden rounded-2xl border border-border/80 bg-card p-5'>
              <div className='flex items-center justify-between gap-2'>
                <div>
                  <p className='text-[11px] font-semibold uppercase tracking-[0.22em] text-primary'>Spatial Sync</p>
                  <h2 className='font-display text-lg font-semibold'>Neighborhood Pin Board</h2>
                </div>
                <span className='rounded-full border border-border/70 px-2.5 py-0.5 text-[11px] text-muted-foreground'>
                  Hover card ↔ pin
                </span>
              </div>

              <div
                className='ambient-grid relative h-72 w-full overflow-hidden rounded-xl border border-border/70 bg-background/80'
                aria-label='Interactive property location map'
              >
                {properties.map((property, idx) => {
                  const pos = pinPosition(property, idx, properties.length);
                  const rate = formatRate(property.rates);
                  const selected = activeProperty?._id === property._id;
                  return (
                    <button
                      key={property._id}
                      type='button'
                      onMouseEnter={() => setActiveId(property._id)}
                      onFocus={() => setActiveId(property._id)}
                      onClick={() => {
                        setActiveId(property._id);
                        document
                          .getElementById(`listing-card-${property._id}`)
                          ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                      }}
                      style={{ left: `${pos.x}%`, top: `${pos.y}%` }}
                      className={cn(
                        'absolute -translate-x-1/2 -translate-y-1/2 rounded-full border px-2.5 py-1 text-xs font-bold tabular-nums shadow-lg transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        selected
                          ? 'z-20 scale-110 border-primary bg-primary text-primary-foreground'
                          : 'z-10 border-border bg-card/95 text-foreground hover:border-primary'
                      )}
                    >
                      {rate.amount}
                    </button>
                  );
                })}
              </div>

              {activeProperty && (
                <div className='flex flex-col gap-2 rounded-xl border border-border/70 bg-background/60 p-4'>
                  <div className='flex items-start justify-between gap-2'>
                    <div className='min-w-0'>
                      <p className='truncate font-display text-base font-semibold'>{activeProperty.name}</p>
                      <p className='flex items-center gap-1 text-xs text-accent'>
                        <MapPin className='size-3.5 shrink-0' aria-hidden='true' />
                        {activeProperty.location.city}, {activeProperty.location.state} {activeProperty.location.zipcode}
                      </p>
                    </div>
                    <span className='shrink-0 font-display text-sm font-bold tabular-nums text-primary'>
                      {formatRate(activeProperty.rates).amount}
                      {formatRate(activeProperty.rates).unit}
                    </span>
                  </div>
                  <p className='text-xs text-muted-foreground tabular-nums'>
                    {activeProperty.beds} bd · {activeProperty.baths} ba · {Number(activeProperty.square_feet || 0).toLocaleString()} sqft
                  </p>
                  <Button asChild size='sm' variant='secondary' className='mt-1 w-full'>
                    <Link href={`/properties/${activeProperty._id}`}>
                      Inspect Residence <ArrowUpRight className='size-3.5' />
                    </Link>
                  </Button>
                </div>
              )}
            </div>
          </aside>
        </div>
      )}

      {total > pageSize && <Pagination page={page} pageSize={pageSize} totalItems={total} />}
    </div>
  );
};

export default PropertiesView;
