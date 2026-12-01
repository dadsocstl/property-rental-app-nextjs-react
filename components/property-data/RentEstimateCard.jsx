import SampleBanner from '@/components/property-data/SampleBanner';
import StatusNote from '@/components/property-data/StatusNote';

function money(value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return `$${Math.round(n).toLocaleString()}`;
}

export default function RentEstimateCard({ lookup }) {
  if (!lookup) return null;
  const estimate = lookup.rentEstimate;
  const fmr = lookup.hud?.fmr;
  const tax = lookup.tax;
  const showSample = lookup.isSample;

  return (
    <div className='mt-6 space-y-4 rounded-md border bg-card p-4'>
      <h3 className='text-lg font-bold'>Rent estimate and local comps</h3>
      {showSample && <SampleBanner />}
      <StatusNote state={lookup.providers?.rentcast_rent} />
      {!lookup.configured?.rentcast && lookup.providers?.rentcast_rent === 'not_configured' && (
        <p className='text-sm text-muted-foreground'>
          RentCast is not configured, so no live rent estimate is shown. Set <code>RENTCAST_API_KEY</code> on the
          server to enable this.
        </p>
      )}
      {estimate?.rent != null && (
        <div>
          <p className='text-sm text-muted-foreground'>Estimated long-term rent</p>
          <p className='text-3xl font-bold text-primary'>{money(estimate.rent)}<span className='text-base font-medium text-muted-foreground'>/mo</span></p>
          {(estimate.rentLow != null || estimate.rentHigh != null) && (
            <p className='text-sm text-muted-foreground'>
              Range {money(estimate.rentLow) ?? '—'} – {money(estimate.rentHigh) ?? '—'}
            </p>
          )}
        </div>
      )}
      {fmr?.status === 'ok' && fmr.fmrForBeds != null && (
        <p className='text-sm text-muted-foreground'>
          HUD Fair Market Rent{fmr.bedroomLabel ? ` (${fmr.bedroomLabel})` : ''}: {money(fmr.fmrForBeds)}/mo
          {fmr.year && fmr.year !== 'sample' ? ` · ${fmr.year}` : ''}
          {fmr.metroName ? ` · ${fmr.metroName}` : ''}
        </p>
      )}
      {fmr && fmr.status !== 'ok' && <StatusNote state={fmr.status} />}
      {tax?.assessment && (
        <div className='text-sm text-muted-foreground'>
          <p className='font-medium text-foreground'>Tax data</p>
          {tax.assessment.value != null && (
            <p>
              Assessed value{tax.assessment.year ? ` (${tax.assessment.year})` : ''}: {money(tax.assessment.value) ?? '—'}
            </p>
          )}
          {tax.propertyTax?.total != null && (
            <p>
              Property tax{tax.propertyTax.year ? ` (${tax.propertyTax.year})` : ''}: {money(tax.propertyTax.total) ?? '—'}
            </p>
          )}
        </div>
      )}
      {Array.isArray(estimate?.comps) && estimate.comps.length > 0 && (
        <div>
          <p className='mb-2 text-sm font-medium'>Nearby comps</p>
          <ul className='space-y-2 text-sm'>
            {estimate.comps.map((comp, index) => (
              <li key={`${comp.address}-${index}`} className='flex justify-between gap-3 border-b border-border pb-2 last:border-0'>
                <span>
                  {comp.address || 'Comparable'}
                  {(comp.beds != null || comp.squareFeet != null) && (
                    <span className='block text-muted-foreground'>
                      {[comp.beds != null ? `${comp.beds} bd` : null, comp.baths != null ? `${comp.baths} ba` : null, comp.squareFeet != null ? `${Number(comp.squareFeet).toLocaleString()} sqft` : null]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  )}
                </span>
                <span className='font-medium'>{money(comp.rent) ?? '—'}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
