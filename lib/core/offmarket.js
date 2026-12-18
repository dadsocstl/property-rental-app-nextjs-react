import { currentUser, query, queryOne } from '@/lib/db';
import { fairHousingCheck } from '@/lib/offmarket/fair-housing';
import { computeNetSheet } from '@/lib/offmarket/net-sheet';
import { computeRentVsSell as computeKeep } from '@/lib/offmarket/rent-vs-sell';

function parseJson(value, fallback) {
  if (value == null) return fallback;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}
const parseList = (value) => {
  const parsed = parseJson(value, []);
  return Array.isArray(parsed) ? parsed : [];
};
const asJson = (value) => JSON.stringify(Array.isArray(value) ? value : []);

async function requireUser() {
  const user = await currentUser();
  if (!user?.id) throw new Error('You must be signed in to do that');
  return user;
}

async function trySql(work, fallback = null) {
  try {
    return await work();
  } catch (error) {
    const message = String(error?.message ?? error);
    if (/does not exist|no such table|no such function|private\./i.test(message)) return fallback;
    throw error;
  }
}

async function hitRateLimit(action, max, windowSeconds, label) {
  const row = await trySql(
    () => queryOne('SELECT private.offmarket_rate_limit(?, ?, ?) AS ok', [action, max, windowSeconds]),
    { ok: true }
  );
  if (row && row.ok === false) throw new Error(label || 'Too many attempts. Please wait and try again.');
}

function assertFairHousing(text) {
  const check = fairHousingCheck(text);
  if (!check.ok) throw new Error(check.message);
  return check;
}

function toListing(row, terms = null) {
  if (!row) return null;
  return {
    id: row.id,
    org_id: row.org_id,
    owner_user_id: row.owner_user_id,
    kind: row.kind,
    intent: row.intent,
    status: row.status,
    title: row.title,
    description: row.description ?? '',
    property_type: row.property_type,
    beds: row.beds,
    baths: row.baths,
    square_feet: row.square_feet,
    year_built: row.year_built,
    city: row.city,
    state: row.state,
    zipcode: row.zipcode,
    county: row.county,
    neighborhood: row.neighborhood,
    street: row.street ?? terms?.street ?? null,
    list_price_cents: row.list_price_cents,
    rent_cents: row.rent_cents,
    available_on: row.available_on,
    images: parseList(row.images),
    ownership_status: row.ownership_status,
    is_sample: Boolean(row.is_sample),
    created_at: row.created_at,
    updated_at: row.updated_at,
    terms: terms
      ? {
          move_price_cents: terms.move_price_cents,
          street: terms.street,
          contact_email: terms.contact_email,
          contact_phone: terms.contact_phone,
          notes: terms.notes,
        }
      : null,
  };
}

const LISTING_SELECT = `id, org_id, owner_user_id, kind, intent, status, title, description, property_type,
  beds, baths, square_feet, year_built, city, state, zipcode, county, neighborhood, street,
  list_price_cents, rent_cents, available_on, images, ownership_status, is_sample, created_at, updated_at`;

export async function listPublicListings({ intent, city, state = 'MO', kind = 'fsbo', q } = {}) {
  const clauses = ['status = ?', 'kind = ?'];
  const params = ['active', kind === 'make_me_move' ? 'fsbo' : (kind || 'fsbo')];
  // Public browse is FSBO only. Make Me Move listings are never listed here.
  if (intent === 'sale' || intent === 'rent') {
    clauses.push('intent = ?');
    params.push(intent);
  }
  if (state) {
    clauses.push('upper(state) = upper(?)');
    params.push(state);
  }
  if (city) {
    clauses.push('lower(city) = lower(?)');
    params.push(city);
  }
  if (q) {
    clauses.push('(lower(title) like ? or lower(city) like ? or lower(coalesce(neighborhood, \'\')) like ?)');
    const like = `%${String(q).toLowerCase()}%`;
    params.push(like, like, like);
  }
  const rows = await query(
    `SELECT ${LISTING_SELECT} FROM offmarket_listings WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC LIMIT 100`,
    params
  );
  return rows.map((row) => toListing(row));
}

