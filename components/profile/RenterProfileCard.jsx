'use client';

import FlatIcon from '@/components/FlatIcon';
import { humanize, shortDate } from '@/components/admin/primitives';
import StarRating from '@/components/reviews/StarRating';

function Badge({ ok, children }) {
  return (
    <li className='flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-xs font-medium'>
      <FlatIcon name={ok ? 'check-circle' : 'time-quarter-past'} className={ok ? 'text-primary' : 'text-muted-foreground'} />
      {children}
    </li>
  );
}

/**
 * The renter profile exactly as landlords see it: badges, income-to-rent, rental history (cities and dates only),
 * time on the platform, on-time payments, reference types and the review summary. No contact details, SSN, date
 * of birth, bank numbers, ID documents, occupants or other protected-class information.
 */
export default function RenterProfileCard({ profile }) {
  if (!profile) return null;
  const payments = profile.payments ?? { charges: 0, on_time: 0 };
  const onTime = payments.charges ? Math.round((payments.on_time / payments.charges) * 100) : null;
  const reviews = profile.reviews ?? { count: 0 };
  return (
    <article className='flex flex-col gap-4 rounded-xl border border-border/70 bg-card/40 p-5' aria-label={`Renter profile of ${profile.display_name}`}>
      <header className='flex flex-col gap-1'>
        <h3 className='font-display text-xl font-bold'>{profile.display_name}</h3>
        {profile.headline && <p className='text-sm'>{profile.headline}</p>}
        <p className='text-xs text-muted-foreground'>Member since {shortDate(profile.member_since)}</p>
      </header>
      <ul className='flex flex-wrap gap-2' aria-label='Verification badges'>
        <Badge ok={profile.identity_verified}>{profile.identity_verified ? 'Identity verified' : profile.identity_in_review ? 'Identity in review' : 'Identity not verified'}</Badge>
        <Badge ok={profile.bank_verified}>{profile.bank_verified ? 'Bank account verified' : 'Bank not verified'}</Badge>
        {profile.income_verified && <Badge ok>Income verified</Badge>}
      </ul>
      {profile.about && <p className='whitespace-pre-line text-pretty text-sm leading-relaxed'>{profile.about}</p>}
      <dl className='grid gap-3 text-sm sm:grid-cols-3'>
        <div>
          <dt className='text-xs uppercase tracking-wide text-muted-foreground'>Income to rent</dt>
          <dd className='tabular-nums font-semibold'>{profile.income_to_rent ? `${profile.income_to_rent}×` : '—'}</dd>
        </div>
        <div>
          <dt className='text-xs uppercase tracking-wide text-muted-foreground'>Rented here</dt>
          <dd className='tabular-nums'>
            {profile.platform_tenancy?.leases ? `${profile.platform_tenancy.leases} lease(s), ${profile.platform_tenancy.months} mo` : 'New to the platform'}
          </dd>
        </div>
        <div>
          <dt className='text-xs uppercase tracking-wide text-muted-foreground'>On-time rent</dt>
          <dd className='tabular-nums'>{onTime === null ? 'No history yet' : `${onTime}% of ${payments.charges}`}</dd>
        </div>
      </dl>
      {profile.rental_history && (
        <section aria-label='Rental history'>
          <h4 className='text-xs font-semibold uppercase tracking-wide text-muted-foreground'>Rental history</h4>
          {profile.rental_history.length === 0 ? (
            <p className='text-sm text-muted-foreground'>None listed.</p>
          ) : (
            <ul className='text-sm'>
              {profile.rental_history.map((h, i) => (
                <li key={i}>
                  {[h.city, h.state].filter(Boolean).join(', ') || 'Address on file'} · {h.from || '?'} – {h.to}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      {profile.references && (
        <p className='text-sm'>
          <span className='text-xs font-semibold uppercase tracking-wide text-muted-foreground'>References: </span>
          {profile.references.length ? profile.references.map((r) => humanize(r.relationship)).join(', ') : 'None listed'}
        </p>
      )}
      <section aria-label='Reviews from landlords' className='flex flex-col gap-1 text-sm'>
        <h4 className='text-xs font-semibold uppercase tracking-wide text-muted-foreground'>Landlord reviews</h4>
        {reviews.count ? (
          <>
            <p>
              {reviews.count} review(s){reviews.disputed ? `, ${reviews.disputed} disputed by the renter` : ''}
            </p>
            {['payment_timeliness', 'property_care', 'lease_compliance', 'communication'].map((k) => (
              <p key={k} className='flex items-center justify-between gap-2'>
                <span className='text-muted-foreground'>{humanize(k)}</span>
                <span className='flex items-center gap-1'>
                  <StarRating value={reviews[k]} label={humanize(k)} /> <span className='tabular-nums'>{reviews[k] ?? '—'}</span>
                </span>
              </p>
            ))}
          </>
        ) : (
          <p className='text-muted-foreground'>No reviews yet.</p>
        )}
      </section>
    </article>
  );
}
