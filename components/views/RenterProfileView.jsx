'use client';

import { Field, FilterTabs, QueryState, Select } from '@/components/admin/primitives';
import RenterProfileCard from '@/components/profile/RenterProfileCard';
import { MyWrittenReviews, ReviewsAboutMe, WriteReviews } from '@/components/reviews/ReviewPanels';
import RenterNav from '@/components/renter/RenterNav';
import RequireSession from '@/components/RequireSession';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useSession } from '@/context/SessionContext';
import { useMyLandlordView, useMyProfileSettings } from '@/hooks/use-applications';
import { refreshDb } from '@/hooks/use-data';
import { PROFILE_VISIBILITY, saveMyProfileSettings } from '@/lib/renter-profile';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'react-toastify';

function SettingsForm({ settings }) {
  const [values, setValues] = useState(settings);
  const [busy, setBusy] = useState(false);
  const set = (key) => (value) => setValues((v) => ({ ...v, [key]: value }));
  async function save(event) {
    event.preventDefault();
    setBusy(true);
    try {
      await saveMyProfileSettings(values);
      await refreshDb();
      toast.success('Profile saved');
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={save} className='flex flex-col gap-4'>
      <Field label='Headline' htmlFor='rp-headline' hint='One line landlords see first.'>
        <Input id='rp-headline' maxLength={120} value={values.headline ?? ''} onChange={(e) => set('headline')(e.target.value)} />
      </Field>
      <Field label='About you as a renter' htmlFor='rp-about' hint='Keep it about renting. Do not include family, religion, health or other personal details.'>
        <Textarea id='rp-about' rows={4} maxLength={1000} value={values.about ?? ''} onChange={(e) => set('about')(e.target.value)} />
      </Field>
      <Field label='Who can see my profile' htmlFor='rp-visibility'>
        <Select id='rp-visibility' value={values.visibility} onChange={(e) => set('visibility')(e.target.value)}>
          {PROFILE_VISIBILITY.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </Select>
      </Field>
      <fieldset className='flex flex-col gap-2 text-sm'>
        <legend className='mb-1 font-medium'>Sections to show</legend>
        {[
          ['show_income_ratio', 'Income-to-rent ratio'],
          ['show_rental_history', 'Rental history (cities and dates only)'],
          ['show_references', 'Reference types'],
        ].map(([key, label]) => (
          <label key={key} className='flex items-center gap-2'>
            <input type='checkbox' className='size-4 accent-primary' checked={values[key]} onChange={(e) => set(key)(e.target.checked)} />
            {label}
          </label>
        ))}
      </fieldset>
      <p className='text-xs text-muted-foreground'>
        Landlords only see your profile when you share it on an application to their property, or when they are your current
        or past landlord. They never see your SSN, date of birth, bank numbers, ID or contact details here.
      </p>
      <div>
        <Button type='submit' disabled={busy}>{busy ? 'Saving…' : 'Save profile'}</Button>
      </div>
    </form>
  );
}

export default function RenterProfileView() {
  const { userId } = useSession();
  const settings = useMyProfileSettings(userId);
  const preview = useMyLandlordView(userId);
  const [tab, setTab] = useState('profile');
  return (
    <RequireSession message='Sign in to see your renter profile'>
      <section className='container m-auto flex min-w-0 max-w-5xl flex-col gap-6 px-4 py-8 sm:px-6 sm:py-10'>
        <RenterNav />
        <header className='flex flex-wrap items-end justify-between gap-3'>
          <div>
            <h1 className='text-balance font-display text-3xl font-bold'>My renter profile</h1>
            <p className='text-muted-foreground'>Built from your applications, tenancies, rent payments and reviews.</p>
          </div>
          <Button asChild variant='outline'>
            <Link href='/applications'>My applications</Link>
          </Button>
        </header>
        <FilterTabs
          label='Profile sections'
          value={tab}
          onChange={setTab}
          options={[
            { value: 'profile', label: 'Profile & preview' },
            { value: 'about', label: 'Reviews about me' },
            { value: 'write', label: 'Review a landlord' },
            { value: 'mine', label: 'Reviews I wrote' },
          ]}
        />
        {tab === 'profile' && (
          <div className='grid gap-8 lg:grid-cols-2'>
            <section aria-labelledby='rp-settings' className='flex flex-col gap-3'>
              <h2 id='rp-settings' className='font-display text-lg font-bold'>Settings</h2>
              <QueryState error={settings.error} isLoading={settings.isLoading}>
                {settings.data && <SettingsForm key={JSON.stringify(settings.data)} settings={settings.data} />}
              </QueryState>
            </section>
            <section aria-labelledby='rp-preview' className='flex flex-col gap-3'>
              <h2 id='rp-preview' className='font-display text-lg font-bold'>What landlords see</h2>
              <QueryState error={preview.error} isLoading={preview.isLoading}>
                {preview.data ? (
                  <RenterProfileCard profile={preview.data} />
                ) : (
                  <p className='text-sm text-muted-foreground'>Submit an application to build your profile.</p>
                )}
              </QueryState>
            </section>
          </div>
        )}
        {tab === 'about' && <ReviewsAboutMe />}
        {tab === 'write' && <WriteReviews kind='landlord' />}
        {tab === 'mine' && <MyWrittenReviews />}
      </section>
    </RequireSession>
  );
}
