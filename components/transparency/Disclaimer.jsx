export function LegalAdviceDisclaimer({ className = '' }) {
  return (
    <p className={`text-pretty text-sm leading-relaxed text-muted-foreground ${className}`}>
      This tool is a reading aid, not legal advice, a legal opinion, or a determination that any clause is valid or
      invalid. It can miss issues and does not apply the law of any state. Talk to a licensed attorney where the
      property is before you sign a lease.
    </p>
  );
}

export function ScorecardAccuracyNote({ className = '' }) {
  return (
    <p className={`text-pretty text-sm leading-relaxed text-muted-foreground ${className}`}>
      Every figure shows its source and date. When a source is missing or unverified, we show &quot;No data&quot; instead of
      an estimate. Entity matches (an LLC to a listing) are listed and can be reviewed or disputed. These scorecards
      are not consumer reports under the Fair Credit Reporting Act and must not be used as the sole basis for a
      housing, credit, or employment decision. See docs/RENTER_TRANSPARENCY.md for FCRA and defamation cautions.
    </p>
  );
}

export function SampleBadge({ show }) {
  if (!show) return null;
  return (
    <span className='inline-flex items-center rounded-full bg-secondary px-2 py-0.5 text-xs font-medium text-secondary-foreground'>
      Sample
    </span>
  );
}
