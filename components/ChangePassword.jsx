'use client';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { updatePassword } from '@/lib/auth-client';
import { useEffect, useState } from 'react';

/** Live accounts only: set a new password (also where a password-reset link lands, /profile?reset=1). */
export default function ChangePassword() {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('reset') === '1') setOpen(true);
  }, []);

  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const password = new FormData(form).get('password');
    setPending(true);
    setError('');
    setMessage('');
    try {
      await updatePassword(password);
      form.reset();
      setMessage('Password updated.');
      setOpen(false);
    } catch (err) {
      setError(err.message);
    } finally {
      setPending(false);
    }
  }

  if (!open) {
    return (
      <div className='flex flex-col gap-2'>
        {message && <p role='status' className='text-sm text-primary'>{message}</p>}
        <Button type='button' variant='ghost' className='self-start px-0' onClick={() => setOpen(true)}>
          Change password
        </Button>
      </div>
    );
  }
  return (
    <form onSubmit={submit} className='flex flex-col gap-2'>
      <Label htmlFor='new-password'>New password</Label>
      <Input id='new-password' name='password' type='password' minLength={8} required autoComplete='new-password' />
      {error && <p role='alert' className='text-sm text-destructive'>{error}</p>}
      <div className='flex gap-2'>
        <Button type='submit' disabled={pending}>{pending ? 'Saving…' : 'Save password'}</Button>
        <Button type='button' variant='outline' onClick={() => setOpen(false)}>Cancel</Button>
      </div>
    </form>
  );
}
