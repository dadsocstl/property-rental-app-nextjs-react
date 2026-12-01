'use client';

import { getNeighborhood } from '@/lib/property-insights';
import { useEffect, useState } from 'react';

/** Compact Walk / Transit / Bike scores for listing cards, with required Walk Score attribution. */
export default function WalkScoreBadge({ property }) {
  const [data, setData] = useState(null);

  useEffect(() => {
    let cancelled = false;
    if (!property?._id && !property?.location) return undefined;
    getNeighborhood(property?._id, property?.location ?? {})
      .then((result) => {
        if (!cancelled) setData(result);
      })
      .catch(() => {
        if (!cancelled) setData(null);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [property?._id, property?.location?.street, property?.location?.city, property?.location?.state, property?.location?.zipcode]);

  const scores = data?.walkscore?.scores;
  const branding = data?.walkscore?.branding;
  if (!scores || (scores.walk == null && scores.transit == null && scores.bike == null)) return null;
  const href = branding?.wsLink || branding?.moreInfoLink || 'https://www.walkscore.com/how-it-works/';

  return (
    <div className='flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground'>
      {branding?.logoUrl ? (
        // Walk Score branding requirement: show their logo and link back.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={branding.logoUrl} alt='Walk Score' className='h-4' />
      ) : (
        <span className='font-medium text-foreground'>Walk Score®</span>
      )}
      <a href={href} target='_blank' rel='noreferrer' className='flex flex-wrap gap-x-3 hover:underline'>
        {scores.walk != null && <span>Walk {scores.walk}</span>}
        {scores.transit != null && <span>Transit {scores.transit}</span>}
        {scores.bike != null && <span>Bike {scores.bike}</span>}
      </a>
    </div>
  );
}
