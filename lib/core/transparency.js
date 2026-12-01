import { currentUser, query, queryOne, transaction } from '@/lib/db';
import { summarizeFees, compareListings } from '@/lib/transparency/fees';

const SAMPLE_ENTITY_IDS = ['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002'];
const MANAGERS = new Set(['admin', 'landlord']);

async function requireUser() {
  const user = await currentUser();
  if (!user) throw new Error('You must be signed in to do that');
  return user;
}

function requireManager(user) {
  if (!MANAGERS.has(user.role)) throw new Error('Only property managers can do that');
  return user;
}

const ENTITY_SELECT = `e.id, e.legal_name, e.dba, e.entity_type, e.formation_state, e.sos_file_number,
  e.mailing_street, e.mailing_city, e.mailing_state, e.mailing_zip, e.claimed_org_id, e.notes, e.is_sample,
  e.created_at, e.updated_at`;

export async function listDataSources() {
  return query(
    `SELECT id, code, name, jurisdiction, kind, homepage_url, access_url, documentation_url,
            access_mode, live_fetch_verified, last_verified_on, verification_notes, is_enabled
       FROM data_sources ORDER BY name`
  );
}

export async function getDataSourceByCode(code) {
  return queryOne(`SELECT * FROM data_sources WHERE code = ?`, [code]);
}

export async function listManagementEntities({ q } = {}) {
  const term = String(q ?? '').trim();
  const rows = term
    ? await query(
        `SELECT ${ENTITY_SELECT}
         FROM management_entities e
         WHERE lower(e.legal_name) LIKE ? OR lower(coalesce(e.dba, '')) LIKE ?
         ORDER BY e.is_sample DESC, e.legal_name`,
        [`%${term.toLowerCase()}%`, `%${term.toLowerCase()}%`]
      )
    : await query(`SELECT ${ENTITY_SELECT} FROM management_entities e ORDER BY e.is_sample DESC, e.legal_name`);
  const aliases = rows.length
    ? await query(
        `SELECT entity_id, alias, alias_kind, is_sample FROM entity_aliases WHERE entity_id IN (${rows.map(() => '?').join(',')})`,
        rows.map((r) => r.id)
      )
    : [];
  const metrics = rows.length
    ? await query(
        `SELECT id, entity_id, metric_key, window_start, window_end, as_of, status,
                value_numeric, value_label, unit, sample_size, methodology, provenance, is_sample
           FROM scorecard_metrics
          WHERE entity_id IN (${rows.map(() => '?').join(',')})
          ORDER BY as_of DESC`,
        rows.map((r) => r.id)
      )
    : [];
  const metricRows = metrics;
  const byEntity = new Map();
  for (const alias of aliases) {
    const list = byEntity.get(alias.entity_id) ?? [];
    list.push(alias);
    byEntity.set(alias.entity_id, list);
  }
  const metricsBy = new Map();
  for (const metric of metricRows) {
    const list = metricsBy.get(metric.entity_id) ?? [];
    if (!list.some((m) => m.metric_key === metric.metric_key)) list.push(metric);
    metricsBy.set(metric.entity_id, list);
  }
  return rows.map((entity) => ({
    ...entity,
    aliases: byEntity.get(entity.id) ?? [],
    metrics: metricsBy.get(entity.id) ?? [],
  }));
}

