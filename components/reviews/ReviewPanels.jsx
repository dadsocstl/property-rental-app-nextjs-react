'use client';

import { Field, QueryState, Select, StatusBadge, shortDate } from '@/components/admin/primitives';
import ReviewCard from '@/components/reviews/ReviewCard';
import ReviewComposer from '@/components/reviews/ReviewComposer';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { useSession } from '@/context/SessionContext';
import { useModerationQueue, useMyWrittenReviews, useReviewableLeases, useReviewsAboutMe } from '@/hooks/use-applications';
import { refreshDb } from '@/hooks/use-data';
import {
  DISPUTE_REASONS,
  MIN_LEASE_DAYS,
  deleteReview,
  disputeReview,
  moderateResponse,
  moderateReview,
  resolveDispute,
  respondToReview,
} from '@/lib/reviews';
import { useState } from 'react';
import { toast } from 'react-toastify';

async function act(work, message) {
  try {
    await work();
    await refreshDb();
    if (message) toast.success(message);
    return true;
  } catch (e) {
    toast.error(e.message);
    return false;
  }
}

const Empty = ({ children }) => <p className='rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground'>{children}</p>;

/** Leases the user can review now (kind = 'tenant' for landlords, 'landlord' for renters). */
export function WriteReviews({ kind }) {
  const { userId } = useSession();
  const { data, error, isLoading } = useReviewableLeases(userId);
  const [openId, setOpenId] = useState(null);
  const leases = (data ?? []).filter((l) => !kind || l.subject_kind === kind);
  return (
    <QueryState error={error} isLoading={isLoading}>
      {leases.length === 0 ? (
        <Empty>
          Nothing to review yet. You can review {kind === 'landlord' ? 'a landlord' : 'a tenant'} after a lease ends or once it has
          been active for {MIN_LEASE_DAYS} days.
        </Empty>
      ) : (
        <ul className='flex flex-col gap-3'>
          {leases.map((l) => {
            const key = `${l.lease_id}-${l.subject_kind}`;
            return (
              <li key={key} className='flex flex-col gap-3 rounded-xl border border-border/70 bg-card/40 p-4'>
                <div className='flex flex-wrap items-center justify-between gap-2'>
                  <div>
                    <p className='font-medium'>{l.subject_label}</p>
                    <p className='text-xs text-muted-foreground'>
                      {l.property_name} · {l.lease_period}
                    </p>
                  </div>
                  {l.already_reviewed ? (
                    <StatusBadge status='completed' label='Reviewed' />
                  ) : (
                    openId !== key && (
                      <Button size='sm' onClick={() => setOpenId(key)}>
                        Write a review
                      </Button>
                    )
                  )}
                </div>
                {openId === key && <ReviewComposer lease={l} onDone={() => setOpenId(null)} />}
              </li>
            );
          })}
        </ul>
      )}
    </QueryState>
  );
}

function RespondForm({ review }) {
  const [body, setBody] = useState(review.response?.body ?? '');
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <Button size='sm' variant='outline' onClick={() => setOpen(true)}>
        {review.response ? 'Edit response' : 'Respond publicly'}
      </Button>
    );
  }
  return (
    <form
      className='flex flex-col gap-2'
      onSubmit={async (e) => {
        e.preventDefault();
        if (await act(() => respondToReview(review.id, body), 'Response sent for moderation')) setOpen(false);
      }}
    >
      <Field label='Your response' htmlFor={`respond-${review.id}`} hint='Shown under the review after moderation. Keep it factual.'>
        <Textarea id={`respond-${review.id}`} rows={3} maxLength={1000} value={body} onChange={(e) => setBody(e.target.value)} required />
      </Field>
      <div className='flex gap-2'>
        <Button size='sm' type='submit'>Send</Button>
        <Button size='sm' type='button' variant='ghost' onClick={() => setOpen(false)}>Cancel</Button>
      </div>
    </form>
  );
}

