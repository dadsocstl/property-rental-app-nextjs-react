'use client';

import BookmarkButton from '@/components/BookmarkButton';
import PropertyContactForm from '@/components/PropertyContactForm';
import PropertyDetails from '@/components/PropertyDetails';
import PropertyHeaderImage from '@/components/PropertyHeaderImage';
import dynamic from 'next/dynamic';

const PropertyImages = dynamic(() => import('@/components/PropertyImages'), { ssr: false });
import { DatabaseError } from '@/components/RequireSession';
import ShareButtons from '@/components/ShareButtons';
import Spinner from '@/components/Spinner';
import { Button } from '@/components/ui/button';
import { useProperty } from '@/hooks/use-data';
import FeeBreakdown from '@/components/transparency/FeeBreakdown';
import PropertyScorecardTeaser from '@/components/transparency/PropertyScorecardTeaser';
import Link from 'next/link';
import { FaArrowLeft } from 'react-icons/fa';

const PropertyView = ({ id }) => {
  const { data: property, error, isLoading } = useProperty(id);

  if (error) return <DatabaseError error={error} />;
  if (isLoading) return <Spinner loading />;
  if (!property) {
    return <h1 className='text-center text-2xl font-bold mt-10'>Property Not Found</h1>;
  }

  return (
    <>
      <PropertyHeaderImage image={property.images[0]} property={property} />
      <section>
        <div className='container m-auto py-6 px-6'>
          <Link href='/properties' className='text-primary hover:text-accent flex items-center'>
            <FaArrowLeft className='mr-2' /> Back to Properties
          </Link>
        </div>
      </section>
      <section className='bg-background'>
        <div className='container m-auto py-10 px-6'>
          <div className='grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] w-full gap-8 [&>*]:min-w-0'>
            <PropertyDetails
              property={property}
              extras={
                <>
                  <div className='mt-6'>
                    <FeeBreakdown property={property} />
                  </div>
                  <div className='mt-6'>
                    <PropertyScorecardTeaser propertyId={property._id} />
                  </div>
                </>
              }
            />
            <aside className='space-y-4'>
              <Button asChild size='lg' className='w-full'>
                <Link href={`/apply?property=${property._id}`}>Apply for this property</Link>
              </Button>
              <BookmarkButton property={property} />
              <ShareButtons property={property} />
              <PropertyContactForm property={property} />
            </aside>
          </div>
        </div>
      </section>
      <PropertyImages images={property.images} />
    </>
  );
};

export default PropertyView;
