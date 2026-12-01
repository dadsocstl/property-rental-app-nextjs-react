import RequireSession from '@/components/RequireSession';
import MatchThread from '@/components/offmarket/MatchThread';

export const metadata = { title: 'Off-market conversation', robots: { index: false } };

export default async function MatchPage({ params }) {
  const { id } = await params;
  return (
    <RequireSession message='Sign in to open this conversation'>
      <section className='bg-background'>
        <div className='container max-w-3xl py-16 md:py-24'>
          <MatchThread matchId={id} />
        </div>
      </section>
    </RequireSession>
  );
}
