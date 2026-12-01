
'use client';

import SampleBanner from '@/components/property-data/SampleBanner';
import StatusNote from '@/components/property-data/StatusNote';
import { getNeighborhood } from '@/lib/property-insights';
import { useEffect, useState } from 'react';

function Score({ label, value, description }) {
  return (
    <div className='text-center'>
      <p className='text-sm text-muted-foreground'>{label}</p>
      <p className='text-3xl font-bold text-primary'>{value == null ? '—' : value}</p>
      {description && <p className='text-xs text-muted-foreground'>{description}</p>}
    </div>
  );
}

export default function NeighborhoodCard({ property }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  const location = property?.location ?? {};
  useEffect(() => {
    let cancelled = false;
    getNeighborhood(property?._id, location)
      .then((result) => {
        if (!cancelled) setData(result);
      })
      .catch((err) => {
        if (!cancelled) setError(err.message || 'Could not load neighborhood data');
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [property?._id, location.street, location.city, location.state, location.zipcode]);

  if (error) {
    return (
      <div className='bg-card mt-6 rounded-lg p-6 shadow-md'>
        <h3 className='mb-2 text-lg font-bold'>Neighborhood</h3>
        <p className='text-sm text-muted-foreground'>{error}</p>
      </div>
    );
  }
  if (!data) return null;

  const walk = data.walkscore;
  const scores = walk?.scores ?? {};
  const branding = walk?.branding ?? {};
  const fmr = data.hud?.fmr;
  const il = data.hud?.incomeLimits;

  return (
    <div className='bg-card mt-6 rounded-lg p-6 shadow-md'>
      <h3 className='mb-4 text-lg font-bold'>Neighborhood</h3>
      {data.isSample && <SampleBanner className='mb-4' />}
      {walk?.status && walk.status !== 'ok' && <StatusNote state={walk.status} className='mb-3' />}
      {walk?.status === 'ok' && (
        <div className='mb-4 grid grid-cols-3 gap-3'>
          <Score label='Walk' value={scores.walk} description={scores.walkDescription} />
          <Score label='Transit' value={scores.transit} description={scores.transitDescription} />
          <Score label='Bike' value={scores.bike} description={scores.bikeDescription} />
        </div>
      )}
      {branding.wsLink && (
        <p className='mb-4 text-xs text-muted-foreground'>
          {branding.logoUrl && (
            // Walk Score branding requirement: show their logo and link back.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={branding.logoUrl} alt='Walk Score' className='mb-1 inline h-5' />
          )}{' '}
          <a href={branding.wsLink} className='underline' target='_blank' rel='noreferrer'>
            See this location on Walk Score
          </a>
          {branding.moreInfoLink && (
            <>
              {' · '}
              <a href={branding.moreInfoLink} className='underline' target='_blank' rel='noreferrer'>
                How scores work
              </a>
            </>
          )}
        </p>
      )}
      {fmr?.status === 'ok' && fmr.rents && (
        <div className='text-sm text-muted-foreground'>
          <p className='font-medium text-foreground'>HUD Fair Market Rents{fmr.year && fmr.year !== 'sample' ? ` · ${fmr.year}` : ''}</p>
          <p>
            {[
              fmr.rents.efficiency != null ? `Studio $${Number(fmr.rents.efficiency).toLocaleString()}` : null,
              fmr.rents.oneBedroom != null ? `1 br $${Number(fmr.rents.oneBedroom).toLocaleString()}` : null,
              fmr.rents.twoBedroom != null ? `2 br $${Number(fmr.rents.twoBedroom).toLocaleString()}` : null,
              fmr.rents.threeBedroom != null ? `3 br $${Number(fmr.rents.threeBedroom).toLocaleString()}` : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          {fmr.metroName && <p>{fmr.metroName}</p>}
        </div>
      )}
      {il?.status === 'ok' && il.medianIncome ? (
        <p className='mt-2 text-sm text-muted-foreground'>
          Area median income{il.year && il.year !== 'sample' ? ` (${il.year})` : ''}: ${Number(il.medianIncome).toLocaleString()}
        </p>
      ) : null}
    </div>
  );
}
