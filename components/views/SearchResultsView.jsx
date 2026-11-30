'use client';

import PropertyCard from '@/components/PropertyCard';
import EmptyState from '@/components/EmptyState';
import { DatabaseError } from '@/components/RequireSession';
import Spinner from '@/components/Spinner';
import { useSearchResults } from '@/hooks/use-data';

const SearchResultsView = ({ location, propertyType }) => {
  const { data: properties, error, isLoading } = useSearchResults(location, propertyType);

  if (error) return <DatabaseError error={error} />;
  if (isLoading) return <Spinner loading />;

  return properties.length === 0 ? (
    <EmptyState title='No matching properties' actionHref='/properties' actionLabel='See all properties'>
      Try a different location or property type.
    </EmptyState>
  ) : (
    <div className='grid grid-cols-1 md:grid-cols-3 gap-6'>
      {properties.map((property) => (
        <PropertyCard key={property._id} property={property} />
      ))}
    </div>
  );
};

export default SearchResultsView;
