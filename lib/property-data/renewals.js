import 'server-only';

import { currentUser, elevated, query, queryOne, transaction } from '@/lib/db';
import { enrichSavedProperty, lookupPropertyData } from '@/lib/property-data/enrich.js';

const WINDOW_DAYS = 90;

function isoDate(date) {
  return date.toISOString().slice(0, 10);
}

function money(cents) {
  if (cents == null) return null;
  return `$${Math.round(Number(cents) / 100).toLocaleString('en-US')}`;
}

/**
 * Compare current rent with cached (or freshly fetched, if stale/missing) RentCast and HUD FMR figures.
 * Never invents a suggested rate: if both sources are missing, status is insufficient_data.
 */
export function suggestRenewalRate({ currentRentCents, rentcast, fmr, isSample = false } = {}) {
  const current = Number(currentRentCents) || 0;
  const rentcastRent = rentcast?.rent ?? rentcast?.estimate?.rent ?? null;
  const rentcastLow = rentcast?.rentLow ?? rentcast?.estimate?.rentLow ?? rentcast?.rentRangeLow ?? null;
  const rentcastHigh = rentcast?.rentHigh ?? rentcast?.estimate?.rentHigh ?? rentcast?.rentRangeHigh ?? null;
  const fmrAmount = fmr?.fmrForBeds ?? fmr?.rents?.twoBedroom ?? null;
  const rentcastCents = rentcastRent == null ? null : Math.round(Number(rentcastRent) * 100);
  const lowCents = rentcastLow == null ? null : Math.round(Number(rentcastLow) * 100);
  const highCents = rentcastHigh == null ? null : Math.round(Number(rentcastHigh) * 100);
  const fmrCents = fmrAmount == null ? null : Math.round(Number(fmrAmount) * 100);
  const suggested = rentcastCents ?? fmrCents ?? null;
  const parts = [`Current rent is ${money(current) ?? '$0'}.`];
  if (rentcastCents != null) {
    const delta = rentcastCents ? Math.round(((current - rentcastCents) / rentcastCents) * 100) : 0;
    parts.push(
      `The RentCast estimate is ${money(rentcastCents)} (current rent is ${Math.abs(delta)}% ${delta < 0 ? 'below' : 'above'} that estimate).`
    );
  }
  if (fmrCents != null) {
    const delta = fmrCents ? Math.round(((current - fmrCents) / fmrCents) * 100) : 0;
    const year = fmr?.year ? ` for ${fmr.year}` : '';
    parts.push(
      `The HUD Fair Market Rent${year} for this bedroom count is ${money(fmrCents)} (current rent is ${Math.abs(delta)}% ${delta < 0 ? 'below' : 'above'} FMR).`
    );
  }
  if (suggested == null) {
    parts.push('No rent estimate or FMR is available to recommend a renewal rate.');
  } else {
    parts.push(`Suggested renewal rent: ${money(suggested)}.`);
  }
  if (isSample) parts.push('Sample data for demo mode only.');
  return {
    currentRentCents: current,
    suggestedRentCents: suggested,
    rentcastRentCents: rentcastCents,
    rentcastLowCents: lowCents,
    rentcastHighCents: highCents,
    hudFmrCents: fmrCents,
    hudYear: fmr?.year ?? fmr?.rents?.year ?? null,
    suggestionNote: parts.join(' ').slice(0, 2000),
    status: suggested == null ? 'insufficient_data' : 'pending',
    isSample,
  };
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
  return rows.map(shapeAlert);
}

