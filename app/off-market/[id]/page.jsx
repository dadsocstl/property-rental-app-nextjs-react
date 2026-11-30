import ListingDetail from '@/components/offmarket/ListingDetail';

export const metadata = { title: 'Owner listing' };

export default async function ListingPage({ params }) {
  const { id } = await params;
  return (
    <section className='bg-background'>
      <div className='container max-w-4xl py-16 md:py-24'>
        <ListingDetail listingId={id} />
      </div>
    </section>
  );
}
