import { currentUser, query, queryOne, transaction } from '@/lib/db';
import { SAMPLE_DISCLAIMER, sampleLookup } from '@/lib/property-data/samples.js';

/**
 * Demo-mode (in-browser SQLite) implementations. Live mode uses the server-only modules
 * through lib/actions/property-data.js. These never call external APIs; they only read
 * clearly labeled sample cache rows and the local renewal-alert tables.
 */

export async function lookupPropertyData(input = {}) {
  return sampleLookup({
    street: input.street ?? input.location?.street,
    city: input.city ?? input.location?.city,
    state: input.state ?? input.location?.state,
    zipcode: input.zipcode ?? input.location?.zipcode,
  });
}

export async function getNeighborhood(propertyId, location = {}) {
  if (propertyId) {
    const walk = await queryOne(
      `SELECT payload, is_sample FROM property_data_cache WHERE property_id = ? AND provider = 'walkscore' ORDER BY fetched_at DESC LIMIT 1`,
      [propertyId]
    );
    const fmr = await queryOne(
      `SELECT payload, is_sample FROM property_data_cache WHERE property_id = ? AND provider = 'hud_fmr' ORDER BY fetched_at DESC LIMIT 1`,
      [propertyId]
    );
    const il = await queryOne(
      `SELECT payload, is_sample FROM property_data_cache WHERE property_id = ? AND provider = 'hud_il' ORDER BY fetched_at DESC LIMIT 1`,
      [propertyId]
    );
    if (walk || fmr) {
      return {
        status: 'ok',
        isSample: true,
        disclaimer: SAMPLE_DISCLAIMER,
        walkscore: parse(walk?.payload) ?? sampleLookup(location).walkscore,
        hud: {
          fmr: parse(fmr?.payload) ?? sampleLookup(location).hud.fmr,
          incomeLimits: parse(il?.payload) ?? sampleLookup(location).hud.incomeLimits,
        },
      };
    }
  }
  const sample = sampleLookup(location);
  return { status: 'ok', isSample: true, disclaimer: SAMPLE_DISCLAIMER, walkscore: sample.walkscore, hud: sample.hud };
}