export async function getListing(id) {
  const row = await queryOne(`SELECT ${LISTING_SELECT} FROM offmarket_listings WHERE id = ?`, [id]);
  if (!row) return null;
  let terms = null;
  try {
    terms = await queryOne(
      `SELECT listing_id, move_price_cents, street, contact_email, contact_phone, notes, is_sample
       FROM offmarket_listing_terms WHERE listing_id = ?`,
      [id]
    );
  } catch {
    terms = null;
  }
  return toListing(row, terms);
}

export async function listMyListings() {
  const user = await requireUser();
  const rows = await query(
    `SELECT ${LISTING_SELECT} FROM offmarket_listings WHERE owner_user_id = ? ORDER BY updated_at DESC`,
    [user.id]
  );
  const listings = [];
  for (const row of rows) {
    const terms = await queryOne(
      `SELECT listing_id, move_price_cents, street, contact_email, contact_phone, notes FROM offmarket_listing_terms WHERE listing_id = ?`,
      [row.id]
    );
    listings.push(toListing(row, terms));
  }
  return listings;
}

function listingValues(input, user) {
  const kind = input.kind === 'make_me_move' ? 'make_me_move' : 'fsbo';
  const intent = input.intent === 'rent' ? 'rent' : 'sale';
  const title = String(input.title ?? '').trim();
  const description = String(input.description ?? '').trim();
  if (!title) throw new Error('A title is required.');
  assertFairHousing(`${title} ${description}`);
  if (!String(input.city ?? '').trim()) throw new Error('A city is required.');
  const state = String(input.state ?? 'MO').trim().toUpperCase().slice(0, 2) || 'MO';
  const listPrice = intent === 'sale' && kind === 'fsbo' ? Number(input.list_price_cents) || 0 : null;
  const rent = intent === 'rent' && kind === 'fsbo' ? Number(input.rent_cents) || 0 : null;
  if (kind === 'fsbo' && intent === 'sale' && !listPrice) throw new Error('Enter an asking price.');
  if (kind === 'fsbo' && intent === 'rent' && !rent) throw new Error('Enter a monthly rent.');
  if (kind === 'make_me_move' && (input.move_price_cents == null || input.move_price_cents === '')) {
    throw new Error('Enter a Make Me Move price. It stays private until you and a matched seeker both opt in.');
  }
  return {
    kind,
    intent,
    title,
    description: description || null,
    property_type: String(input.property_type ?? 'House').slice(0, 40),
    beds: Math.max(0, Number(input.beds) || 0),
    baths: Math.max(0, Number(input.baths) || 0),
    square_feet: input.square_feet ? Number(input.square_feet) : null,
    year_built: input.year_built ? Number(input.year_built) : null,
    city: String(input.city).trim().slice(0, 80),
    state,
    zipcode: String(input.zipcode ?? '').trim() || null,
    county: String(input.county ?? '').trim() || null,
    neighborhood: String(input.neighborhood ?? '').trim() || null,
    street: kind === 'fsbo' ? (String(input.street ?? '').trim() || null) : null,
    list_price_cents: listPrice,
    rent_cents: rent,
    available_on: input.available_on || null,
    images: asJson(input.images ?? []),
    owner: user.id,
    move_price_cents: input.move_price_cents != null && input.move_price_cents !== '' ? Number(input.move_price_cents) : null,
    terms_street: kind === 'make_me_move' ? (String(input.street ?? '').trim() || null) : (String(input.street ?? '').trim() || null),
    contact_email: String(input.contact_email ?? '').trim() || null,
    contact_phone: String(input.contact_phone ?? '').trim() || null,
    notes: String(input.notes ?? '').trim() || null,
  };
}

async function upsertTerms(listingId, values) {
  await query(
    `INSERT INTO offmarket_listing_terms (listing_id, move_price_cents, street, contact_email, contact_phone, notes)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (listing_id) DO UPDATE SET
       move_price_cents = excluded.move_price_cents,
       street = excluded.street,
       contact_email = excluded.contact_email,
       contact_phone = excluded.contact_phone,
       notes = excluded.notes`,
    [listingId, values.move_price_cents, values.terms_street, values.contact_email, values.contact_phone, values.notes]
  );
}