export async function getManagementEntity(id) {
  const entity = await queryOne(`SELECT ${ENTITY_SELECT} FROM management_entities e WHERE e.id = ?`, [id]);
  if (!entity) return null;
  const [aliases, links, metrics, disputes, violations, filings, sources] = await Promise.all([
    query(`SELECT id, alias, alias_kind, notes, is_sample FROM entity_aliases WHERE entity_id = ? ORDER BY alias`, [id]),
    query(
      `SELECT l.id, l.property_id, l.org_id, l.match_status, l.match_method, l.confidence, l.evidence,
              l.reviewed_at, l.is_sample, p.name AS property_name, p.street, p.city, p.state, p.listing_status
         FROM entity_property_links l
         JOIN properties p ON p.id = l.property_id
        WHERE l.entity_id = ?
        ORDER BY l.match_status, p.name`,
      [id]
    ),
    query(
      `SELECT id, metric_key, window_start, window_end, as_of, status, value_numeric, value_label,
              unit, sample_size, methodology, provenance, is_sample, updated_at
         FROM scorecard_metrics WHERE entity_id = ? ORDER BY metric_key, as_of DESC`,
      [id]
    ),
    query(
      `SELECT id, metric_id, status, claim, response, is_public_response, responded_at, is_sample, created_at
         FROM scorecard_disputes WHERE entity_id = ? ORDER BY created_at DESC`,
      [id]
    ),
    query(
      `SELECT v.id, v.external_id, v.address, v.city, v.state, v.owner_name_as_filed, v.violation_type,
              v.violation_item, v.severity, v.status, v.inspected_on, v.source_url, v.is_sample,
              s.name AS source_name, s.homepage_url, s.last_verified_on
         FROM code_violations v
         JOIN data_sources s ON s.id = v.source_id
        WHERE v.entity_id = ?
        ORDER BY v.inspected_on DESC, v.id DESC`,
      [id]
    ),
    query(
      `SELECT f.id, f.external_id, f.case_number, f.court, f.filing_type, f.plaintiff_name_as_filed,
              f.filing_date, f.disposition, f.address, f.source_url, f.geographic_only, f.is_sample,
              s.name AS source_name, s.homepage_url, s.last_verified_on
         FROM eviction_filings f
         JOIN data_sources s ON s.id = f.source_id
        WHERE f.entity_id = ? AND f.geographic_only = FALSE
        ORDER BY f.filing_date DESC, f.id DESC`,
      [id]
    ),
    listDataSources(),
  ]);
  const latest = [];
  for (const metric of metrics) {
    if (!latest.some((m) => m.metric_key === metric.metric_key)) latest.push(metric);
  }
  return { ...entity, aliases, links, metrics: latest, all_metrics: metrics, disputes, violations, filings, sources };
}

export async function getScorecardForProperty(propertyId) {
  const links = await query(
    `SELECT l.entity_id, l.match_status, l.match_method, l.evidence, l.is_sample, e.legal_name, e.dba, e.is_sample AS entity_is_sample
       FROM entity_property_links l
       JOIN management_entities e ON e.id = l.entity_id
      WHERE l.property_id = ? AND l.match_status = 'confirmed'`,
    [propertyId]
  );
  if (!links.length) return { property_id: propertyId, entities: [] };
  const entities = [];
  for (const link of links) {
    const entity = await getManagementEntity(link.entity_id);
    if (entity) entities.push({ ...entity, link });
  }
  return { property_id: propertyId, entities };
}

export async function listPendingMatches() {
  const user = requireManager(await requireUser());
  const rows = await query(
    `SELECT l.id, l.entity_id, l.property_id, l.match_status, l.match_method, l.confidence, l.evidence,
            l.is_sample, e.legal_name, e.dba, p.name AS property_name, p.street, p.city, p.state
       FROM entity_property_links l
       JOIN management_entities e ON e.id = l.entity_id
       JOIN properties p ON p.id = l.property_id
      WHERE l.match_status IN ('proposed', 'in_review', 'disputed')
      ORDER BY l.created_at DESC`
  );
  return { user, rows };
}

export async function upsertManagementEntity(input) {
  const user = requireManager(await requireUser());
  const legalName = String(input?.legal_name ?? '').trim();
  if (!legalName) throw new Error('Enter the legal name of the company or LLC.');
  if (input?.id) {
    const row = await queryOne(
      `UPDATE management_entities
          SET legal_name = ?, dba = ?, entity_type = ?, formation_state = ?, sos_file_number = ?,
              mailing_street = ?, mailing_city = ?, mailing_state = ?, mailing_zip = ?, notes = ?
        WHERE id = ?
      RETURNING id`,
      [
        legalName, input.dba || null, input.entity_type || 'llc', input.formation_state || null,
        input.sos_file_number || null, input.mailing_street || null, input.mailing_city || null,
        input.mailing_state || null, input.mailing_zip || null, input.notes || null, input.id,
      ]
    );
    if (!row) throw new Error('Entity not found or you cannot edit it.');
    return { id: row.id, message: 'Entity updated.' };
  }
  const row = await queryOne(
    `INSERT INTO management_entities (legal_name, dba, entity_type, formation_state, sos_file_number,
        mailing_street, mailing_city, mailing_state, mailing_zip, claimed_org_id, notes, is_sample)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, FALSE)
     RETURNING id`,
    [
      legalName, input.dba || null, input.entity_type || 'llc', input.formation_state || null,
      input.sos_file_number || null, input.mailing_street || null, input.mailing_city || null,
      input.mailing_state || null, input.mailing_zip || null, user.org_id || null, input.notes || null,
    ]
  );
  if (input.alias) {
    await query(
      `INSERT INTO entity_aliases (entity_id, alias, alias_kind, is_sample) VALUES (?, ?, 'dba', FALSE)`,
      [row.id, String(input.alias).trim()]
    );
  }
  return { id: row.id, message: 'Entity created. Link it to properties and review matches before they appear as confirmed.' };
}

