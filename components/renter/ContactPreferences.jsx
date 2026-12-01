'use client';

import { Button } from '@/components/ui/button';
import { DEMO_DATA } from '@/lib/dev';
import { useEffect, useState } from 'react';
import { toast } from 'react-toastify';

/**
 * Renter's text / voice consent and reminder email preference (TCPA: SMS and automated calls only after an
 * explicit opt-in; STOP by text also works). Hidden in demo mode and for accounts without a tenant record.
 */
export default function ContactPreferences() {
  const [state, setState] = useState(null);
  const [pending, setPending] = useState(false);
  useEffect(() => {
    if (DEMO_DATA) return;
    fetch('/api/automation/consent', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => data?.available && setState({ ...data, sms: Boolean(data.sms_consent_at && !data.sms_opt_out_at), voice: Boolean(data.voice_consent_at), email: !data.email_opt_out_at }))
      .catch(() => {});
  }, []);
  if (!state) return null;
  const save = async () => {
    setPending(true);
    try {
      const response = await fetch('/api/automation/consent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sms: state.sms, voice: state.voice, email_reminders: state.email }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error ?? 'Could not save');
      toast.success('Contact preferences saved');
    } catch (error) {
      toast.error(error.message);
    } finally {
      setPending(false);
    }
  };
  return (
    <section aria-labelledby='contact-preferences-heading' className='mx-auto flex w-full max-w-5xl flex-col gap-3 rounded-xl border border-border/70 bg-card/40 p-5'>
      <h2 id='contact-preferences-heading' className='text-lg font-semibold'>
        How we contact you
      </h2>
      <label className='flex items-start gap-2 text-sm'>
        <input type='checkbox' className='mt-1' checked={state.sms} onChange={(e) => setState({ ...state, sms: e.target.checked })} />
        <span>
          Text messages. <span className='text-muted-foreground'>{state.consent_text}</span>
        </span>
      </label>
      <label className='flex items-start gap-2 text-sm'>
        <input type='checkbox' className='mt-1' checked={state.voice} onChange={(e) => setState({ ...state, voice: e.target.checked })} />
        <span>Automated voice calls for emergencies about my home.</span>
      </label>
      <label className='flex items-start gap-2 text-sm'>
        <input type='checkbox' className='mt-1' checked={state.email} onChange={(e) => setState({ ...state, email: e.target.checked })} />
        <span>Rent reminder emails (safety and legal notices are always sent).</span>
      </label>
      <div>
        <Button size='sm' onClick={save} disabled={pending}>
          Save preferences
        </Button>
      </div>
    </section>
  );
}
