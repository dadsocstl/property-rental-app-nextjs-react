'use client';

import PropertyCard from '@/components/PropertyCard';
import FeeComparison from '@/components/transparency/FeeComparison';
import EmptyState from '@/components/EmptyState';
import { DatabaseError } from '@/components/RequireSession';
import Spinner from '@/components/Spinner';
import { useSession } from '@/context/SessionContext';
import { useBookmarks } from '@/hooks/use-data';

const SavedPropertiesView = () => {
  const { userId } = useSession();
  const { data: bookmarks, error, isLoading } = useBookmarks(userId);

  if (error) return <DatabaseError error={error} />;
  if (isLoading) return <Spinner loading />;

  return bookmarks.length === 0 ? (
    <EmptyState title='No saved properties' actionHref='/properties' actionLabel='Browse properties'>
      Tap the bookmark button on any listing to keep it here.
    </EmptyState>
  ) : (
    <div className='flex flex-col gap-8'>
      <section>
        <h2 className='mb-3 font-display text-xl font-bold'>Compare move-in costs</h2>
        <FeeComparison properties={bookmarks} />
      </section>
      <div className='grid grid-cols-1 md:grid-cols-3 gap-6'>
        {bookmarks.map((property) => (
          <PropertyCard key={property._id} property={property} />
        ))}
      </div>
    </div>
  );
};

export default SavedPropertiesView;