function DisputeForm({ review }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('inaccurate');
  const [details, setDetails] = useState('');
  const openDispute = (review.disputes ?? []).find((d) => d.status === 'open');
  if (openDispute) return <p className='text-xs text-muted-foreground'>Dispute open · a moderator will decide by {shortDate(openDispute.respond_by)}.</p>;
  if (!open) {
    return (
      <Button size='sm' variant='ghost' onClick={() => setOpen(true)}>
        Dispute this review
      </Button>
    );
  }
  return (
    <form
      className='flex flex-col gap-2'
      onSubmit={async (e) => {
        e.preventDefault();
        if (await act(() => disputeReview(review.id, reason, details), 'Dispute opened')) setOpen(false);
      }}
    >
      <Field label='Reason' htmlFor={`dispute-reason-${review.id}`}>
        <Select id={`dispute-reason-${review.id}`} value={reason} onChange={(e) => setReason(e.target.value)}>
          {DISPUTE_REASONS.map((r) => (
            <option key={r.value} value={r.value}>{r.label}</option>
          ))}
        </Select>
      </Field>
      <Field label='Details' htmlFor={`dispute-details-${review.id}`}>
        <Textarea id={`dispute-details-${review.id}`} rows={3} maxLength={2000} value={details} onChange={(e) => setDetails(e.target.value)} />
      </Field>
      <div className='flex gap-2'>
        <Button size='sm' type='submit'>Open dispute</Button>
        <Button size='sm' type='button' variant='ghost' onClick={() => setOpen(false)}>Cancel</Button>
      </div>
    </form>
  );
}

/** Published reviews about the signed-in user, with respond and dispute. */
export function ReviewsAboutMe() {
  const { userId } = useSession();
  const { data, error, isLoading } = useReviewsAboutMe(userId);
  return (
    <QueryState error={error} isLoading={isLoading}>
      {data?.length === 0 ? (
        <Empty>No published reviews about you yet.</Empty>
      ) : (
        <div className='flex flex-col gap-3'>
          {(data ?? []).map((r) => (
            <ReviewCard key={r.id} review={r} showStatus>
              <div className='flex flex-wrap items-start gap-2'>
                <RespondForm review={r} />
                <DisputeForm review={r} />
              </div>
              {(r.disputes ?? []).filter((d) => d.status !== 'open').map((d) => (
                <p key={d.id} className='text-xs text-muted-foreground'>
                  Dispute {d.status}: {d.resolution_note}
                </p>
              ))}
            </ReviewCard>
          ))}
        </div>
      )}
    </QueryState>
  );
}

/** Reviews the signed-in user wrote, any status, with edit and delete. */
export function MyWrittenReviews() {
  const { userId } = useSession();
  const { data, error, isLoading } = useMyWrittenReviews(userId);
  const [editing, setEditing] = useState(null);
  return (
    <QueryState error={error} isLoading={isLoading}>
      {data?.length === 0 ? (
        <Empty>You have not written any reviews.</Empty>
      ) : (
        <div className='flex flex-col gap-3'>
          {(data ?? []).map((r) => (
            <ReviewCard key={r.id} review={r} showStatus>
              {editing === r.id ? (
                <ReviewComposer existing={r} lease={{ lease_id: r.lease_id }} onDone={() => setEditing(null)} />
              ) : (
                <div className='flex gap-2'>
                  {r.status !== 'removed' && (
                    <Button size='sm' variant='outline' onClick={() => setEditing(r.id)}>Edit</Button>
                  )}
                  <Button size='sm' variant='ghost' className='text-destructive' onClick={() => window.confirm('Delete this review?') && act(() => deleteReview(r.id), 'Review deleted')}>
                    Delete
                  </Button>
                </div>
              )}
            </ReviewCard>
          ))}
        </div>
      )}
    </QueryState>
  );
}

