
'use client';

import RentEstimateCard from '@/components/property-data/RentEstimateCard';
import SampleBanner from '@/components/property-data/SampleBanner';
import { Button } from '@/components/ui/button';
import { lookupPropertyData } from '@/lib/property-insights';
import { useState } from 'react';
import { toast } from 'react-toastify';

/**
 * Looks up an address while a landlord is adding a property. Autofills beds, baths, square footage
 * and standardized address fields on the parent form, and shows the rent estimate + tax data.
 */
export default function AddressLookupPanel({ formRef, onAutofill }) {
  const [pending, setPending] = useState(false);
  const [lookup, setLookup] = useState(null);

  const handleLookup = async () => {
    const form = formRef?.current;
    if (!form) return;
    const data = new FormData(form);
    const input = {
      street: String(data.get('location.street') ?? '').trim(),
      city: String(data.get('location.city') ?? '').trim(),
      state: String(data.get('location.state') ?? '').trim(),
      zipcode: String(data.get('location.zipcode') ?? '').trim(),
      type: String(data.get('type') ?? '').trim(),
      beds: data.get('beds') || undefined,
      baths: data.get('baths') || undefined,
      square_feet: data.get('square_feet') || undefined,
    };
    if (!input.street || !input.state || !(input.city || input.zipcode)) {
      toast.error('Enter a street address and a state, plus a city or ZIP Code, first.');
      return;
    }
    setPending(true);
    try {
      const result = await lookupPropertyData(input);
      setLookup(result);
      const address = result.address ?? {};
      const facts = result.facts ?? {};
      const fields = {
        'location.street': address.street,
        'location.city': address.city,
        'location.state': address.state,
        'location.zipcode': address.zipcode,
        beds: facts.beds,
        baths: facts.baths,
        square_feet: facts.squareFeet,
      };
      for (const [name, value] of Object.entries(fields)) {
        if (value == null || value === '') continue;
        const field = form.elements.namedItem(name);
        if (field && 'value' in field) field.value = value;
      }
      if (result.rentEstimate?.rent != null && form.elements.namedItem('rates.monthly') && !form.elements.namedItem('rates.monthly').value) {
        form.elements.namedItem('rates.monthly').value = String(Math.round(Number(result.rentEstimate.rent)));
      }
      onAutofill?.(result);
      if (result.isSample) {
        toast.info('Filled in from labeled demo sample data — not a live API response.');
      } else if (result.facts) {
        toast.success('Address standardized and property facts filled in.');
      } else {
        toast.info('Lookup finished. See the notes below for any providers that are not configured.');
      }
    } catch (error) {
      toast.error(error.message || 'Could not look up this address');
    } finally {
      setPending(false);
    }
  };

  return (
    <div className='mb-4'>
      <div className='flex flex-wrap items-center gap-3'>
        <Button type='button' variant='outline' onClick={handleLookup} disabled={pending}>
          {pending ? 'Looking up…' : 'Standardize address and look up facts'}
        </Button>
        <p className='text-sm text-muted-foreground'>
          Fills beds, baths, square footage and tax data from public records, and shows a rent estimate with
          local comps. Cached results are reused so the same property is not billed twice.
        </p>
      </div>
      {lookup?.isSample && <SampleBanner className='mt-3' />}
      <RentEstimateCard lookup={lookup} />
    </div>
  );
}
