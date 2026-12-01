import MarketplaceView from '@/components/offmarket/MarketplaceView';

export const metadata = {
  title: 'FSBO and off-market homes',
  description: 'Browse owner-listed homes and rentals, or post a private Make Me Move price. Messaging is direct — no agent routing.',
};

export default function OffMarketPage() {
  return (
    <section className='bg-background'>
      <div className='container max-w-6xl py-16 md:py-24'>
        <MarketplaceView />
      </div>
    </section>
  );
}
