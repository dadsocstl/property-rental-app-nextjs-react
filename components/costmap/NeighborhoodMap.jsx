'use client';

import PropertyMap from '@/components/PropertyMap';
import Provenance from '@/components/costmap/Provenance';
import Link from 'next/link';
import { Layer, Source } from 'react-map-gl';
import { useEffect, useState } from 'react';
import { BTS_NOISE_TILES, BTS_NOISE_SOURCE } from '@/lib/costmap/clients/bts-noise.js';

const TOGGLES = [
  { id: 'noise-road', label: 'BTS road noise (2022 model)' },
  { id: 'noise-rail', label: 'BTS rail noise (2022 model)' },
  { id: 'noise-aviation', label: 'BTS aviation noise (2022 model)' },
  { id: 'airports', label: 'FAA airports' },
  { id: 'crossings', label: 'Rail grade crossings' },
  { id: 'facilities', label: 'EPA facilities (odor proxy)' },
  { id: 'permits', label: 'Building permits (½ mile)' },
];

function Summary({ title, children }) {
  return (
    <section className='rounded-md border border-border p-3 text-sm'>
      <h4 className='font-semibold'>{title}</h4>
      <div className='mt-1 text-muted-foreground'>{children}</div>
    </section>
  );
}

export default function NeighborhoodMap({ property }) {
  const id = property?._id ?? property?.id;
  const [payload, setPayload] = useState(null);
  const [on, setOn] = useState({ 'noise-road': false, 'noise-rail': false, 'noise-aviation': false, airports: true, crossings: true, facilities: true, permits: true });

  useEffect(() => {
    if (!id) return undefined;
    const controller = new AbortController();
    fetch(`/api/costmap/property/${id}`, { signal: controller.signal })
      .then((res) => res.json())
      .then((body) => setPayload(body))
      .catch(() => {});
    return () => controller.abort();
  }, [id]);

  const layers = payload?.layers;
  const geojson = payload?.geojson;
  const overlays = (
    <>
      {on['noise-road'] ? (
        <Source id='bts-noise-road' type='raster' tiles={[BTS_NOISE_TILES.road]} tileSize={256} attribution={BTS_NOISE_SOURCE.name}>
          <Layer id='bts-noise-road-layer' type='raster' paint={{ 'raster-opacity': 0.55 }} />
        </Source>
      ) : null}
      {on['noise-rail'] ? (
        <Source id='bts-noise-rail' type='raster' tiles={[BTS_NOISE_TILES.rail]} tileSize={256}>
          <Layer id='bts-noise-rail-layer' type='raster' paint={{ 'raster-opacity': 0.55 }} />
        </Source>
      ) : null}
      {on['noise-aviation'] ? (
        <Source id='bts-noise-aviation' type='raster' tiles={[BTS_NOISE_TILES.aviation]} tileSize={256}>
          <Layer id='bts-noise-aviation-layer' type='raster' paint={{ 'raster-opacity': 0.55 }} />
        </Source>
      ) : null}
      {on.airports && geojson?.airports ? (
        <Source id='costmap-airports' type='geojson' data={geojson.airports}>
          <Layer id='costmap-airports-circle' type='circle' paint={{ 'circle-radius': 6, 'circle-color': '#1d4ed8' }} />
        </Source>
      ) : null}
      {on.crossings && geojson?.crossings ? (
        <Source id='costmap-crossings' type='geojson' data={geojson.crossings}>
          <Layer id='costmap-crossings-circle' type='circle' paint={{ 'circle-radius': 5, 'circle-color': '#9a3412' }} />
        </Source>
      ) : null}
      {on.facilities && geojson?.facilities ? (
        <Source id='costmap-facilities' type='geojson' data={geojson.facilities}>
          <Layer id='costmap-facilities-circle' type='circle' paint={{ 'circle-radius': 5, 'circle-color': '#6b21a8' }} />
        </Source>
      ) : null}
      {on.permits && geojson?.permits ? (
        <Source id='costmap-permits' type='geojson' data={geojson.permits}>
          <Layer id='costmap-permits-circle' type='circle' paint={{ 'circle-radius': 5, 'circle-color': '#0f766e' }} />
        </Source>
      ) : null}
    </>
  );

  return (
    <div className='bg-card mt-6 rounded-lg p-6 shadow-md'>
      <h3 className='mb-2 text-lg font-bold'>Daily life and neighborhood layers</h3>
      <p className='mb-4 text-sm text-muted-foreground'>
        Overlays use official GIS services within about a half mile. Cut-through traffic is omitted because no verified dataset was found.{' '}
        <Link href='/cost-data-sources' className='underline underline-offset-2'>Data sources</Link>
      </p>
      {payload?.is_sample ? (
        <p className='mb-4 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950' role='status'>
          Sample neighborhood data for demo rendering only. It is not a live FEMA, FCC, or city lookup.
        </p>
      ) : null}
      <div className='mb-3 flex flex-wrap gap-2 text-xs'>
        {TOGGLES.map((toggle) => (
          <label key={toggle.id} className='inline-flex items-center gap-1 rounded-full border border-border px-3 py-1'>
            <input type='checkbox' checked={Boolean(on[toggle.id])} onChange={(e) => setOn((current) => ({ ...current, [toggle.id]: e.target.checked }))} />
            {toggle.label}
          </label>
        ))}
      </div>
      <PropertyMap property={property} overlays={overlays} />

      <div className='mt-4 grid gap-3 md:grid-cols-2'>
        <Summary title='Flood zone'>
          {layers?.flood?.available ? (
            <>
              FEMA zone {layers.flood.zone ?? 'not labeled'}
              {layers.flood.in_special_flood_hazard_area ? ' — Special Flood Hazard Area' : ''}.
              <Provenance source={layers.flood.source} isSample={layers.flood.is_sample} method={layers.flood.method} />
            </>
          ) : (
            layers?.flood?.reason || 'Not available'
          )}
        </Summary>
        <Summary title='Climate / hazard ratings (census tract)'>
          {layers?.hazards?.available ? (
            <>
              {Object.values(layers.hazards.ratings || {}).map((item) => (
                <div key={item.label}>{item.label}: {item.available ? item.rating : 'not available'}</div>
              ))}
              <Provenance source={layers.hazards.source} isSample={layers.hazards.is_sample} method={layers.hazards.method} />
            </>
          ) : (
            layers?.hazards?.reason || 'Not available'
          )}
        </Summary>
        <Summary title='Transportation noise'>
          {layers?.noise?.reason}
          <Provenance source={layers?.noise?.source ?? BTS_NOISE_SOURCE} method={layers?.noise?.method} />
        </Summary>
        <Summary title='Airports (FAA)'>
          {layers?.airports?.available
            ? layers.airports.nearest
              ? `${layers.airports.nearest.name ?? layers.airports.nearest.ident} is about ${Math.round((layers.airports.nearest.meters ?? 0) / 1609.34 * 10) / 10} miles away.${layers.airports.within_half_mile?.length ? ` ${layers.airports.within_half_mile.length} within a half mile.` : ' None within a half mile.'}`
              : 'No airport was returned in the search radius.'
            : layers?.airports?.reason || 'Not available'}
          <Provenance source={layers?.airports?.source} method={layers?.airports?.method} />
        </Summary>
        <Summary title='Rail grade crossings'>
          {layers?.crossings?.available ? `${layers.crossings.count} crossing(s) within a half mile.` : layers?.crossings?.reason || 'Not available'}
          <Provenance source={layers?.crossings?.source} method={layers?.crossings?.method} />
        </Summary>
        <Summary title='Traffic counts (MoDOT AADT)'>
          {layers?.traffic?.available
            ? layers.traffic.count
              ? layers.traffic.features.slice(0, 4).map((row) => (
                <div key={`${row.travelway}-${row.direction}`}>{row.travelway ?? 'Route'} ({row.direction}): {row.aadt?.toLocaleString()} AADT ({row.aadt_year ?? 'year not provided'})</div>
              ))
              : 'No MoDOT AADT segment was returned within a half mile (local streets are often not in this dataset).'
            : layers?.traffic?.reason || 'Not available'}
          <Provenance source={layers?.traffic?.source} method={layers?.traffic?.method} />
        </Summary>
        <Summary title='Industrial facilities (EPA ECHO, odor proxy)'>
          {layers?.facilities?.available ? `${layers.facilities.count} regulated facility record(s) within a half mile. This is not a measured odor.` : layers?.facilities?.reason || 'Not available'}
          <Provenance source={layers?.facilities?.source} method={layers?.facilities?.method} />
        </Summary>
        <Summary title='Broadband and cell coverage'>
          {layers?.broadband?.available
            ? 'Provider-reported coverage loaded from the FCC National Broadband Map.'
            : layers?.broadband?.reason || 'Not available'}
          {layers?.broadband?.official_map ? (
            <> {' '}
              <a className='underline underline-offset-2' href={layers.broadband.official_map} target='_blank' rel='noopener noreferrer'>Open the official map</a>
            </>
          ) : null}
          <Provenance source={layers?.broadband?.source} method={layers?.broadband?.dead_zone_alert?.label} />
        </Summary>
        <Summary title='Zoning (½ mile)'>
          {layers?.zoning?.available
            ? layers.zoning.district
              ? `Zoning at or near the pin: ${layers.zoning.district}. ${layers.zoning.features?.length ?? 0} district feature(s) in the search area.`
              : `${layers.zoning.features?.length ?? 0} zoning feature(s) in the search area; a district label was not present on the record.`
            : layers?.zoning?.failures?.[0]?.reason || 'Not available'}
        </Summary>
        <Summary title='Building permits (½ mile)'>
          {layers?.permits?.available
            ? `${layers.permits.features?.length ?? 0} permit record(s) in the search area.`
            : 'Not available'}
          {layers?.permits?.failures?.length ? (
            <ul className='mt-1 list-disc pl-5'>
              {layers.permits.failures.map((failure) => (
                <li key={failure.id || failure.reason}>{failure.reason || failure.name}</li>
              ))}
            </ul>
          ) : null}
        </Summary>
        <Summary title='Cut-through traffic'>
          {layers?.cut_through?.reason || 'Omitted; no verified dataset.'}
        </Summary>
      </div>
    </div>
  );
}