export async function reviewEntityLink({ id, match_status, evidence }) {
  requireManager(await requireUser());
  const user = await currentUser();
  if (!['confirmed', 'rejected', 'in_review', 'disputed', 'proposed'].includes(match_status)) {
    throw new Error('Choose a valid review decision.');
  }
  const row = await queryOne(
    `UPDATE entity_property_links
        SET match_status = ?, evidence = COALESCE(?, evidence), reviewed_by = ?, reviewed_at = CURRENT_TIMESTAMP
      WHERE id = ?
    RETURNING id, entity_id`,
    [match_status, evidence || null, user.id, id]
  );
  if (!row) throw new Error('Match not found or you cannot review it.');
  if (match_status === 'confirmed' && typeof window === 'undefined') {
    await query(`SELECT private.refresh_entity_metrics(?)`, [row.entity_id]);
  }
  return { id: row.id, message: `Match marked ${match_status}.` };
}

export async function linkEntityToProperty({ entity_id, property_id, match_method = 'manual', evidence, match_status = 'proposed' }) {
  const user = requireManager(await requireUser());
  if (match_status === 'confirmed' && match_method !== 'manual' && match_method !== 'sample_seed') {
    throw new Error('Automated matches stay proposed until a person reviews them.');
  }
  const row = await queryOne(
    `INSERT INTO entity_property_links (entity_id, property_id, match_status, match_method, evidence, created_by, is_sample)
     VALUES (?, ?, ?, ?, ?, ?, FALSE)
     ON CONFLICT (entity_id, property_id) DO UPDATE SET
       match_method = EXCLUDED.match_method,
       evidence = COALESCE(EXCLUDED.evidence, entity_property_links.evidence)
     RETURNING id`,
    [entity_id, property_id, match_status === 'confirmed' && match_method === 'manual' ? 'in_review' : 'proposed', match_method, evidence || null, user.id]
  );
  // Manual confirm is a two-step: create as in_review unless the caller later uses reviewEntityLink.
  if (match_status === 'confirmed' && match_method === 'manual') {
    return reviewEntityLink({ id: row.id, match_status: 'confirmed', evidence });
  }
  return { id: row.id, message: 'Proposed match saved for review.' };
}

export async function refreshEntityMetrics(entityId, windowDays = 365) {
  requireManager(await requireUser());
  if (typeof window !== 'undefined') return { message: 'Demo scorecards use the figures already on the sample records.' };
  await query(`SELECT private.refresh_entity_metrics(?, ?)`, [entityId, windowDays]);
  return { message: 'Scorecard metrics refreshed from in-app records and imported public data.' };
}

export async function fileScorecardDispute({ entity_id, metric_id, claim }) {
  const user = requireManager(await requireUser());
  const text = String(claim ?? '').trim();
  if (text.length < 10) throw new Error('Explain what is inaccurate and why.');
  const row = await queryOne(
    `INSERT INTO scorecard_disputes (entity_id, metric_id, org_id, filed_by, claim, status, is_sample)
     VALUES (?, ?, ?, ?, ?, 'open', FALSE) RETURNING id`,
    [entity_id, metric_id || null, user.org_id || null, user.id, text]
  );
  return { id: row.id, message: 'Dispute submitted. It is visible to your organization until you publish a response.' };
}

export async function respondToScorecardDispute({ id, response, is_public_response = true, status = 'responded' }) {
  requireManager(await requireUser());
  const user = await currentUser();
  const text = String(response ?? '').trim();
  if (text.length < 5) throw new Error('Enter a response.');
  const row = await queryOne(
    `UPDATE scorecard_disputes
        SET response = ?, is_public_response = ?, status = ?, responded_by = ?, responded_at = CURRENT_TIMESTAMP
      WHERE id = ?
    RETURNING id`,
    [text, Boolean(is_public_response), status, user.id, id]
  );
  if (!row) throw new Error('Dispute not found or you cannot respond.');
  return { id: row.id, message: is_public_response ? 'Response published on the scorecard.' : 'Response saved privately.' };
}