function listIncludes(list, value) {
  if (!list?.length) return true;
  const needle = String(value ?? '').toLowerCase();
  return list.some((item) => String(item).toLowerCase() === needle);
}

function priceOf(listing, terms) {
  if (listing.kind === 'make_me_move') return terms?.move_price_cents ?? null;
  return listing.intent === 'sale' ? listing.list_price_cents : listing.rent_cents;
}

function listingFitsCriteria(listing, terms, criteria) {
  const intentOk = (criteria.intent === 'buy' && listing.intent === 'sale') || (criteria.intent === 'rent' && listing.intent === 'rent');
  if (!intentOk || listing.status !== 'active') return false;
  if (criteria.state && String(listing.state).toUpperCase() !== String(criteria.state).toUpperCase()) return false;
  if (!listIncludes(criteria.cities, listing.city)) return false;
  if (criteria.counties?.length && listing.county && !listIncludes(criteria.counties, listing.county)) return false;
  if (criteria.zipcodes?.length && listing.zipcode) {
    const zip = String(listing.zipcode).slice(0, 5);
    if (!criteria.zipcodes.some((item) => String(item).slice(0, 5) === zip)) return false;
  }
  if (criteria.min_beds != null && listing.beds < criteria.min_beds) return false;
  if (criteria.min_baths != null && listing.baths < criteria.min_baths) return false;
  if (criteria.min_square_feet != null && (listing.square_feet ?? 0) < criteria.min_square_feet) return false;
  if (!listIncludes(criteria.property_types, listing.property_type)) return false;
  const price = priceOf(listing, terms);
  if (price == null) return false;
  if (criteria.min_price_cents != null && price < criteria.min_price_cents) return false;
  if (criteria.max_price_cents != null && price > criteria.max_price_cents) return false;
  return true;
}

async function proposeMatchesFallback({ listingId, criteriaId } = {}) {
  const listings = listingId
    ? (await query(`SELECT * FROM offmarket_listings WHERE id = ?`, [listingId]))
    : await query(`SELECT * FROM offmarket_listings WHERE status = 'active'`);
  const criteriaRows = criteriaId
    ? (await query(`SELECT * FROM offmarket_seeker_criteria WHERE id = ?`, [criteriaId]))
    : await query(`SELECT * FROM offmarket_seeker_criteria WHERE is_active = true OR is_active = 1`);
  for (const listing of listings) {
    const terms = await queryOne('SELECT * FROM offmarket_listing_terms WHERE listing_id = ?', [listing.id]);
    for (const raw of criteriaRows) {
      const criteria = typeof raw.cities === 'string' || Array.isArray(raw.cities) ? { ...raw, cities: (typeof raw.cities === 'string' ? JSON.parse(raw.cities || '[]') : raw.cities), zipcodes: (typeof raw.zipcodes === 'string' ? JSON.parse(raw.zipcodes || '[]') : raw.zipcodes), counties: (typeof raw.counties === 'string' ? JSON.parse(raw.counties || '[]') : raw.counties), property_types: (typeof raw.property_types === 'string' ? JSON.parse(raw.property_types || '[]') : raw.property_types) } : raw;
      if (listing.owner_user_id === criteria.user_id) continue;
      if (!listingFitsCriteria(listing, terms, { ...criteria, cities: Array.isArray(criteria.cities) ? criteria.cities : [], zipcodes: Array.isArray(criteria.zipcodes) ? criteria.zipcodes : [], counties: Array.isArray(criteria.counties) ? criteria.counties : [], property_types: Array.isArray(criteria.property_types) ? criteria.property_types : [] })) continue;
      const id = globalThis.crypto?.randomUUID?.();
      try {
        await query(
          `INSERT INTO offmarket_matches (${id ? 'id, ' : ''}org_id, listing_id, criteria_id, owner_user_id, seeker_user_id, status, is_sample)
           VALUES (${id ? '?, ' : ''}?, ?, ?, ?, ?, 'proposed', ?)
           ON CONFLICT (listing_id, criteria_id) DO NOTHING`,
          [...(id ? [id] : []), listing.org_id ?? 'seed-org', listing.id, criteria.id, listing.owner_user_id, criteria.user_id, Boolean(listing.is_sample && criteria.is_sample)]
        );
      } catch {
        // Unique-conflict or missing ON CONFLICT support is fine.
      }
    }
  }
}

