'use client';

import { useEffect, useState } from 'react';

function locationOf(property) {
  if (property?.location) return property.location;
  return {
    street: property?.street ?? '',
    city: property?.city ?? '',
    state: property?.state ?? '',
    zipcode: property?.zipcode ?? '',
  };
}

function pick(feature, keys) {
  for (const key of keys) {
    if (feature?.[key] != null && feature[key] !== '') return String(feature[key]);
  }
  return null;
}

function formatDistance(meters) {
  if (meters == null || Number.isNaN(Number(meters))) return null;
  const miles = Number(meters) / 1609.344;
  if (miles < 0.1) return `${Math.round(Number(meters) * 3.28084)} ft`;
  return `${miles.toFixed(2)} mi`;
}

function SourceLine({ sources, fallback, asOf }) {
  const list = (sources ?? []).filter(Boolean);
  if (!list.length && !fallback) return null;
  return (
    <p className='mt-2 text-xs text-muted-foreground'>
      Source{list.length > 1 ? 's' : ''}:{' '}
      {list.length
        ? list.map((source, index) => (
            <span key={source.id || source.url || index}>
              {index > 0 ? ' · ' : ''}
              {source.url ? (
                <a href={source.url} className='underline underline-offset-2' target='_blank' rel='noreferrer'>
                  {source.name}
                </a>
              ) : (
                source.name
              )}
              {source.as_of ? ` (${source.as_of})` : ''}
            </span>
          ))
        : fallback}
      {!list.length && asOf ? ` (${asOf})` : ''}
    </p>
  );
}

function permitTitle(feature) {
  return feature?.title || pick(feature, ['PERMITNUM', 'PERMIT_NO', 'PermitNumber', 'PERMIT', 'ProjectType', 'NAME', 'Name']) || 'Permit';
}

/** Live building permits (½ mile) and zoning for a listing or property page. Works without API keys. */
export default function PermitActivityCard({ property }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const location = locationOf(property);

  useEffect(() => {
    let cancelled = false;
    if (!location.street && !location.city && !location.zipcode) return undefined;
    const params = new URLSearchParams();
    if (location.street) params.set('street', location.street);
    if (location.city) params.set('city', location.city);
    if (location.state) params.set('state', location.state);
    if (location.zipcode) params.set('zipcode', location.zipcode);
    fetch(`/api/permits/lookup?${params}`, { cache: 'no-store' })
      .then(async (res) => {
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.error || 'Permit and zoning records are not available.');
        return json;
      })
      .then((result) => {
        if (!cancelled) setData(result);
      })
      .catch((err) => {
        if (!cancelled) setError(err.message || 'Permit and zoning records are not available.');
      });
    return () => {
      cancelled = true;
    };
  }, [location.street, location.city, location.state, location.zipcode]);

  if (!location.street && !location.city && !location.zipcode) return null;

  const permits = data?.permits;
  const zoning = data?.zoning;
  const features = (permits?.features ?? []).slice(0, 12);
  const fetched = data?.fetched_at ? String(data.fetched_at).slice(0, 10) : null;

  return (
    <div className='bg-card mt-6 rounded-lg p-6 shadow-md'>
      <h3 className='mb-2 text-lg font-bold'>Permits and zoning</h3>
      <p className='mb-4 text-sm text-muted-foreground'>
        Building permits and zoning activity within a half mile of this address, from official public GIS feeds. Every
        figure shows its source and date, or says “not available.”
      </p>

      {error && <p className='text-sm text-muted-foreground'>{error}</p>}
      {!error && !data && <p className='text-sm text-muted-foreground'>Looking up official permit and zoning records…</p>}

      {data && (
        <div className='flex flex-col gap-5'>
          <div>
            <h4 className='text-sm font-semibold'>Zoning</h4>
            {zoning?.district ? (
              <p className='mt-1 text-sm'>
                At this address: <span className='font-medium'>{zoning.district}</span>
              </p>
            ) : zoning?.available ? (
              <p className='mt-1 text-sm text-muted-foreground'>
                No zoning district or overlay is mapped at this exact address in the official feed. Nearby zoning activity within a
                half mile is listed when present. The City of St. Louis “Zoning Districts” layer currently publishes overlay
                districts, not a citywide base-zoning map.
              </p>
            ) : (
              <p className='mt-1 text-sm text-muted-foreground'>
                {zoning?.failures?.[0]?.reason || 'Zoning is not available for this address.'}
              </p>
            )}
            <SourceLine sources={[...(zoning?.at_point_sources ?? []), ...(zoning?.sources ?? [])]} asOf={fetched} />
          </div>

          <div>
            <h4 className='text-sm font-semibold'>Building permits (½ mile)</h4>
            {permits?.available && features.length > 0 ? (
              <ul className='mt-2 divide-y divide-border/70'>
                {features.map((feature, index) => {
                  const status = feature.status || pick(feature, ['STATUS', 'Status']);
                  const type = feature.kind || pick(feature, ['ProjectType', 'TYPE', 'PermitType', 'MainStrucType', 'DESCRIPTION', 'Description', 'DESC']);
                  const address = feature.address || pick(feature, ['OrigAddress', 'ADDRESS', 'Address']);
                  const issued = feature.issued || pick(feature, ['ISSUE_DATE', 'IssueDate', 'ISSUED', 'AppDate']);
                  const distance = formatDistance(feature.meters);
                  return (
                    <li key={`${permitTitle(feature)}-${index}`} className='py-2 text-sm'>
                      <p className='font-medium'>{permitTitle(feature)}</p>
                      <p className='text-muted-foreground'>
                        {[type, status, address, issued, distance].filter(Boolean).join(' · ')}
                      </p>
                    </li>
                  );
                })}
              </ul>
            ) : permits?.available ? (
              <p className='mt-1 text-sm text-muted-foreground'>No building permits were found within a half mile.</p>
            ) : (
              <p className='mt-1 text-sm text-muted-foreground'>Building permits are not available for this address.</p>
            )}
            {(permits?.failures ?? []).map((failure) => (
              <p key={failure.id || failure.name} className='mt-2 text-sm text-muted-foreground'>
                {failure.name || failure.id}: {failure.reason || 'not available'}
                {failure.source?.as_of ? ` (as of ${failure.source.as_of})` : ''}
              </p>
            ))}
            <SourceLine sources={permits?.sources} asOf={fetched} />
          </div>
        </div>
      )}
    </div>
  );
}
