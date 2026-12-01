'use client';

import pin from '@/assets/images/pin.svg';
import 'mapbox-gl/dist/mapbox-gl.css';
import Image from 'next/image';
import { useEffect, useState } from 'react';
import { fromAddress, setDefaults } from 'react-geocode';
import Map, { Marker } from 'react-map-gl';
import Spinner from './Spinner';

const MAPBOX_TOKEN = process.env.NEXT_PUBLIC_MAPBOX_TOKEN;
const GEOCODING_KEY = process.env.NEXT_PUBLIC_GOOGLE_GEOCODING_API_KEY;
const MAP_CONFIGURED = Boolean(MAPBOX_TOKEN && GEOCODING_KEY);

if (GEOCODING_KEY) setDefaults({ key: GEOCODING_KEY, language: 'en', region: 'us' });

const PropertyMap = ({ property, overlays = null }) => {
  const { street = '', city = '', state = '', zipcode = '' } = property?.location ?? {};
  const address = [street, city, state, zipcode].filter(Boolean).join(' ');
  const [coords, setCoords] = useState(null);
  const [status, setStatus] = useState(MAP_CONFIGURED && address ? 'loading' : 'unavailable');

  useEffect(() => {
    if (!MAP_CONFIGURED || !address) {
      setStatus('unavailable');
      return;
    }
    let cancelled = false;
    setStatus('loading');
    fromAddress(address)
      .then((res) => {
        if (cancelled) return;
        const location = res?.results?.[0]?.geometry?.location;
        if (!location) return setStatus('not-found');
        setCoords({ lat: location.lat, lng: location.lng });
        setStatus('ready');
      })
      .catch((error) => {
        if (cancelled) return;
        console.error('Geocoding failed:', error);
        setStatus('not-found');
      });
    return () => {
      cancelled = true;
    };
  }, [address]);

  if (status === 'loading') return <Spinner loading />;

  if (status !== 'ready') {
    return (
      <p className='rounded-md border bg-card p-6 text-center text-muted-foreground' role='status'>
        {status === 'unavailable' && !MAP_CONFIGURED
          ? 'The map is not available right now.'
          : 'No map location found for this address.'}
      </p>
    );
  }

  return (
    <Map
      mapboxAccessToken={MAPBOX_TOKEN}
      mapLib={import('mapbox-gl')}
      initialViewState={{ longitude: coords.lng, latitude: coords.lat, zoom: 15 }}
      style={{ width: '100%', height: 500 }}
      mapStyle='mapbox://styles/mapbox/streets-v9'
    >
      <Marker longitude={coords.lng} latitude={coords.lat} anchor='bottom'>
        <Image src={pin} alt={`Map pin for ${property?.name ?? 'this property'}`} width={40} height={40} />
      </Marker>
      {overlays}
    </Map>
  );
};

export default PropertyMap;
