export function jurisdictionsFor({ countyFips, city, state } = {}) {
  const inMissouri = /^(MO|MISSOURI)$/i.test(String(state ?? '').trim());
  const fips = countyFips ? String(countyFips) : '';
  const cityName = String(city ?? '').toLowerCase().replace(/saint /g, 'st. ');
  const inStlCity = fips === '29510' || cityName === 'st. louis' || cityName === 'st louis';
  const inStlCounty = fips === '29189';
  const inStCharles = fips === '29183' || /st\.?\s*charles/.test(cityName);
  return { inMissouri, fips, inStlCity, inStlCounty, inStCharles };
}

