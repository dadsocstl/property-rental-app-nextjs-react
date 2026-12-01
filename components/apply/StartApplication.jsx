'use client';

import { Field, Select, money } from '@/components/admin/primitives';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useSession } from '@/context/SessionContext';
import { useApplyableUnits } from '@/hooks/use-apply';
import { refreshDb } from '@/hooks/use-data';
import { startApplication } from '@/lib/applications';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'react-toastify';

/** Picks the unit and creates (or resumes) a draft, then opens the step-by-step application. */
export default function StartApplication({ propertyId, initialUnitId }) {
  const router = useRouter();
  const { session } = useSession();
  const { data: units, isLoading, error } = useApplyableUnits(propertyId);
  const [values, setValues] = useState({ unitId: initialUnitId ?? '', firstName: '', lastName: '', email: session?.user?.email ?? '' });
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setValues((v) => ({ ...v, [key]: e.target.value }));

  async function start(event) {
    event.preventDefault();
    setBusy(true);
    try {
      const { applicationId, resumed } = await startApplication(values);
      await refreshDb();
      if (resumed) toast.info('You already started this application. Picking up where you left off.');
      router.push(`/applications/${applicationId}`);
    } catch (e) {
      toast.error(e.message);
      setBusy(false);
    }
  }

  if (error) return <p role='alert' className='text-destructive'>Could not load units: {error.message}</p>;
  if (isLoading) return <p role='status' className='text-muted-foreground'>Loading available units…</p>;
  if (!units?.length) {
    return (
      <p className='text-muted-foreground'>
        No units at this property are open for applications right now.{' '}
        <Link href='/properties' className='font-medium text-primary hover:underline'>
          Browse other properties
        </Link>
      </p>
    );
  }
  return (
    <form onSubmit={start} className='flex flex-col gap-4 rounded-xl border border-border/70 bg-card/40 p-5'>
      <p className='text-sm text-muted-foreground'>
        Your answers save as a draft after each step, so you can finish later from <Link href='/applications' className='text-primary hover:underline'>My applications</Link>.
      </p>
      <Field label='Unit' htmlFor='start-unit'>
        <Select id='start-unit' value={values.unitId} onChange={set('unitId')} required>
          <option value=''>Choose a unit…</option>
          {units.map((u) => (
            <option key={u.id} value={u.id}>
              {u.property_name} · {u.name} · {money(u.market_rent_cents)}/mo
            </option>
          ))}
        </Select>
      </Field>
      <div className='grid gap-4 sm:grid-cols-2'>
        <Field label='First name' htmlFor='start-first'>
          <Input id='start-first' value={values.firstName} onChange={set('firstName')} autoComplete='given-name' required />
        </Field>
        <Field label='Last name' htmlFor='start-last'>
          <Input id='start-last' value={values.lastName} onChange={set('lastName')} autoComplete='family-name' required />
        </Field>
      </div>
      <Field label='Email' htmlFor='start-email'>
        <Input id='start-email' type='email' value={values.email} onChange={set('email')} autoComplete='email' required />
      </Field>
      <div>
        <Button type='submit' disabled={busy}>
          {busy ? 'Starting…' : 'Start application'}
        </Button>
      </div>
    </form>
  );
}
