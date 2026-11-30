import NetSheetCalculator from '@/components/offmarket/NetSheetCalculator';

export const metadata = {
  title: 'Seller net-sheet and walk-away proceeds',
  description: 'Estimate what you would pocket from selling a home, including commissions, closing costs, Section 121, and a rent-versus-sell projection. Every default is cited. This is not tax or legal advice.',
};

export default function SellPage() {
  return (
    <section className='bg-background'>
      <div className='container max-w-6xl py-16 md:py-24'>
        <NetSheetCalculator />
      </div>
    </section>
  );
}
