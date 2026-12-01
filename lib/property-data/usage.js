import 'server-only';

import { elevated, queryOne } from '@/lib/db';

/**
 * Reserve one metered API call against the monthly cap. Returns false when the cap is reached
 * or the usage table is unavailable (in that case the caller should not make a paid request).
 */
export async function reserveCall(provider, monthlyLimit) {
  try {
    const row = await elevated(async () =>
      queryOne('SELECT private.reserve_property_data_call(?, ?) AS ok', [provider, monthlyLimit])
    );
    return row?.ok === true || row?.ok === 't' || row?.ok === 1;
  } catch (error) {
    // Demo SQLite has no private.* function; fall back to a local counter table.
    if (/function|does not exist|no such/i.test(String(error?.message ?? ''))) {
      return reserveCallSqlite(provider, monthlyLimit);
    }
    console.warn('[property-data] could not reserve an API call', provider, error);
    return false;
  }
}

async function reserveCallSqlite(provider, monthlyLimit) {
  const { query, transaction } = await import('@/lib/db');
  const period = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit' })
    .format(new Date())
    .slice(0, 7);
  return transaction(async ({ run, get }) => {
    const existing = await get(
      'SELECT call_count, call_limit FROM property_data_usage WHERE provider = ? AND period = ?',
      [provider, period]
    );
    if (!existing) {
      if (monthlyLimit <= 0) return false;
      await run(
        'INSERT INTO property_data_usage (provider, period, call_count, call_limit) VALUES (?, ?, 1, ?)',
        [provider, period, monthlyLimit]
      );
      return true;
    }
    const limit = Math.max(Number(existing.call_limit) || 0, monthlyLimit);
    if (Number(existing.call_count) >= limit) return false;
    await run(
      'UPDATE property_data_usage SET call_count = call_count + 1, call_limit = ? WHERE provider = ? AND period = ?',
      [limit, provider, period]
    );
    return true;
  });
}

export async function usageSnapshot(provider) {
  const period = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit' })
    .format(new Date())
    .slice(0, 7);
  try {
    const { elevated, queryOne } = await import('@/lib/db');
    return await elevated(() =>
      queryOne(
        `SELECT provider, period, call_count, call_limit FROM private.property_data_usage
         WHERE provider = ? AND period = ?`,
        [provider, period]
      )
    );
  } catch {
    const { queryOne } = await import('@/lib/db');
    return queryOne(
      'SELECT provider, period, call_count, call_limit FROM property_data_usage WHERE provider = ? AND period = ?',
      [provider, period]
    );
  }
}
