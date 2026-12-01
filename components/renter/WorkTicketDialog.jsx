'use client';

import FormDialog from '@/components/admin/FormDialog';
import { Field, Select } from '@/components/admin/primitives';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { DEMO_DATA } from '@/lib/dev';
import { submitRenterWorkOrder } from '@/lib/renter';
import { toast } from 'react-toastify';
import { Wrench } from 'lucide-react';

const PRIORITIES = [
  { value: 'low', label: 'Low — cosmetic, whenever convenient' },
  { value: 'normal', label: 'Normal — needs fixing soon' },
  { value: 'high', label: 'High — affecting daily living' },
  { value: 'urgent', label: 'Urgent — safety risk, leak, no heat or power' },
];

// Live accounts send the ticket (and up to three photos) to /api/automation/maintenance, which runs the
// life-safety check right away and starts AI triage; demo mode keeps the in-browser data path.
async function submitTicket(values) {
  if (DEMO_DATA) return submitRenterWorkOrder(values);
  const form = new FormData();
  for (const key of ['title', 'description', 'priority']) form.set(key, values[key] ?? '');
  for (const key of ['photo_1', 'photo_2', 'photo_3']) {
    if (values[key] && typeof values[key] === 'object' && values[key].size > 0) form.append('photos', values[key]);
  }
  const response = await fetch('/api/automation/maintenance', { method: 'POST', body: form });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error ?? 'Could not submit the ticket');
  if (result.emergency) {
    toast.error(`Safety first: ${result.instructions.join(' ')}`, { autoClose: false });
    return { message: `Emergency ticket #${result.ticket_id} sent. Your property manager is being alerted.` };
  }
  return { message: `Ticket #${result.ticket_id} submitted${result.photos ? ` with ${result.photos} photo(s)` : ''}` };
}

export default function WorkTicketDialog({ unitLabel, variant = 'outline', size = 'lg' }) {
  return (
    <FormDialog
      title='Submit a work ticket'
      description={`Tell management what needs attention${unitLabel ? ` at ${unitLabel}` : ''}. You can follow its progress on this page.`}
      submitLabel='Submit ticket'
      action={submitTicket}
      trigger={
        <Button variant={variant} size={size}>
          <Wrench /> New work ticket
        </Button>
      }
    >
      <Field label='What needs fixing?' htmlFor='ticket-title' className='sm:col-span-2'>
        <Input id='ticket-title' name='title' required maxLength={120} placeholder='Kitchen faucet is leaking' />
      </Field>
      <Field label='How urgent is it?' htmlFor='ticket-priority' className='sm:col-span-2'>
        <Select id='ticket-priority' name='priority' defaultValue='normal'>
          {PRIORITIES.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </Select>
      </Field>
      <Field
        label='Details'
        htmlFor='ticket-description'
        hint='Where it is, when it started, and anything we should know before visiting.'
        className='sm:col-span-2'
      >
        <Textarea id='ticket-description' name='description' rows={4} maxLength={2000} />
      </Field>
      {!DEMO_DATA && (
        <Field label='Photos (optional, up to 3)' htmlFor='ticket-photo-1' hint='JPEG, PNG, WebP or HEIC, 5 MB each. Photos help us send the right technician.' className='sm:col-span-2'>
          <div className='flex flex-col gap-2'>
            {[1, 2, 3].map((n) => (
              <input key={n} id={`ticket-photo-${n}`} type='file' name={`photo_${n}`} accept='image/jpeg,image/png,image/webp,image/heic' className='text-sm' />
            ))}
          </div>
        </Field>
      )}
      <p className='text-sm text-muted-foreground sm:col-span-2'>
        Gas smell, carbon monoxide alarm, fire, sparking or flooding? Get to safety and call 911 (or your gas utility) first.
      </p>
    </FormDialog>
  );
}