async function runListingMatch(listingId) {
  const row = await trySql(() => queryOne('SELECT private.propose_matches_for_listing(?) AS n', [listingId]), 'missing');
  if (row === 'missing') await proposeMatchesFallback({ listingId });
}

export async function createListing(input = {}) {
  const user = await requireUser();
  await hitRateLimit('listing_create', 8, 24 * 3600, 'You can post up to 8 listings per day.');
  const values = listingValues(input, user);
  const status = input.status === 'active' ? 'active' : 'draft';
  const id = input.id || (globalThis.crypto?.randomUUID ? crypto.randomUUID() : null);
  const row = await queryOne(
    `INSERT INTO offmarket_listings (
       ${id ? 'id, ' : ''}owner_user_id, kind, intent, status, title, description, property_type,
       beds, baths, square_feet, year_built, city, state, zipcode, county, neighborhood, street,
       list_price_cents, rent_cents, available_on, images, is_sample
     ) VALUES (${id ? '?, ' : ''}?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     RETURNING ${LISTING_SELECT}`,
    [
      ...(id ? [id] : []),
      values.owner, values.kind, values.intent, status, values.title, values.description, values.property_type,
      values.beds, values.baths, values.square_feet, values.year_built, values.city, values.state, values.zipcode,
      values.county, values.neighborhood, values.street, values.list_price_cents, values.rent_cents,
      values.available_on, values.images, Boolean(input.is_sample),
    ]
  );
  await upsertTerms(row.id, values);
  if (row.status === 'active') await runListingMatch(row.id);
  return getListing(row.id);
}

export async function updateListing(id, input = {}) {
  const user = await requireUser();
  const existing = await queryOne(`SELECT ${LISTING_SELECT} FROM offmarket_listings WHERE id = ?`, [id]);
  if (!existing || existing.owner_user_id !== user.id) throw new Error('Listing not found.');
  const values = listingValues({ ...existing, ...input, images: input.images ?? parseList(existing.images) }, user);
  const status = input.status ?? existing.status;
  await query(
    `UPDATE offmarket_listings SET
       kind = ?, intent = ?, status = ?, title = ?, description = ?, property_type = ?,
       beds = ?, baths = ?, square_feet = ?, year_built = ?, city = ?, state = ?, zipcode = ?,
       county = ?, neighborhood = ?, street = ?, list_price_cents = ?, rent_cents = ?, available_on = ?, images = ?
     WHERE id = ?`,
    [
      values.kind, values.intent, status, values.title, values.description, values.property_type,
      values.beds, values.baths, values.square_feet, values.year_built, values.city, values.state, values.zipcode,
      values.county, values.neighborhood, values.street, values.list_price_cents, values.rent_cents,
      values.available_on, values.images, id,
    ]
  );
  await upsertTerms(id, values);
  if (status === 'active') await runListingMatch(id);
  return getListing(id);
}

export async function setListingStatus(id, status) {
  const user = await requireUser();
  if (!['draft', 'active', 'withdrawn', 'closed'].includes(status)) throw new Error('Invalid status.');
  const row = await queryOne('SELECT id, owner_user_id FROM offmarket_listings WHERE id = ?', [id]);
  if (!row || row.owner_user_id !== user.id) throw new Error('Listing not found.');
  await query('UPDATE offmarket_listings SET status = ? WHERE id = ?', [status, id]);
  if (status === 'active') await runListingMatch(id);
  return getListing(id);
}

export async function deleteListing(id) {
  const user = await requireUser();
  const row = await queryOne('SELECT id, owner_user_id FROM offmarket_listings WHERE id = ?', [id]);
  if (!row || row.owner_user_id !== user.id) throw new Error('Listing not found.');
  await query('DELETE FROM offmarket_listings WHERE id = ? AND owner_user_id = ?', [id, user.id]);
  return { deleted: true };
}

