'use client';

import { StatusBadge, shortDate } from '@/components/admin/primitives';
import StarRating from '@/components/reviews/StarRating';
import { LANDLORD_RATINGS, REVIEW_STATUS_LABELS, TENANT_RATINGS } from '@/lib/reviews';

/** One review with its ratings, optional response, and (for the people involved) status and dispute state. */
export default function ReviewCard({ review, showStatus = false, children }) {
  const ratings = review.subject_kind === 'tenant' ? TENANT_RATINGS : LANDLORD_RATINGS;
  return (
    <article className='flex flex-col gap-3 rounded-xl border border-border/70 bg-card/40 p-4' aria-label={`Review of ${review.subject_label ?? 'subject'}`}>
      <header className='flex flex-wrap items-start justify-between gap-2'>
        <div>
          <p className='font-medium'>
            {review.subject_kind === 'tenant' ? 'Tenant review' : 'Landlord review'} · {review.subject_label}
            {(review.is_sample === true || review.is_sample === 1) && <span className='ml-2 text-xs text-muted-foreground'>(sample)</span>}
          </p>
          <p className='text-xs text-muted-foreground'>
            {review.reviewer_label} · {review.lease_period} · {shortDate(review.created_at)}
          </p>
        </div>
        <div className='flex flex-wrap gap-1'>
          {showStatus && <StatusBadge status={review.status} label={REVIEW_STATUS_LABELS[review.status]} />}
          {review.dispute_status && <StatusBadge status={review.dispute_status} label={`Dispute ${review.dispute_status}`} />}
        </div>
      </header>
      <dl className='grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2'>
        {ratings.map((r) => (
          <div key={r.key} className='flex items-center justify-between gap-2'>
            <dt className='text-muted-foreground'>{r.label}</dt>
            <dd><StarRating value={review[r.key]} label={r.label} /></dd>
          </div>
        ))}
      </dl>
      {review.body && <p className='whitespace-pre-line text-pretty text-sm leading-relaxed'>{review.body}</p>}
      {showStatus && review.moderation_note && <p className='text-xs text-muted-foreground'>Moderator: {review.moderation_note}</p>}
      {review.response && (review.response.status === 'published' || showStatus) && (
        <blockquote className='border-l-2 border-primary/50 pl-3 text-sm'>
          <p className='text-xs font-semibold uppercase tracking-wide text-muted-foreground'>
            Response{showStatus && review.response.status !== 'published' ? ` · ${REVIEW_STATUS_LABELS[review.response.status] ?? review.response.status}` : ''}
          </p>
          <p className='whitespace-pre-line'>{review.response.body}</p>
        </blockquote>
      )}
      {children}
    </article>
  );
}
