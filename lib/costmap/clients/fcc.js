import { fetchJson, qs } from '../http.js';
import { cached } from '../cache.js';

const SOURCE = {
  name: 'FCC National Broadband Map, BDC Public Data API',
  url: 'https://broadbandmap.fcc.gov',
  docs: 'https://www.fcc.gov/sites/default/files/bdc-public-data-api-spec.pdf',
};

export function fccCredentials() {
  const username = (process.env.FCC_BDC_USERNAME ?? '').trim();
  const hash = (process.env.FCC_BDC_HASH ?? '').trim();
  return username && hash ? { username, hash } : null;
}

export async function lookupBroadband({ street, city, state, zipcode, lat, lng }) {
  const creds = fccCredentials();
  if (!creds) {
    return {
      available: false,
      needs_key: true,
      reason:
        'Address-level FCC National Broadband Map data is not configured. Set FCC_BDC_USERNAME and FCC_BDC_HASH from an FCC account (Manage API Access on broadbandmap.fcc.gov). Until then, this card shows “not available” and a link to the official map. Dead-zone claims are never invented.',
      official_map: 'https://broadbandmap.fcc.gov',
      source: SOURCE,
      dead_zone_alert: { present: false, label: 'FCC coverage-based dead-zone alerts are labeled not verified by a speed test, and are only shown when coverage data is actually loaded.' },
    };
  }

  const key = [street, city, state, zipcode, lat, lng].map((v) => v ?? '').join('|');
  return cached('fcc-nbm', [key], 7 * 24 * 3600, async () => {
    // The documented public API lists vintages and file manifests. An address fabric match is not
    // guaranteed by that surface alone; we try the vintage list to confirm credentials, then report
    // honestly if a location-level availability response is not available.
    const headers = { username: creds.username, hash_value: creds.hash };
    const dates = await fetchJson(`https://broadbandmap.fcc.gov/api/public/map/listAsOfDates?${qs({ data_type: 'availability' })}`, {
      headers,
      timeoutMs: 15_000,
    });
    if (!dates.ok) {
      return {
        available: false,
        reason: dates.error || `The FCC BDC API returned HTTP ${dates.status}. Credentials may be missing or rejected.`,
        source: { ...SOURCE, as_of: new Date().toISOString().slice(0, 10) },
        official_map: 'https://broadbandmap.fcc.gov',
      };
    }
    const vintages = dates.json?.data ?? dates.json ?? [];
    return {
      available: false,
      reason:
        'The FCC BDC Public Data API accepted credentials and listed availability vintages, but this app does not invent an address-level availability result from a statewide file download. Load a fabric location match in a later pass, or look the address up on the official National Broadband Map. No dead-zone alert is shown without coverage data.',
      vintages: Array.isArray(vintages) ? vintages.slice(0, 6) : undefined,
      official_map: 'https://broadbandmap.fcc.gov',
      source: { ...SOURCE, as_of: new Date().toISOString().slice(0, 10) },
      dead_zone_alert: { present: false, label: 'FCC coverage-based, not verified by a speed test — omitted because address-level coverage was not returned.' },
    };
  }, { sourceUrl: SOURCE.url, sourceName: SOURCE.name });
}