export async function listListingFees(propertyId) {
  return query(
    `SELECT id, org_id, property_id, unit_id, name, category, amount_cents, refundable, refund_policy,
            required, applies_when, sort_order, is_active, is_sample, created_at
       FROM listing_fees
      WHERE property_id = ? AND is_active = TRUE
      ORDER BY sort_order, category, name`,
    [propertyId]
  );
}

export async function listManagedListingFees(propertyId) {
  requireManager(await requireUser());
  return query(
    `SELECT id, org_id, property_id, unit_id, name, category, amount_cents, refundable, refund_policy,
            required, applies_when, sort_order, is_active, is_sample, created_at
       FROM listing_fees
      WHERE property_id = ?
      ORDER BY sort_order, category, name`,
    [propertyId]
  );
}

export async function getFeeBreakdown(property) {
  const id = property?._id ?? property?.id;
  if (!id) return summarizeFees({ property, fees: [] });
  const fees = await listListingFees(id);
  return summarizeFees({ property, fees });
}

export async function compareSavedListingFees(properties) {
  const entries = [];
  for (const property of properties ?? []) {
    const id = property._id ?? property.id;
    const fees = id ? await listListingFees(id) : [];
    entries.push({ property, fees });
  }
  return compareListings(entries);
}

export async function upsertListingFee(input) {
  requireManager(await requireUser());
  const name = String(input?.name ?? '').trim();
  if (!name) throw new Error('Enter a fee name.');
  if (!['monthly_mandatory', 'monthly_conditional', 'one_time'].includes(input?.category)) {
    throw new Error('Choose a fee category.');
  }
  const amount = Number(input.amount_cents);
  if (!Number.isFinite(amount) || amount < 0) throw new Error('Enter a non-negative amount.');
  if (input.id) {
    const row = await queryOne(
      `UPDATE listing_fees
          SET name = ?, category = ?, amount_cents = ?, refundable = ?, refund_policy = ?,
              required = ?, applies_when = ?, sort_order = ?, is_active = ?, unit_id = ?
        WHERE id = ?
      RETURNING id`,
      [
        name, input.category, Math.round(amount), Boolean(input.refundable), input.refund_policy || null,
        input.required !== false, input.applies_when || null, Number(input.sort_order || 0),
        input.is_active !== false, input.unit_id || null, input.id,
      ]
    );
    if (!row) throw new Error('Fee not found or you cannot edit it.');
    return { id: row.id, message: 'Fee updated.' };
  }
  if (!input.property_id) throw new Error('Choose a property.');
  const row = await queryOne(
    `INSERT INTO listing_fees (property_id, unit_id, name, category, amount_cents, refundable, refund_policy,
        required, applies_when, sort_order, is_active, is_sample)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, FALSE)
     RETURNING id`,
    [
      input.property_id, input.unit_id || null, name, input.category, Math.round(amount),
      Boolean(input.refundable), input.refund_policy || null, input.required !== false,
      input.applies_when || null, Number(input.sort_order || 0), input.is_active !== false,
    ]
  );
  return { id: row.id, message: 'Fee added to the listing.' };
}

export async function deleteListingFee(id) {
  requireManager(await requireUser());
  const row = await queryOne(`DELETE FROM listing_fees WHERE id = ? RETURNING id`, [id]);
  if (!row) throw new Error('Fee not found or you cannot remove it.');
  return { message: 'Fee removed.' };
}

