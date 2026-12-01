'use client';

import { useState } from 'react';

const fields = [
  ['listing_price', 'Listing / purchase price ($)', 'listing_price_cents'],
  ['current_assessed_value', 'Current assessed value ($)', 'current_assessed_value_cents'],
  ['current_annual_tax', 'Current annual tax bill ($)', 'current_annual_tax_cents'],
  ['levy_rate_per_100', 'Official total levy per $100 (optional override)', 'levy_rate_per_100', 'raw'],
  ['insurance_quote_annual', 'Insurance quote, annual ($)', 'insurance_quote_annual_cents'],
  ['roof_year', 'Roof year', 'roof_year', 'raw'],
  ['roof_replacement_cost', 'Roof replacement cost ($)', 'roof_replacement_cost_cents'],
  ['electric_monthly', 'Electricity monthly ($)', 'electric_monthly_override_cents'],
  ['gas_monthly', 'Gas monthly ($)', 'gas_monthly_override_cents'],
  ['water_monthly', 'Water monthly ($)', 'water_monthly_override_cents'],
  ['trash_monthly', 'Trash monthly ($)', 'trash_monthly_override_cents'],
  ['hoa_dues_monthly', 'HOA dues monthly ($)', 'hoa_dues_monthly_cents'],
  ['hoa_special_assessment', 'HOA special assessment total ($)', 'hoa_special_assessment_cents'],
];

function fromCents(cents) {
  return cents == null ? '' : String(cents / 100);
}

function amount(value) {
  return value === '' ? null : value;
}

export default function CostInputsForm({ propertyId, initial, onSaved }) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState(null);
  const [form, setForm] = useState({});

  const value = (name, centsKey, mode) => {
    if (form[name] != null) return form[name];
    if (!initial) return '';
    if (mode === 'raw') return initial[centsKey] ?? '';
    return fromCents(initial[centsKey]);
  };

  async function onSubmit(event) {
    event.preventDefault();
    setStatus('Saving…');
    const body = {
      property_id: propertyId,
      listing_price: amount(form.listing_price ?? fromCents(initial?.listing_price_cents)),
      current_assessed_value: amount(form.current_assessed_value ?? fromCents(initial?.current_assessed_value_cents)),
      current_annual_tax: amount(form.current_annual_tax ?? fromCents(initial?.current_annual_tax_cents)),
      current_tax_year: initial?.current_tax_year,
      levy_rate_per_100: form.levy_rate_per_100 ?? initial?.levy_rate_per_100,
      levy_rate_source_note: form.levy_rate_source_note ?? initial?.levy_rate_source_note,
      county_name: form.county_name ?? initial?.county_name,
      county_fips: form.county_fips ?? initial?.county_fips,
      latitude: initial?.latitude,
      longitude: initial?.longitude,
      census_tract: initial?.census_tract,
      insurance_quote_annual: amount(form.insurance_quote_annual ?? fromCents(initial?.insurance_quote_annual_cents)),
      insurance_quote_issuer: form.insurance_quote_issuer ?? initial?.insurance_quote_issuer,
      insurance_quote_as_of: form.insurance_quote_as_of ?? initial?.insurance_quote_as_of,
      roof_year: form.roof_year ?? initial?.roof_year,
      roof_type: form.roof_type ?? initial?.roof_type,
      roof_replacement_cost: amount(form.roof_replacement_cost ?? fromCents(initial?.roof_replacement_cost_cents)),
      electric_monthly: amount(form.electric_monthly ?? fromCents(initial?.electric_monthly_override_cents)),
      gas_monthly: amount(form.gas_monthly ?? fromCents(initial?.gas_monthly_override_cents)),
      water_monthly: amount(form.water_monthly ?? fromCents(initial?.water_monthly_override_cents)),
      trash_monthly: amount(form.trash_monthly ?? fromCents(initial?.trash_monthly_override_cents)),
      utilities_override_note: form.utilities_override_note ?? initial?.utilities_override_note,
      hoa_name: form.hoa_name ?? initial?.hoa_name,
      hoa_dues_monthly: amount(form.hoa_dues_monthly ?? fromCents(initial?.hoa_dues_monthly_cents)),
      hoa_special_assessment: amount(form.hoa_special_assessment ?? fromCents(initial?.hoa_special_assessment_cents)),
      hoa_special_assessment_start: form.hoa_special_assessment_start ?? initial?.hoa_special_assessment_start,
      hoa_special_assessment_end: form.hoa_special_assessment_end ?? initial?.hoa_special_assessment_end,
      hoa_rental_cap: form.hoa_rental_cap ?? initial?.hoa_rental_cap,
      hoa_notes: form.hoa_notes ?? initial?.hoa_notes,
    };
    const res = await fetch('/api/costmap/inputs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const json = await res.json();
    if (!res.ok) {
      setStatus(json.error || 'Could not save.');
      return;
    }
    setStatus('Saved.');
    onSaved?.(json.data);
  }

  return (
    <div className='mt-6 border-t border-border pt-4'>
      <button type='button' className='text-sm font-semibold underline underline-offset-2' onClick={() => setOpen((v) => !v)}>
        {open ? 'Hide' : 'Edit'} tax, insurance, utility and HOA figures
      </button>
      {open ? (
        <form onSubmit={onSubmit} className='mt-4 grid gap-3 sm:grid-cols-2'>
          {fields.map(([name, label, centsKey, mode]) => (
            <label key={name} className='text-sm'>
              {label}
              <input
                className='mt-1 w-full rounded-md border border-input bg-background px-2 py-1'
                value={value(name, centsKey, mode)}
                onChange={(e) => setForm((current) => ({ ...current, [name]: e.target.value }))}
              />
            </label>
          ))}
          <label className='text-sm sm:col-span-2'>
            HOA rental cap / restrictions
            <textarea
              className='mt-1 w-full rounded-md border border-input bg-background px-2 py-1'
              rows={3}
              value={form.hoa_rental_cap ?? initial?.hoa_rental_cap ?? ''}
              onChange={(e) => setForm((current) => ({ ...current, hoa_rental_cap: e.target.value }))}
            />
          </label>
          <label className='text-sm'>
            Special assessment start
            <input type='date' className='mt-1 w-full rounded-md border border-input bg-background px-2 py-1'
              value={form.hoa_special_assessment_start ?? initial?.hoa_special_assessment_start ?? ''}
              onChange={(e) => setForm((current) => ({ ...current, hoa_special_assessment_start: e.target.value }))} />
          </label>
          <label className='text-sm'>
            Special assessment end
            <input type='date' className='mt-1 w-full rounded-md border border-input bg-background px-2 py-1'
              value={form.hoa_special_assessment_end ?? initial?.hoa_special_assessment_end ?? ''}
              onChange={(e) => setForm((current) => ({ ...current, hoa_special_assessment_end: e.target.value }))} />
          </label>
          <div className='sm:col-span-2 flex items-center gap-3'>
            <button type='submit' className='rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground'>Save figures</button>
            {status ? <p className='text-sm text-muted-foreground'>{status}</p> : null}
          </div>
        </form>
      ) : null}
    </div>
  );
}
