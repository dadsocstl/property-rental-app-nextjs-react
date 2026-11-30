'use client';

import { cn } from '@/lib/utils';
import { Star } from 'lucide-react';

/** Read-only stars, or a 1–5 radio group when `onChange` is given (keyboard accessible). */
export default function StarRating({ value, onChange, label, id }) {
  const n = Math.round(Number(value) || 0);
  if (!onChange) {
    return (
      <span className='inline-flex items-center gap-0.5' role='img' aria-label={`${label ? `${label}: ` : ''}${value ?? 'no'} out of 5`}>
        {[1, 2, 3, 4, 5].map((i) => (
          <Star key={i} aria-hidden='true' className={cn('size-3.5', i <= n ? 'fill-primary text-primary' : 'text-muted-foreground/40')} />
        ))}
      </span>
    );
  }
  return (
    <fieldset className='flex flex-wrap items-center justify-between gap-2'>
      <legend className='sr-only'>{label}</legend>
      <span aria-hidden='true' className='text-sm'>{label}</span>
      <div className='flex gap-1'>
        {[1, 2, 3, 4, 5].map((i) => (
          <label key={i} className='cursor-pointer rounded focus-within:ring-2 focus-within:ring-ring'>
            <input type='radio' name={id} value={i} checked={n === i} onChange={() => onChange(i)} className='sr-only' required />
            <span className='sr-only'>{i} star{i > 1 ? 's' : ''}</span>
            <Star aria-hidden='true' className={cn('size-5', i <= n ? 'fill-primary text-primary' : 'text-muted-foreground/50')} />
          </label>
        ))}
      </div>
    </fieldset>
  );
}