export async function listDepositLedger({ leaseId, propertyId } = {}) {
  await requireUser();
  if (leaseId) {
    return query(
      `SELECT d.id, d.lease_id, d.tenant_id, d.property_id, d.unit_id, d.kind, d.amount_cents, d.occurred_on,
              d.notes, d.is_sample, t.first_name, t.last_name, u.name AS unit_name, p.name AS property_name,
              l.deposit_cents, l.start_date, l.end_date, l.status AS lease_status
         FROM deposit_ledger d
         JOIN leases l ON l.id = d.lease_id
         LEFT JOIN tenants t ON t.id = d.tenant_id
         LEFT JOIN units u ON u.id = d.unit_id
         LEFT JOIN properties p ON p.id = d.property_id
        WHERE d.lease_id = ?
        ORDER BY d.occurred_on, d.id`,
      [leaseId]
    );
  }
  return query(
    `SELECT d.id, d.lease_id, d.tenant_id, d.property_id, d.unit_id, d.kind, d.amount_cents, d.occurred_on,
            d.notes, d.is_sample, t.first_name, t.last_name, u.name AS unit_name, p.name AS property_name,
            l.deposit_cents, l.start_date, l.end_date, l.status AS lease_status
       FROM deposit_ledger d
       JOIN leases l ON l.id = d.lease_id
       LEFT JOIN tenants t ON t.id = d.tenant_id
       LEFT JOIN units u ON u.id = d.unit_id
       LEFT JOIN properties p ON p.id = d.property_id
      ${propertyId ? 'WHERE d.property_id = ?' : ''}
      ORDER BY d.occurred_on DESC, d.id DESC`,
    propertyId ? [propertyId] : []
  );
}

export async function addDepositEvent(input) {
  requireManager(await requireUser());
  const user = await currentUser();
  if (!input?.lease_id) throw new Error('Choose a lease.');
  if (!['collected', 'returned', 'withheld', 'interest', 'other'].includes(input.kind)) {
    throw new Error('Choose a deposit event type.');
  }
  const amount = Number(input.amount_cents);
  if (!Number.isFinite(amount) || amount < 0) throw new Error('Enter a non-negative amount.');
  if (!input.occurred_on) throw new Error('Enter the date.');
  const row = await queryOne(
    `INSERT INTO deposit_ledger (lease_id, kind, amount_cents, occurred_on, notes, is_sample, created_by)
     VALUES (?, ?, ?, ?, ?, FALSE, ?) RETURNING id, property_id`,
    [input.lease_id, input.kind, Math.round(amount), input.occurred_on, input.notes || null, user.id]
  );
  const link = row?.property_id
    ? await queryOne(
        `SELECT entity_id FROM entity_property_links WHERE property_id = ? AND match_status = 'confirmed' LIMIT 1`,
        [row.property_id]
      )
    : null;
  if (link?.entity_id && typeof window === 'undefined') await query(`SELECT private.refresh_entity_metrics(?)`, [link.entity_id]);
  return { id: row.id, message: 'Deposit event recorded.' };
}

export async function listLeaseScans() {
  const user = await requireUser();
  return query(
    `SELECT id, title, file_name, mime_type, size_bytes, status, rules_version, llm_used, is_sample,
            disclaimer_accepted_at, created_at, updated_at,
            (SELECT count(*) FROM lease_scan_flags f WHERE f.scan_id = lease_scans.id) AS flag_count
       FROM lease_scans
      WHERE user_id = ?
      ORDER BY created_at DESC`,
    [user.id]
  );
}

export async function getLeaseScan(id) {
  const user = await requireUser();
  const scan = await queryOne(
    `SELECT id, user_id, org_id, property_id, title, file_name, mime_type, size_bytes, sha256, storage_path,
            extracted_text, status, rules_version, llm_used, error_message, disclaimer_accepted_at,
            is_sample, created_at, updated_at
       FROM lease_scans WHERE id = ?`,
    [id]
  );
  if (!scan || scan.user_id !== user.id) return null;
  const flags = await query(
    `SELECT id, rule_id, severity, title, explanation, excerpt, clause_citation, source, char_start, char_end
       FROM lease_scan_flags WHERE scan_id = ?
       ORDER BY CASE severity WHEN 'high' THEN 1 WHEN 'medium' THEN 2 WHEN 'low' THEN 3 ELSE 4 END, id`,
    [id]
  );
  return { ...scan, flags };
}

export async function createLeaseScanRecord(input) {
  const user = await requireUser();
  if (!input?.disclaimer_accepted_at) throw new Error('Confirm that you understand this is not legal advice.');
  const row = await queryOne(
    `INSERT INTO lease_scans (id, user_id, org_id, property_id, title, file_name, mime_type, size_bytes,
        sha256, storage_path, status, disclaimer_accepted_at, is_sample)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'uploaded', ?, FALSE)
     RETURNING id, storage_path`,
    [
      input.id, user.id, user.org_id || null, input.property_id || null,
      String(input.title || input.file_name || 'Lease').slice(0, 200),
      input.file_name, input.mime_type, input.size_bytes, input.sha256, input.storage_path,
      input.disclaimer_accepted_at,
    ]
  );
  return row;
}