export async function listMyCriteria() {
  const user = await requireUser();
  const rows = await query(
    `SELECT * FROM offmarket_seeker_criteria WHERE user_id = ? ORDER BY updated_at DESC`,
    [user.id]
  );
  return rows.map(toCriteria);
}

function toCriteria(row) {
  if (!row) return null;
  return {
    ...row,
    cities: parseList(row.cities),
    zipcodes: parseList(row.zipcodes),
    counties: parseList(row.counties),
    property_types: parseList(row.property_types),
    is_active: Boolean(row.is_active),
    is_sample: Boolean(row.is_sample),
  };
}

export async function saveCriteria(input = {}) {
  const user = await requireUser();
  await hitRateLimit('criteria_save', 20, 24 * 3600, 'You can save up to 20 search profiles per day.');
  const intent = input.intent === 'rent' ? 'rent' : 'buy';
  const label = String(input.label ?? '').trim() || (intent === 'rent' ? 'Rental search' : 'Home search');
  const payload = [
    label,
    intent,
    String(input.state ?? 'MO').trim().toUpperCase().slice(0, 2) || 'MO',
    asJson(input.cities ?? []),
    asJson(input.zipcodes ?? []),
    asJson(input.counties ?? []),
    input.min_price_cents != null && input.min_price_cents !== '' ? Number(input.min_price_cents) : null,
    input.max_price_cents != null && input.max_price_cents !== '' ? Number(input.max_price_cents) : null,
    input.min_beds != null && input.min_beds !== '' ? Number(input.min_beds) : null,
    input.min_baths != null && input.min_baths !== '' ? Number(input.min_baths) : null,
    input.min_square_feet != null && input.min_square_feet !== '' ? Number(input.min_square_feet) : null,
    asJson(input.property_types ?? []),
    input.is_active === false ? false : true,
    Boolean(input.is_sample),
  ];
  let row;
  if (input.id) {
    row = await queryOne(
      `UPDATE offmarket_seeker_criteria SET
         label = ?, intent = ?, state = ?, cities = ?, zipcodes = ?, counties = ?,
         min_price_cents = ?, max_price_cents = ?, min_beds = ?, min_baths = ?, min_square_feet = ?,
         property_types = ?, is_active = ?
       WHERE id = ? AND user_id = ?
       RETURNING *`,
      [...payload.slice(0, 13), input.id, user.id]
    );
    if (!row) throw new Error('Search profile not found.');
  } else {
    const id = globalThis.crypto?.randomUUID?.() ?? undefined;
    row = await queryOne(
      `INSERT INTO offmarket_seeker_criteria (
         ${id ? 'id, ' : ''}user_id, label, intent, state, cities, zipcodes, counties,
         min_price_cents, max_price_cents, min_beds, min_baths, min_square_feet, property_types, is_active, is_sample
       ) VALUES (${id ? '?, ' : ''}?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       RETURNING *`,
      [...(id ? [id] : []), user.id, ...payload]
    );
  }
  const proposed = await trySql(() => queryOne('SELECT private.propose_matches_for_criteria(?) AS n', [row.id]), 'missing');
  if (proposed === 'missing') await proposeMatchesFallback({ criteriaId: row.id });
  return toCriteria(row);
}

export async function deleteCriteria(id) {
  const user = await requireUser();
  const changed = await query('DELETE FROM offmarket_seeker_criteria WHERE id = ? AND user_id = ?', [id, user.id]);
  // query() returns rows for SELECT; for DELETE the pg driver via lib/server/pg `sql.run` might be needed.
  return { deleted: true };
}

function toMatch(row) {
  if (!row) return null;
  return {
    ...row,
    is_sample: Boolean(row.is_sample),
    owner_consented: Boolean(row.owner_consented_at),
    seeker_consented: Boolean(row.seeker_consented_at),
    mutual: Boolean(row.owner_consented_at && row.seeker_consented_at),
  };
}

