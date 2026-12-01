export const SAMPLE_DISCLAIMER =
  'Sample data for the Timeless Carat demo. Not a live USPS, RentCast, HUD User or Walk Score response.';

export default function SampleBanner({ className = '' }) {
  return (
    <p className={`rounded-md border border-amber-300/60 bg-amber-50 px-3 py-2 text-sm text-amber-950 ${className}`} role='status'>
      {SAMPLE_DISCLAIMER}
    </p>
  );
}
