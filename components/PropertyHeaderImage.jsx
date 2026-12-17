import { Badge } from '@/components/ui/badge';
import { formatRate } from '@/lib/utils';
import { Bath, BedDouble, MapPin, Ruler } from 'lucide-react';
import Image from 'next/image';

const PropertyHeaderImage = ({ image, property }) => {
  const heroSrc = image || property?.images?.[0] || '/images/hero-dusk.png';
  const rate = property?.rates ? formatRate(property.rates) : null;

  return (
    <section className='relative isolate overflow-hidden border-b border-border/70 bg-background'>
      <div className='relative h-[340px] w-full sm:h-[420px] lg:h-[480px]'>
        <Image
          src={heroSrc}
          alt={property?.name || 'Property exterior'}
          fill
          priority
          sizes='100vw'
          className='object-cover'
        />
        <div className='absolute inset-0 bg-gradient-to-t from-background via-background/55 to-background/15' />
      </div>

      {property && (
        <div className='container relative z-10 -mt-20 pb-8 md:-mt-24'>
          <div className='flex flex-col gap-5 rounded-2xl border border-border/80 bg-card/90 p-5 shadow-2xl backdrop-blur-xl md:p-7'>
            <div className='flex flex-col justify-between gap-4 md:flex-row md:items-end'>
              <div className='flex min-w-0 flex-col gap-2'>
                <div className='flex flex-wrap items-center gap-2.5'>
                  <Badge className='bg-primary/20 text-primary border border-primary/40'>{property.type}</Badge>
                  {property.location?.city && (
                    <span className='inline-flex items-center gap-1.5 text-xs font-medium uppercase tracking-[0.18em] text-accent'>
                      <MapPin className='size-3.5 shrink-0' aria-hidden='true' />
                      {property.location.city}, {property.location.state} {property.location.zipcode}
                    </span>
                  )}
                </div>
                <h1 className='text-balance font-display text-3xl font-bold tracking-tight sm:text-4xl lg:text-5xl'>
                  {property.name}
                </h1>
              </div>

              {rate && (
                <div className='shrink-0 rounded-xl border border-primary/35 bg-background/70 px-4 py-2.5 text-left md:text-right'>
                  <p className='text-[11px] uppercase tracking-[0.2em] text-muted-foreground'>Featured Rate</p>
                  <p className='font-display text-2xl font-bold tabular-nums text-primary sm:text-3xl'>
                    {rate.amount}
                    <span className='text-sm font-medium text-muted-foreground'>{rate.unit}</span>
                  </p>
                </div>
              )}
            </div>

            <dl className='grid grid-cols-2 gap-3 border-t border-border/60 pt-4 sm:grid-cols-4'>
              <div className='flex items-center gap-2.5 rounded-xl bg-background/50 px-3.5 py-2.5'>
                <BedDouble className='size-4 shrink-0 text-primary' aria-hidden='true' />
                <div>
                  <dt className='text-[11px] uppercase tracking-wider text-muted-foreground'>Bedrooms</dt>
                  <dd className='font-display text-sm font-semibold tabular-nums'>{property.beds}</dd>
                </div>
              </div>
              <div className='flex items-center gap-2.5 rounded-xl bg-background/50 px-3.5 py-2.5'>
                <Bath className='size-4 shrink-0 text-primary' aria-hidden='true' />
                <div>
                  <dt className='text-[11px] uppercase tracking-wider text-muted-foreground'>Bathrooms</dt>
                  <dd className='font-display text-sm font-semibold tabular-nums'>{property.baths}</dd>
                </div>
              </div>
              <div className='flex items-center gap-2.5 rounded-xl bg-background/50 px-3.5 py-2.5'>
                <Ruler className='size-4 shrink-0 text-primary' aria-hidden='true' />
                <div>
                  <dt className='text-[11px] uppercase tracking-wider text-muted-foreground'>Living Area</dt>
                  <dd className='font-display text-sm font-semibold tabular-nums'>
                    {Number(property.square_feet || 0).toLocaleString()} sqft
                  </dd>
                </div>
              </div>
              <div className='flex items-center gap-2.5 rounded-xl bg-background/50 px-3.5 py-2.5'>
                <MapPin className='size-4 shrink-0 text-primary' aria-hidden='true' />
                <div className='min-w-0'>
                  <dt className='text-[11px] uppercase tracking-wider text-muted-foreground'>Street</dt>
                  <dd className='truncate font-display text-sm font-semibold'>
                    {property.location?.street || property.location?.city || 'Verified'}
                  </dd>
                </div>
              </div>
            </dl>
          </div>
        </div>
      )}
    </section>
  );
};

export default PropertyHeaderImage;