function parse(value) {
  if (value == null) return null;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

export async function enrichSavedProperty(propertyId, input = {}) {
  const lookup = await lookupPropertyData(input);
  if (!propertyId) return lookup;
  const now = new Date().toISOString();
  const rows = [
    ['usps', JSON.stringify(lookup.address ?? {}), lookup.address],
    ['rentcast_property', JSON.stringify(lookup.facts ?? {}), lookup.facts],
    ['rentcast_rent', JSON.stringify(lookup.rentEstimate ?? {}), lookup.rentEstimate],
    ['hud_fmr', JSON.stringify(lookup.hud?.fmr ?? {}), lookup.hud?.fmr],
    ['hud_il', JSON.stringify(lookup.hud?.incomeLimits ?? {}), lookup.hud?.incomeLimits],
    ['walkscore', JSON.stringify(lookup.walkscore ?? {}), lookup.walkscore],
  ];
  await transaction(async ({ run }) => {
    for (const [provider, payload] of rows) {
      await run(
        `INSERT INTO property_data_cache (id, property_id, provider, cache_key, payload, is_sample, fetched_at, created_at)
         VALUES (?, ?, ?, ?, ?, 1, ?, ?)
         ON CONFLICT (provider, cache_key) DO UPDATE SET payload = excluded.payload, property_id = excluded.property_id, fetched_at = excluded.fetched_at`,
        [crypto.randomUUID(), propertyId, provider, `${propertyId}:${provider}`, payload, now, now]
      );
    }
  });
  return lookup;
}

export async function listRenewalAlerts() {
  const rows = await query(
    `SELECT a.*, p.name AS property_name, u.name AS unit_name,
            t.first_name, t.last_name, l.end_date AS lease_end
     FROM lease_renewal_alerts a
     JOIN properties p ON p.id = a.property_id
     JOIN units u ON u.id = a.unit_id
     JOIN leases l ON l.id = a.lease_id
     LEFT JOIN tenants t ON t.id = l.tenant_id
     ORDER BY a.status = 'pending' DESC, a.window_end ASC`
  );
  return rows.map((row) => ({
    id: row.id,
    leaseId: row.lease_id,
    unitId: row.unit_id,
    propertyId: row.property_id,
    propertyName: row.property_name,
    unitName: row.unit_name,
    tenantName: [row.first_name, row.last_name].filter(Boolean).join(' ') || null,
    windowEnd: row.window_end ?? row.lease_end,
    currentRentCents: row.current_rent_cents,
    suggestedRentCents: row.suggested_rent_cents,
    rentcastRentCents: row.rentcast_rent_cents,
    rentcastLowCents: row.rentcast_low_cents,
    rentcastHighCents: row.rentcast_high_cents,
    hudFmrCents: row.hud_fmr_cents,
    hudYear: row.hud_year,
    suggestionNote: row.suggestion_note,
    status: row.status,
    landlordNote: row.landlord_note,
    approvedAt: row.approved_at,
    createdAt: row.created_at,
  }));
}

export async function decideRenewal(alertId, { decision, note } = {}) {
  const user = await currentUser();
  if (!user) throw new Error('You must be signed in to do that');
  if (!['approved', 'dismissed'].includes(decision)) throw new Error('Choose approve or dismiss');
  return transaction(async ({ run, get }) => {
    const alert = await get('SELECT * FROM lease_renewal_alerts WHERE id = ?', [alertId]);
    if (!alert) throw new Error('Renewal alert not found');
    if (alert.status !== 'pending' && alert.status !== 'insufficient_data') {
      throw new Error('This renewal alert has already been decided');
    }
    const now = new Date().toISOString();
    await run(
      `UPDATE lease_renewal_alerts SET status = ?, landlord_note = ?, approved_by = ?, approved_at = ?, updated_at = ? WHERE id = ?`,
      [decision, note ? String(note).slice(0, 2000) : null, user.id, now, now, alertId]
    );
    if (decision === 'approved' && alert.suggested_rent_cents != null) {
      await run('UPDATE units SET market_rent_cents = ? WHERE id = ?', [alert.suggested_rent_cents, alert.unit_id]);
    }
    return {
      message:
        decision === 'approved'
          ? 'Renewal rate approved. The unit asking rent now matches the suggestion; the current lease is unchanged until you write the new term.'
          : 'Renewal alert dismissed.',
    };
  });
}

export async function runLeaseRenewalScan() {
  const today = new Date();
  const iso = (date) => date.toISOString().slice(0, 10);
  const start = iso(today);
  const end = iso(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 90));
  const leases = await query(
    `SELECT l.id AS lease_id, l.unit_id, l.rent_cents, l.end_date,
            u.property_id, p.street, p.city, p.state, p.zipcode
     FROM leases l
     JOIN units u ON u.id = l.unit_id
     JOIN properties p ON p.id = u.property_id
     WHERE l.status IN ('active', 'upcoming') AND l.end_date >= ? AND l.end_date <= ?`,
    [start, end]
  );
  let created = 0;
  let updated = 0;
  for (const lease of leases) {
    const lookup = sampleLookup(lease);
    const rent = lookup.rentEstimate?.rent;
    const fmr = lookup.hud?.fmr?.fmrForBeds;
    const rentCents = rent == null ? null : Math.round(Number(rent) * 100);
    const fmrCents = fmr == null ? null : Math.round(Number(fmr) * 100);
    const suggested = rentCents ?? fmrCents;
    const now = new Date().toISOString();
    const note = [
      `Current rent is $${Math.round((lease.rent_cents || 0) / 100).toLocaleString('en-US')}.`,
      rentCents != null ? `The sample RentCast estimate is $${Math.round(rentCents / 100).toLocaleString('en-US')}.` : '',
      fmrCents != null ? `The sample HUD Fair Market Rent is $${Math.round(fmrCents / 100).toLocaleString('en-US')}.` : '',
      SAMPLE_DISCLAIMER,
    ]
      .filter(Boolean)
      .join(' ')
      .slice(0, 2000);
    const existing = await queryOne(
      'SELECT id FROM lease_renewal_alerts WHERE lease_id = ? AND window_end = ?',
      [lease.lease_id, lease.end_date]
    );
    if (existing) {
      await query(
        `UPDATE lease_renewal_alerts
         SET current_rent_cents = ?, suggested_rent_cents = ?, rentcast_rent_cents = ?,
             hud_fmr_cents = ?, suggestion_note = ?, updated_at = ?
         WHERE id = ? AND status IN ('pending', 'insufficient_data')`,
        [lease.rent_cents, suggested, rentCents, fmrCents, note, now, existing.id]
      );
      updated += 1;
    } else {
      await query(
        `INSERT INTO lease_renewal_alerts
          (id, lease_id, unit_id, property_id, window_end, current_rent_cents, suggested_rent_cents,
           rentcast_rent_cents, hud_fmr_cents, hud_year, suggestion_note, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'sample', ?, 'pending', ?, ?)`,
        [
          crypto.randomUUID(),
          lease.lease_id,
          lease.unit_id,
          lease.property_id,
          lease.end_date,
          lease.rent_cents,
          suggested,
          rentCents,
          fmrCents,
          note,
          now,
          now,
        ]
      );
      created += 1;
    }
  }
  return { scanned: leases.length, created, updated, skipped: 0, errors: [], demo: true, window: { start, end } };
}