export async function saveLeaseScanResults(id, { extracted_text, flags, rules_version, llm_used, status, error_message }) {
  const user = await requireUser();
  const scan = await queryOne(`SELECT id, user_id FROM lease_scans WHERE id = ?`, [id]);
  if (!scan || scan.user_id !== user.id) throw new Error('Scan not found.');
  await transaction(async ({ run }) => {
    await run(
      `UPDATE lease_scans
          SET extracted_text = ?, status = ?, rules_version = ?, llm_used = ?, error_message = ?
        WHERE id = ? AND user_id = ?`,
      [extracted_text ?? null, status, rules_version || null, Boolean(llm_used), error_message || null, id, user.id]
    );
    await run(`DELETE FROM lease_scan_flags WHERE scan_id = ?`, [id]);
    for (const flag of flags ?? []) {
      await run(
        `INSERT INTO lease_scan_flags (scan_id, rule_id, severity, title, explanation, excerpt, clause_citation, source, char_start, char_end)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id, flag.rule_id, flag.severity, flag.title, flag.explanation, flag.excerpt || null,
          flag.clause_citation || null, flag.source || 'rules', flag.char_start ?? null, flag.char_end ?? null,
        ]
      );
    }
  });
  return getLeaseScan(id);
}

export async function deleteLeaseScan(id) {
  const user = await requireUser();
  const row = await queryOne(`DELETE FROM lease_scans WHERE id = ? AND user_id = ? RETURNING storage_path`, [id, user.id]);
  if (!row) throw new Error('Scan not found.');
  return { storage_path: row.storage_path, message: 'Scan deleted.' };
}

export async function recordImportBatch(input) {
  const user = requireManager(await requireUser());
  const row = await queryOne(
    `INSERT INTO public_record_imports (source_id, org_id, imported_by, status, record_count, source_url,
        retrieved_at, content_sha256, notes, error_message, is_sample, finished_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, FALSE, CURRENT_TIMESTAMP)
     RETURNING id`,
    [
      input.source_id, user.org_id || null, user.id, input.status || 'completed', Number(input.record_count || 0),
      input.source_url || null, input.retrieved_at || null, input.content_sha256 || null,
      input.notes || null, input.error_message || null,
    ]
  );
  return row;
}

export async function insertCodeViolations(rows) {
  requireManager(await requireUser());
  let count = 0;
  for (const row of rows ?? []) {
    const saved = await queryOne(
      `INSERT INTO code_violations (
          source_id, import_id, entity_id, property_id, external_id, parcel_id, address, city, state, postal_code,
          owner_name_as_filed, violation_type, violation_item, severity, status, inspected_on, resolved_on,
          source_url, raw, is_sample
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, FALSE)
        ON CONFLICT (source_id, external_id) DO UPDATE SET
          entity_id = COALESCE(code_violations.entity_id, EXCLUDED.entity_id),
          property_id = COALESCE(code_violations.property_id, EXCLUDED.property_id),
          address = EXCLUDED.address, status = EXCLUDED.status, raw = EXCLUDED.raw, updated_at = CURRENT_TIMESTAMP
        RETURNING id`,
      [
        row.source_id, row.import_id || null, row.entity_id || null, row.property_id || null, row.external_id,
        row.parcel_id || null, row.address || null, row.city || null, row.state || null, row.postal_code || null,
        row.owner_name_as_filed || null, row.violation_type || null, row.violation_item || null,
        row.severity || null, row.status || null, row.inspected_on || null, row.resolved_on || null,
        row.source_url || null, typeof row.raw === 'string' ? row.raw : JSON.stringify(row.raw ?? {}),
      ]
    );
    if (saved) count += 1;
  }
  return { count };
}

export async function listEntitiesAndPropertiesForMatching() {
  requireManager(await requireUser());
  const [entityRows, aliasRows, properties] = await Promise.all([
    query(`SELECT id, legal_name, dba, is_sample FROM management_entities ORDER BY legal_name`),
    query(`SELECT entity_id, alias FROM entity_aliases`),
    query(`SELECT id, name, street, city, state, zipcode FROM properties ORDER BY name`),
  ]);
  const byId = new Map(entityRows.map((e) => [e.id, { ...e, aliases: [] }]));
  for (const alias of aliasRows) byId.get(alias.entity_id)?.aliases.push(alias);
  return { entities: [...byId.values()], properties };
}

export { SAMPLE_ENTITY_IDS };
