'use client';

import AdminShell from '@/components/admin/AdminShell';
import { PageHeader, money } from '@/components/admin/primitives';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SUGGESTED_FEE_NAMES, FEE_CATEGORIES } from '@/lib/transparency';
import * as transparency from '@/lib/transparency';
import { useManagedFees, useMatchingCatalog, useTransparencyAction } from '@/hooks/use-transparency';
import { useMemo, useState } from 'react';

const EMPTY = {
  name: '',
  category: 'monthly_mandatory',
  amount: '',
  refundable: false,
  refund_policy: '',
  required: true,
  applies_when: '',
};

export default function FeeEditor() {
  const { data: catalog } = useMatchingCatalog();
  const listings = catalog?.properties ?? [];
  const [propertyId, setPropertyId] = useState('');
  const selected = propertyId || listings[0]?.id || '';
  const { data: fees, mutate } = useManagedFees(selected);
  const { run, pending } = useTransparencyAction();
  const [form, setForm] = useState(EMPTY);
  const suggestions = useMemo(() => SUGGESTED_FEE_NAMES[form.category] ?? [], [form.category]);

  return (
    <AdminShell>
      <PageHeader
        title='Listing fees'
        description='Itemize mandatory monthly add-ons and one-time move-in costs. Renters see base rent, total mandatory monthly, and total move-in cash side by side. Application fees and refundability appear before someone applies.'
      />
      <div className='flex flex-col gap-3'>
        <Label htmlFor='fee-property'>Property</Label>
        <select
          id='fee-property'
          className='h-10 rounded-md border border-input bg-background px-3 text-sm'
          value={selected}
          onChange={(e) => {
            setPropertyId(e.target.value);
            setForm(EMPTY);
          }}
        >
          <option value=''>Select a property</option>
          {listings.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>

      {selected && (
        <ul className='flex flex-col gap-2'>
          {(fees ?? []).map((fee) => (
            <li key={fee.id} className='flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/60 p-3 text-sm'>
              <div>
                <p className='font-medium'>
                  {fee.name} · {FEE_CATEGORIES[fee.category]}
                  {!fee.is_active ? ' (inactive)' : ''}
                </p>
                <p className='text-muted-foreground'>
                  {money(fee.amount_cents, { precise: true })}
                  {fee.category !== 'one_time' ? ' / month' : ''}
                  {/application/i.test(fee.name) ? (fee.refundable ? ' · refundable' : ' · not refundable') : ''}
                </p>
              </div>
              <Button
                variant='outline'
                size='sm'
                disabled={pending}
                onClick={async () => {
                  const result = await run(() => transparency.deleteListingFee(fee.id));
                  if (result) mutate();
                }}
              >
                Remove
              </Button>
            </li>
          ))}
          {(fees ?? []).length === 0 && <li className='text-sm text-muted-foreground'>No fees itemized yet.</li>}
        </ul>
      )}

      {selected && (
        <form
          className='grid gap-3 rounded-xl border border-border/70 p-4 md:grid-cols-2'
          onSubmit={async (event) => {
            event.preventDefault();
            const amount_cents = Math.round(Number(form.amount) * 100);
            const result = await run(() =>
              transparency.upsertListingFee({
                property_id: selected,
                name: form.name,
                category: form.category,
                amount_cents,
                refundable: form.refundable,
                refund_policy: form.refund_policy,
                required: form.required,
                applies_when: form.applies_when,
              })
            );
            if (result) {
              setForm(EMPTY);
              mutate();
            }
          }}
        >
          <div className='md:col-span-2 flex flex-col gap-1'>
            <Label htmlFor='fee-name'>Fee name</Label>
            <Input id='fee-name' list='fee-name-suggestions' value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
            <datalist id='fee-name-suggestions'>
              {suggestions.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
          </div>
          <div className='flex flex-col gap-1'>
            <Label htmlFor='fee-category'>Category</Label>
            <select
              id='fee-category'
              className='h-10 rounded-md border border-input bg-background px-3 text-sm'
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
            >
              {Object.entries(FEE_CATEGORIES).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div className='flex flex-col gap-1'>
            <Label htmlFor='fee-amount'>Amount (USD)</Label>
            <Input id='fee-amount' type='number' min='0' step='0.01' value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} required />
          </div>
          <label className='flex items-center gap-2 text-sm'>
            <input type='checkbox' checked={form.refundable} onChange={(e) => setForm({ ...form, refundable: e.target.checked })} />
            Refundable
          </label>
          <label className='flex items-center gap-2 text-sm'>
            <input type='checkbox' checked={form.required} onChange={(e) => setForm({ ...form, required: e.target.checked })} />
            Required
          </label>
          <div className='md:col-span-2 flex flex-col gap-1'>
            <Label htmlFor='fee-policy'>Refund policy or conditions</Label>
            <Input id='fee-policy' value={form.refund_policy} onChange={(e) => setForm({ ...form, refund_policy: e.target.value })} />
          </div>
          <div className='md:col-span-2 flex flex-col gap-1'>
            <Label htmlFor='fee-when'>Applies when (optional, e.g. household has a pet)</Label>
            <Input id='fee-when' value={form.applies_when} onChange={(e) => setForm({ ...form, applies_when: e.target.value })} />
          </div>
          <div className='md:col-span-2'>
            <Button type='submit' disabled={pending}>
              Add fee
            </Button>
          </div>
        </form>
      )}
    </AdminShell>
  );
}