function shapeAlert(row) {
  return {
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
  };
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
      `UPDATE lease_renewal_alerts
       SET status = ?, landlord_note = ?, approved_by = ?, approved_at = ?, updated_at = ?
       WHERE id = ?`,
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

/**
 * In-app lease renewal scan (no n8n). Finds leases ending within 90 days, reuses cached HUD / RentCast
 * payloads, and only calls those APIs when the cache is missing or past its TTL. Writes one alert per
 * lease + window_end for the landlord to review.
 */
export async function runLeaseRenewalScan({ forceRefresh = false } = {}) {
  const today = new Date();
  const start = isoDate(today);
  const end = isoDate(new Date(today.getFullYear(), today.getMonth(), today.getDate() + WINDOW_DAYS));
  const leases = await query(
    `SELECT l.id AS lease_id, l.unit_id, l.org_id, l.rent_cents, l.end_date,
            u.property_id, u.bedrooms,
            p.street, p.city, p.state, p.zipcode, p.beds, p.baths, p.square_feet, p.type, p.org_id AS property_org_id
     FROM leases l
     JOIN units u ON u.id = l.unit_id
     JOIN properties p ON p.id = u.property_id
     WHERE l.status IN ('active', 'upcoming') AND l.end_date >= ? AND l.end_date <= ?`,
    [start, end]
  );

  let created = 0;
  let updated = 0;
  let skipped = 0;
  const errors = [];

  for (const lease of leases) {
    try {
      const lookup = await lookupPropertyData(
        {
          street: lease.street,
          city: lease.city,
          state: lease.state,
          zipcode: lease.zipcode,
          type: lease.type,
          beds: lease.bedrooms ?? lease.beds,
          baths: lease.baths,
          square_feet: lease.square_feet,
        },
        { forceRefresh, includeWalkScore: false }
      );
      if (lease.property_id && lookup.cacheKeys) {
        await enrichSavedProperty(lease.property_id, {
          street: lease.street,
          city: lease.city,
          state: lease.state,
          zipcode: lease.zipcode,
          type: lease.type,
          beds: lease.bedrooms ?? lease.beds,
          baths: lease.baths,
          square_feet: lease.square_feet,
        }).catch(() => lookup);
      }
      const suggestion = suggestRenewalRate({
        currentRentCents: lease.rent_cents,
        rentcast: lookup.rentEstimate,
        fmr: lookup.hud?.fmr,
        isSample: Boolean(lookup.isSample),
      });
      const now = new Date().toISOString();
      const existing = await queryOne(
        'SELECT id FROM lease_renewal_alerts WHERE lease_id = ? AND window_end = ?',
        [lease.lease_id, lease.end_date]
      );
      const orgId = lease.org_id ?? lease.property_org_id;
      if (existing) {
        await elevated(() =>
          query(
            `UPDATE lease_renewal_alerts
             SET current_rent_cents = ?, suggested_rent_cents = ?, rentcast_rent_cents = ?,
                 rentcast_low_cents = ?, rentcast_high_cents = ?, hud_fmr_cents = ?, hud_year = ?,
                 suggestion_note = ?, status = CASE WHEN status IN ('approved', 'dismissed') THEN status ELSE ? END,
                 updated_at = ?
             WHERE id = ?`,
            [
              suggestion.currentRentCents,
              suggestion.suggestedRentCents,
              suggestion.rentcastRentCents,
              suggestion.rentcastLowCents,
              suggestion.rentcastHighCents,
              suggestion.hudFmrCents,
              suggestion.hudYear,
              suggestion.suggestionNote,
              suggestion.status,
              now,
              existing.id,
            ]
          )
        );
        updated += 1;
      } else {
        await elevated(() =>
          query(
          `INSERT INTO lease_renewal_alerts
            (id, org_id, lease_id, unit_id, property_id, window_end, current_rent_cents, suggested_rent_cents,
             rentcast_rent_cents, rentcast_low_cents, rentcast_high_cents, hud_fmr_cents, hud_year,
             suggestion_note, status, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            crypto.randomUUID(),
            orgId,
            lease.lease_id,
            lease.unit_id,
            lease.property_id,
            lease.end_date,
            suggestion.currentRentCents,
            suggestion.suggestedRentCents,
            suggestion.rentcastRentCents,
            suggestion.rentcastLowCents,
            suggestion.rentcastHighCents,
            suggestion.hudFmrCents,
            suggestion.hudYear,
            suggestion.suggestionNote,
            suggestion.status,
            now,
            now,
          ]
          )
        );
        created += 1;
      }
    } catch (error) {
      skipped += 1;
      errors.push({ leaseId: lease.lease_id, message: String(error.message ?? error).slice(0, 200) });
    }
  }

  return { scanned: leases.length, created, updated, skipped, errors, window: { start, end } };
}