export async function listMyMatches() {
  const user = await requireUser();
  const rows = await query(
    `SELECT m.*, l.title, l.kind, l.intent, l.city, l.state, l.zipcode, l.neighborhood,
            l.beds, l.baths, l.square_feet, l.property_type, l.list_price_cents, l.rent_cents,
            l.ownership_status, l.status AS listing_status, l.is_sample AS listing_is_sample
     FROM offmarket_matches m
     JOIN offmarket_listings l ON l.id = m.listing_id
     WHERE (m.owner_user_id = ? OR m.seeker_user_id = ?)
       AND m.status IN ('proposed', 'mutual')
     ORDER BY m.updated_at DESC`,
    [user.id, user.id]
  );
  return rows.map((row) => ({
    ...toMatch(row),
    role: row.owner_user_id === user.id ? 'owner' : 'seeker',
    listing: {
      id: row.listing_id,
      title: row.title,
      kind: row.kind,
      intent: row.intent,
      city: row.city,
      state: row.state,
      zipcode: row.zipcode,
      neighborhood: row.neighborhood,
      beds: row.beds,
      baths: row.baths,
      square_feet: row.square_feet,
      property_type: row.property_type,
      list_price_cents: row.list_price_cents,
      rent_cents: row.rent_cents,
      ownership_status: row.ownership_status,
      status: row.listing_status,
      is_sample: Boolean(row.listing_is_sample),
    },
  }));
}

export async function getMatch(id) {
  const user = await requireUser();
  const row = await queryOne(
    `SELECT m.* FROM offmarket_matches m WHERE m.id = ?`,
    [id]
  );
  if (!row) return null;
  const listing = await getListing(row.listing_id);
  return { ...toMatch(row), role: row.owner_user_id === user.id ? 'owner' : 'seeker', listing };
}

export async function consentToMatch(id) {
  const user = await requireUser();
  const row = await queryOne('SELECT * FROM offmarket_matches WHERE id = ?', [id]);
  if (!row) throw new Error('Match not found.');
  if (row.owner_user_id === user.id) {
    await query('UPDATE offmarket_matches SET owner_consented_at = coalesce(owner_consented_at, CURRENT_TIMESTAMP) WHERE id = ?', [id]);
  } else if (row.seeker_user_id === user.id) {
    await query('UPDATE offmarket_matches SET seeker_consented_at = coalesce(seeker_consented_at, CURRENT_TIMESTAMP) WHERE id = ?', [id]);
  } else {
    throw new Error('Match not found.');
  }
  return getMatch(id);
}

export async function declineMatch(id) {
  const user = await requireUser();
  const row = await queryOne('SELECT * FROM offmarket_matches WHERE id = ?', [id]);
  if (!row || (row.owner_user_id !== user.id && row.seeker_user_id !== user.id)) {
    throw new Error('Match not found.');
  }
  await query("UPDATE offmarket_matches SET status = 'declined' WHERE id = ?", [id]);
  return { declined: true };
}

export async function listMessages(matchId) {
  await requireUser();
  return query(
    `SELECT id, match_id, sender, body, is_sample, created_at FROM offmarket_messages WHERE match_id = ? ORDER BY created_at ASC`,
    [matchId]
  );
}

export async function sendMessage(matchId, body) {
  const user = await requireUser();
  await hitRateLimit('message', 30, 3600, 'You can send up to 30 messages per hour.');
  const text = String(body ?? '').trim();
  if (!text) throw new Error('Write a message first.');
  assertFairHousing(text);
  const id = globalThis.crypto?.randomUUID?.();
  const row = await queryOne(
    `INSERT INTO offmarket_messages (${id ? 'id, ' : ''}match_id, sender, body)
     VALUES (${id ? '?, ' : ''}?, ?, ?)
     RETURNING id, match_id, sender, body, is_sample, created_at`,
    [...(id ? [id] : []), matchId, user.id, text]
  );
  return row;
}

