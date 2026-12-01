import RequireSession from '@/components/RequireSession';
import ListingForm from '@/components/offmarket/ListingForm';

export const metadata = { title: 'Post a FSBO or Make Me Move listing', robots: { index: false } };

export default function NewListingPage() {
  return (
    <RequireSession message='Sign in to post an owner listing'>
      <section className='bg-background'>
        <div className='container max-w-3xl py-16 md:py-24'>
          <p className='text-xs font-semibold uppercase tracking-wider text-primary'>Off-market</p>
          <h1 className='mt-2 font-display text-4xl font-bold'>List your home</h1>
          <p className='mt-3 max-w-2xl text-pretty leading-relaxed text-muted-foreground'>
            Post a public for-sale-by-owner or for-rent-by-owner listing, or a private Make Me Move price that only
            matched buyers or renters can see after you both opt in. Messages stay in the app. We do not send your
            inquiry through an agent.
          </p>
          <div className='mt-8'>
            <ListingForm />
          </div>
        </div>
      </section>
    </RequireSession>
  );
}
