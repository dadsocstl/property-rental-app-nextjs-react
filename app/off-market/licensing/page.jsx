export const metadata = {
  title: 'Owner listings and licensing',
  description: 'Missouri owners generally may sell or lease their own property without a broker license. This platform does not act as a broker and does not take a contingent commission.',
};

export default function LicensingPage() {
  return (
    <section className='bg-background'>
      <div className='container max-w-3xl py-16 md:py-24 space-y-6'>
        <h1 className='font-display text-4xl font-bold'>Owner listings and licensing</h1>
        <p className='leading-relaxed'>
          Missouri’s real-estate broker licensing chapter does not apply to a person or entity who, as owner, lessor,
          or lessee, performs the listed brokerage acts with reference to property owned or leased by them, or to their
          regular employees (RSMo § 339.010.9(1), Missouri Revisor of Statutes, retrieved 30 November 2026).{' '}
          <a className='underline' href='https://revisor.mo.gov/main/OneSection.aspx?section=339.010' target='_blank' rel='noreferrer'>
            Read the statute
          </a>
          .
        </p>
        <p className='leading-relaxed'>
          That exemption is for owners acting on their own property. Timeless Carat Properties is not a licensed real
          estate broker. This site must not — and does not — negotiate sales or leases for a fee, route inquiries
          through buyer’s or seller’s agents, or take a commission that is contingent on a closing. Direct messages stay
          between the owner and the seeker.
        </p>
        <p className='leading-relaxed text-muted-foreground'>
          Licensing rules differ by state. This page is a general note, not legal advice. If you are not the owner, or
          you would be paid to represent someone else, consult the applicable licensing authority before you proceed.
        </p>
      </div>
    </section>
  );
}