function Decide({ onDecide, options, noteRequired }) {
  const [note, setNote] = useState('');
  return (
    <div className='flex flex-col gap-2'>
      <Textarea aria-label='Moderator note' placeholder={noteRequired ? 'Note (required, shown to both sides)' : 'Note (required to reject)'} rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
      <div className='flex flex-wrap gap-2'>
        {options.map(([value, label, variant]) => (
          <Button key={value} size='sm' variant={variant} onClick={() => onDecide(value, note)}>
            {label}
          </Button>
        ))}
      </div>
    </div>
  );
}

/** Platform moderators: pending reviews and responses, and open disputes. */
export function ModerationQueue() {
  const { data, error, isLoading } = useModerationQueue(true);
  return (
    <QueryState error={error} isLoading={isLoading}>
      <div className='flex flex-col gap-6'>
        <section aria-labelledby='mod-reviews' className='flex flex-col gap-3'>
          <h3 id='mod-reviews' className='font-display text-base font-bold'>Pending reviews ({data?.reviews.length ?? 0})</h3>
          {data?.reviews.length === 0 && <Empty>Nothing waiting.</Empty>}
          {(data?.reviews ?? []).map((r) => (
            <ReviewCard key={r.id} review={r} showStatus>
              {r.flagged_terms?.length > 0 && <p className='text-sm text-primary'>Flagged wording: {r.flagged_terms.join(', ')}</p>}
              <Decide
                options={[['published', 'Publish', 'default'], ['rejected', 'Reject', 'outline'], ['removed', 'Remove', 'ghost']]}
                onDecide={(status, note) => act(() => moderateReview(r.id, status, note), 'Review updated')}
              />
            </ReviewCard>
          ))}
        </section>
        <section aria-labelledby='mod-responses' className='flex flex-col gap-3'>
          <h3 id='mod-responses' className='font-display text-base font-bold'>Pending responses ({data?.responses.length ?? 0})</h3>
          {data?.responses.length === 0 && <Empty>Nothing waiting.</Empty>}
          {(data?.responses ?? []).map((r) => (
            <div key={r.id} className='flex flex-col gap-2 rounded-xl border border-border/70 bg-card/40 p-4'>
              <p className='whitespace-pre-line text-sm'>{r.body}</p>
              <Decide
                options={[['published', 'Publish', 'default'], ['rejected', 'Reject', 'outline']]}
                onDecide={(status, note) => act(() => moderateResponse(r.id, status, note), 'Response updated')}
              />
            </div>
          ))}
        </section>
        <section aria-labelledby='mod-disputes' className='flex flex-col gap-3'>
          <h3 id='mod-disputes' className='font-display text-base font-bold'>Open disputes ({data?.disputes.length ?? 0})</h3>
          {data?.disputes.length === 0 && <Empty>No open disputes.</Empty>}
          {(data?.disputes ?? []).map((d) => (
            <div key={d.id} className='flex flex-col gap-2 rounded-xl border border-border/70 bg-card/40 p-4 text-sm'>
              <p>
                <span className='font-medium'>{d.subject_kind === 'tenant' ? 'Tenant' : 'Landlord'} review of {d.subject_label}</span>{' '}
                <span className='text-muted-foreground'>by {d.reviewer_label} · decide by {shortDate(d.respond_by)}</span>
              </p>
              <p className='rounded-lg bg-muted p-2'>{d.review_body ?? '(ratings only)'}</p>
              <p>
                Reason: <strong>{DISPUTE_REASONS.find((r) => r.value === d.reason)?.label ?? d.reason}</strong>
                {d.details ? ` · ${d.details}` : ''}
              </p>
              <Decide
                noteRequired
                options={[['upheld', 'Uphold (remove review)', 'default'], ['rejected', 'Reject dispute', 'outline']]}
                onDecide={(status, note) => act(() => resolveDispute(d.id, status, note), 'Dispute resolved')}
              />
            </div>
          ))}
        </section>
      </div>
    </QueryState>
  );
}
