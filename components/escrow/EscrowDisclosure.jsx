/** Footnote shown wherever "Escrow" appears: what this is and is not. Keep in sync with docs/ESCROW.md. */
export default function EscrowDisclosure({ demo = false, stripe = false }) {
  return (
    <p className='max-w-3xl text-pretty text-xs leading-relaxed text-muted-foreground'>
      <sup>*</sup> &ldquo;Escrow&rdquo; here means milestone payments: the owner&apos;s funds are held until each milestone is
      approved, then released to the contractor.{' '}
      {demo
        ? 'In this demo no money moves; every amount is sample bookkeeping stored in your browser.'
        : stripe
          ? 'Funds are collected and paid out through Stripe Connect under Stripe’s platform terms.'
          : 'Online funding is not switched on, so deposits and releases are recorded manually (for example, against a licensed escrow agent’s trust account).'}{' '}
      Timeless Carat Properties is not a licensed escrow agent; holding funds for others can require money-transmitter
      or escrow licensing, and a licensed escrow partner may be needed. This is not legal advice.
    </p>
  );
}
