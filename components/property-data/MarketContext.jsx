'use client';

import PermitActivityCard from '@/components/permits/PermitActivityCard';
import NeighborhoodCard from '@/components/property-data/NeighborhoodCard';
import RentEstimateCard from '@/components/property-data/RentEstimateCard';
import { lookupPropertyData } from '@/lib/property-insights';
import { useEffect, useState } from 'react';

/** Manager-facing rent estimate, comps, tax and neighborhood data for a listing. */
export default function MarketContext({ property, propertyId }) {
  const [lookup, setLookup] = useState(null);
  const location = property?.location ?? {
    street: property?.street,
    city: property?.city,
    state: property?.state,
    zipcode: property?.zipcode,
  };
  const listing = { _id: propertyId || property?._id || property?.id, location };

  useEffect(() => {
    let cancelled = false;
    if (!location.street && !location.zipcode && !location.city) return undefined;
    lookupPropertyData({ ...location, type: property?.type, beds: property?.beds, baths: property?.baths, square_feet: property?.square_feet })
      .then((result) => {
        if (!cancelled) setLookup(result);
      })
      .catch(() => {
        if (!cancelled) setLookup(null);
      });
    return () => {
      cancelled = true;
    };
    // Intentionally key off address fields, not the location object identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.street, location.city, location.state, location.zipcode, property?.type, property?.beds, property?.baths, property?.square_feet]);

  return (
    <div className='space-y-4'>
      <RentEstimateCard lookup={lookup} />
      <NeighborhoodCard property={listing} />
      <PermitActivityCard property={listing} />
    </div>
  );
}
