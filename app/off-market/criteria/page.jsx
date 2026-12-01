import RequireSession from '@/components/RequireSession';
import CriteriaForm from '@/components/offmarket/CriteriaForm';

export const metadata = { title: 'Save an off-market search', robots: { index: false } };

export default function CriteriaPage() {
  return (
    <RequireSession message='Sign in to save a buyer or renter search'>
      <section className='bg-background'>
        <div className='container max-w-3xl py-16 md:py-24'>
          <CriteriaForm />
        </div>
      </section>
    </RequireSession>
  );
}
