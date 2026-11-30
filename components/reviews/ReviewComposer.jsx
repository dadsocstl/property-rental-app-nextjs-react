'use client';

import { Field } from '@/components/admin/primitives';
import StarRating from '@/components/reviews/StarRating';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { refreshDb } from '@/hooks/use-data';
import { screenText } from '@/lib/review-screen';
import { LANDLORD_RATINGS, TENANT_RATINGS, updateReview, writeReview } from '@/lib/reviews';
import { useState } from 'react';
import { toast } from 'react-toastify';

/** Writes (or edits) a review for one eligible lease. Text is screened as you type and again by the database. */
export default function ReviewComposer({ lease, existing, onDone }) {
  const kind = existing?.subject_kind ?? lease.subject_kind;
  const ratings = kind === 'tenant' ? TENANT_RATINGS : LANDLORD_RATINGS;
  const [values, setValues] = useState(() => Object.fromEntries(ratings.map((r) => [r.key, existing?.[r.key] ?? 0])));
  const [body, setBody] = useState(existing?.body ?? '');
  const [busy, setBusy] = useState(false);
  const screen = screenText(body);
  const problem = screen.profane
    ? 'Remove profanity or slurs.'
    : screen.protectedCategory
      ? `Remove references to ${screen.protectedCategory.replace(/_/g, ' ')}. Reviews must stick to the tenancy (fair housing).`
      : null;
  const idBase = `review-${existing?.id ?? lease.lease_id}-${kind}`;

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    try {
      if (existing) await updateReview(existing.id, { ratings: values, body });
      else await writeReview({ leaseId: lease.lease_id, subjectKind: kind, subjectId: lease.subject_id, ratings: values, body });
      await refreshDb();
      toast.success('Review sent for moderation');
      onDone?.();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className='flex flex-col gap-3' aria-label={`Review of ${existing?.subject_label ?? lease.subject_label}`}>
      {ratings.map((r) => (
        <StarRating key={r.key} id={`${idBase}-${r.key}`} label={r.label} value={values[r.key]} onChange={(n) => setValues((v) => ({ ...v, [r.key]: n }))} />
      ))}
      <Field
        label='What should others know? (optional)'
        htmlFor={`${idBase}-body`}
        hint='Stick to the tenancy: payments, condition, communication, repairs. No personal traits, family, religion, disability, race, national origin or source of income.'
      >
        <Textarea id={`${idBase}-body`} rows={4} maxLength={2000} value={body} onChange={(e) => setBody(e.target.value)} aria-invalid={Boolean(problem)} aria-describedby={problem ? `${idBase}-problem` : undefined} />
      </Field>
      {problem && (
        <p id={`${idBase}-problem`} role='alert' className='text-sm text-destructive'>
          {problem}
        </p>
      )}
      {!problem && screen.flagged.length > 0 && (
        <p className='text-xs text-muted-foreground'>A moderator will check the wording: {screen.flagged.join(', ')}.</p>
      )}
      <div className='flex gap-2'>
        <Button type='submit' disabled={busy || Boolean(problem) || Object.values(values).some((n) => !n)}>
          {busy ? 'Sending…' : existing ? 'Save changes' : 'Submit review'}
        </Button>
        {onDone && (
          <Button type='button' variant='ghost' onClick={onDone}>
            Cancel
          </Button>
        )}
      </div>
      <p className='text-xs text-muted-foreground'>Reviews are checked by a moderator before anyone else sees them.</p>
    </form>
  );
}