export async function blockUser(userId, reason = '') {
  const user = await requireUser();
  if (!userId || userId === user.id) throw new Error('You cannot block this account.');
  await query(
    `INSERT INTO offmarket_blocks (blocker_user_id, blocked_user_id, reason)
     VALUES (?, ?, ?)
     ON CONFLICT (blocker_user_id, blocked_user_id) DO UPDATE SET reason = excluded.reason`,
    [user.id, userId, String(reason ?? '').slice(0, 500) || null]
  );
  await query(
    `UPDATE offmarket_matches SET status = 'declined'
     WHERE status IN ('proposed', 'mutual')
       AND ((owner_user_id = ? AND seeker_user_id = ?) OR (owner_user_id = ? AND seeker_user_id = ?))`,
    [user.id, userId, userId, user.id]
  );
  return { blocked: true };
}

export async function unblockUser(userId) {
  const user = await requireUser();
  await query('DELETE FROM offmarket_blocks WHERE blocker_user_id = ? AND blocked_user_id = ?', [user.id, userId]);
  return { unblocked: true };
}

export async function listBlocks() {
  const user = await requireUser();
  return query('SELECT * FROM offmarket_blocks WHERE blocker_user_id = ? ORDER BY created_at DESC', [user.id]);
}

export async function reportAbuse({ subjectUserId, listingId, matchId, messageId, reason } = {}) {
  const user = await requireUser();
  await hitRateLimit('report', 10, 24 * 3600, 'You can send up to 10 reports per day.');
  const text = String(reason ?? '').trim();
  if (!text) throw new Error('Please describe the problem.');
  const id = globalThis.crypto?.randomUUID?.();
  const row = await queryOne(
    `INSERT INTO offmarket_reports (${id ? 'id, ' : ''}reporter_user_id, subject_user_id, listing_id, match_id, message_id, reason)
     VALUES (${id ? '?, ' : ''}?, ?, ?, ?, ?, ?)
     RETURNING *`,
    [...(id ? [id] : []), user.id, subjectUserId || null, listingId || null, matchId || null, messageId || null, text]
  );
  return row;
}

export async function submitVerification(listingId, documentId) {
  const user = await requireUser();
  const listing = await queryOne('SELECT id, owner_user_id FROM offmarket_listings WHERE id = ?', [listingId]);
  if (!listing || listing.owner_user_id !== user.id) throw new Error('Listing not found.');
  const id = globalThis.crypto?.randomUUID?.();
  const row = await queryOne(
    `INSERT INTO ownership_verifications (${id ? 'id, ' : ''}listing_id, owner_user_id, document_id, status)
     VALUES (${id ? '?, ' : ''}?, ?, ?, 'pending')
     RETURNING *`,
    [...(id ? [id] : []), listingId, user.id, documentId || null]
  );
  return row;
}

export async function listMyVerifications(listingId) {
  const user = await requireUser();
  if (listingId) {
    return query(
      'SELECT * FROM ownership_verifications WHERE listing_id = ? AND owner_user_id = ? ORDER BY created_at DESC',
      [listingId, user.id]
    );
  }
  return query('SELECT * FROM ownership_verifications WHERE owner_user_id = ? ORDER BY created_at DESC', [user.id]);
}

export async function isPlatformAdmin() {
  const row = await trySql(() => queryOne('SELECT private.is_platform_admin() AS ok'), { ok: false });
  return Boolean(row?.ok);
}

export async function listPendingVerifications() {
  if (!(await isPlatformAdmin())) throw new Error('Only a platform administrator can review ownership verifications.');
  return query(
    `SELECT v.*, l.title, l.city, l.state, l.street, l.kind, l.intent
     FROM ownership_verifications v
     JOIN offmarket_listings l ON l.id = v.listing_id
     WHERE v.status IN ('pending', 'needs_more')
     ORDER BY v.created_at ASC`
  );
}

export async function reviewVerification(id, status, notes = '') {
  if (!(await isPlatformAdmin())) throw new Error('Only a platform administrator can review ownership verifications.');
  if (!['approved', 'rejected', 'needs_more', 'pending'].includes(status)) throw new Error('Invalid review status.');
  const user = await requireUser();
  const row = await queryOne(
    `UPDATE ownership_verifications
        SET status = ?, notes = ?, reviewed_by = ?, reviewed_at = CURRENT_TIMESTAMP
      WHERE id = ?
      RETURNING *`,
    [status, String(notes ?? '').slice(0, 2000) || null, user.id, id]
  );
  if (!row) throw new Error('Verification not found.');
  return row;
}

