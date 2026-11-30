/** Normalize an address for cache keys and display. Does not invent missing parts. */

function clean(value) {
  return String(value ?? '')
    .trim()
    .toUpperCase()
    .replace(/[.,#]/g, ' ')
    .replace(/\s+/g, ' ');
}

export function zip5(value) {
  const digits = String(value ?? '').replace(/\D/g, '');
  return digits.slice(0, 5) || '';
}

export function addressKey({ street = '', secondary = '', city = '', state = '', zipcode = '' } = {}) {
  const parts = [clean(street), clean(secondary), clean(city), clean(state), zip5(zipcode)].filter(Boolean);
  return parts.join('|');
}

export function formatAddress({ street = '', secondary = '', city = '', state = '', zipcode = '' } = {}) {
  const line1 = [String(street ?? '').trim(), String(secondary ?? '').trim()].filter(Boolean).join(', ');
  const region = [String(city ?? '').trim(), String(state ?? '').trim()].filter(Boolean).join(', ');
  const zip = String(zipcode ?? '').trim();
  return [line1, [region, zip].filter(Boolean).join(' ')].filter(Boolean).join(', ');
}

export function asAddress(input = {}) {
  const location = input.location ?? input;
  return {
    street: String(location.street ?? location.streetAddress ?? '').trim(),
    secondary: String(location.secondary ?? location.secondaryAddress ?? location.unit ?? '').trim(),
    city: String(location.city ?? '').trim(),
    state: String(location.state ?? '').trim(),
    zipcode: String(location.zipcode ?? location.zipCode ?? location.ZIPCode ?? '').trim(),
    latitude: location.latitude ?? location.lat ?? null,
    longitude: location.longitude ?? location.lon ?? location.lng ?? null,
  };
}
