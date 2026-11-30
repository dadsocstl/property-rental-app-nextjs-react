import { DEMO_DATA } from '@/lib/dev';

/** Shown on every page while the sample data set is active, so demo numbers are never mistaken for real ones. */
export default function DemoBanner() {
  if (!DEMO_DATA) return null;
  return (
    <div role='note' className='bg-primary px-4 py-1.5 text-center text-xs font-semibold text-primary-foreground'>
      Demo mode: listings, tenants, payments and messages on this site are sample data stored in your browser.
    </div>
  );
}