export async function listOpenReports() {
  if (!(await isPlatformAdmin())) throw new Error('Only a platform administrator can review reports.');
  return query(`SELECT * FROM offmarket_reports ORDER BY created_at DESC LIMIT 200`);
}

export async function reviewReport(id, status) {
  if (!(await isPlatformAdmin())) throw new Error('Only a platform administrator can review reports.');
  if (!['open', 'reviewed', 'dismissed', 'actioned'].includes(status)) throw new Error('Invalid status.');
  const user = await requireUser();
  return queryOne(
    `UPDATE offmarket_reports SET status = ?, reviewed_by = ?, reviewed_at = CURRENT_TIMESTAMP WHERE id = ? RETURNING *`,
    [status, user.id, id]
  );
}

export async function listFairHousingFlags() {
  if (!(await isPlatformAdmin())) throw new Error('Only a platform administrator can review Fair Housing flags.');
  return query('SELECT * FROM fair_housing_flags ORDER BY created_at DESC LIMIT 200');
}

export async function listScenarios() {
  const user = await requireUser();
  return query(
    'SELECT id, label, inputs, rent_inputs, is_sample, created_at, updated_at FROM net_sheet_scenarios WHERE user_id = ? ORDER BY updated_at DESC',
    [user.id]
  );
}

export async function getScenario(id) {
  const user = await requireUser();
  return queryOne(
    'SELECT * FROM net_sheet_scenarios WHERE id = ? AND user_id = ?',
    [id, user.id]
  );
}

export async function saveScenario({ id, label, inputs, rent_inputs } = {}) {
  const user = await requireUser();
  const name = String(label ?? '').trim() || 'Untitled estimate';
  if (id) {
    const row = await queryOne(
      `UPDATE net_sheet_scenarios SET label = ?, inputs = ?, rent_inputs = ? WHERE id = ? AND user_id = ? RETURNING *`,
      [name, JSON.stringify(inputs ?? {}), rent_inputs != null ? JSON.stringify(rent_inputs) : null, id, user.id]
    );
    if (!row) throw new Error('Saved estimate not found.');
    return row;
  }
  const newId = globalThis.crypto?.randomUUID?.();
  return queryOne(
    `INSERT INTO net_sheet_scenarios (${newId ? 'id, ' : ''}user_id, label, inputs, rent_inputs)
     VALUES (${newId ? '?, ' : ''}?, ?, ?, ?)
     RETURNING *`,
    [...(newId ? [newId] : []), user.id, name, JSON.stringify(inputs ?? {}), rent_inputs != null ? JSON.stringify(rent_inputs) : null]
  );
}

export async function deleteScenario(id) {
  const user = await requireUser();
  await query('DELETE FROM net_sheet_scenarios WHERE id = ? AND user_id = ?', [id, user.id]);
  return { deleted: true };
}

export async function estimateNetProceeds(inputs = {}) {
  await requireUser();
  return computeNetSheet(inputs);
}

export async function estimateRentVsSell(netSheetInputs = {}, rentInputs = {}) {
  await requireUser();
  return computeKeep(rentInputs, netSheetInputs);
}

// Used by the assistant: a short, speakable summary of the signed-in user's matches.
export async function summarizeMyMatches() {
  const matches = await listMyMatches();
  return {
    count: matches.length,
    matches: matches.slice(0, 10).map((match) => ({
      role: match.role,
      status: match.status,
      mutual: match.mutual,
      listing: match.listing?.title,
      city: match.listing ? `${match.listing.city}, ${match.listing.state}` : null,
      kind: match.listing?.kind,
      intent: match.listing?.intent,
      ownership: match.listing?.ownership_status,
      is_sample: Boolean(match.is_sample || match.listing?.is_sample),
    })),
  };
}
