import RequireSession from '@/components/RequireSession';
import MatchesView from '@/components/offmarket/MatchesView';

export const metadata = { title: 'Off-market matches', robots: { index: false } };

export default function MatchesPage() {
  return (
    <RequireSession message='Sign in to see your matches'>
      <section className='bg-background'>
        <div className='container max-w-4xl py-16 md:py-24'>
          <MatchesView />
        </div>
      </section>
    </RequireSession>
  );
}
