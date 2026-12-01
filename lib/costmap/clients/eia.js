import { fetchJson, qs } from '../http.js';
import { cached } from '../cache.js';

const SOURCE = {
  name: 'U.S. Energy Information Administration Open Data API',
  url: 'https://www.eia.gov/opendata/documentation.php',
};

export function eiaApiKey() {
  return (process.env.EIA_API_KEY ?? '').trim();
}

/**
 * Residential natural-gas price (dollars per thousand cubic feet) for a state, latest annual point.
 * A monthly bill is not computed unless the caller also has a usage figure — we never invent therms.
 */
export async function lookupResidentialGasPrice(state) {
  const key = eiaApiKey();
  const st = String(state ?? '').toUpperCase();
  if (!st || st.length !== 2) return { available: false, reason: 'A two-letter state code is required.', source: SOURCE };
  if (!key) {
    return {
      available: false,
      reason: 'EIA_API_KEY is not set, so a live residential natural-gas price cannot be fetched. Enter a monthly gas amount, or add a free EIA API key.',
      source: SOURCE,
      needs_key: true,
    };
  }
  return cached('eia-gas', [st], 30 * 24 * 3600, async () => {
    // Use the documented retail-price-to-consumers series filtered by state.
    const dataUrl = `https://api.eia.gov/v2/natural-gas/pri/sum/data/?${qs({
      api_key: key,
      frequency: 'annual',
      'data[0]': 'value',
      'facets[process][]': 'PRS',
      'facets[duoarea][]': `S${st}`,
      sort: '[{"column":"period","direction":"desc"}]',
      length: 1,
    })}`;
    const res = await fetchJson(dataUrl, { timeoutMs: 15_000 });
    const row = res.json?.response?.data?.[0];
    if (!res.ok || !row || row.value == null) {
      return {
        available: false,
        reason:
          res.json?.error ||
          res.error ||
          'The EIA API did not return a residential natural-gas price for this state. No monthly bill is estimated without a price and a usage figure.',
        source: { ...SOURCE, as_of: new Date().toISOString().slice(0, 10) },
        http_status: res.status,
      };
    }
    return {
      available: true,
      state: st,
      period: row.period,
      price: Number(row.value),
      price_unit: row.units || 'dollars per thousand cubic feet',
      source: { ...SOURCE, as_of: new Date().toISOString().slice(0, 10), series: 'natural-gas/pri/sum residential' },
      method: 'Latest annual residential natural-gas price from the EIA API. A monthly bill is not computed unless you enter usage or a monthly amount.',
    };
  }, { sourceUrl: SOURCE.url, sourceName: SOURCE.name });
}
