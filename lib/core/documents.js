import { currentUser, query, queryOne, transaction } from '@/lib/db';
import { CATEGORY_IDS, SAMPLE_DOCUMENT_URL } from '@/lib/documents-constants';

const SELECT = `
  d.id, d.owner_user_id, d.category, d.title, d.tags, d.property_id, d.unit_id, d.lease_id,
  d.work_order_id, d.payment_id, d.project_id, d.milestone_id, d.storage_path, d.mime_type,
  d.size_bytes, d.sha256, d.current_version, d.vendor_name, d.amount_cents, d.receipt_date,
  d.tax_category, d.payment_method, d.expires_on, d.deleted_at, d.deleted_by, d.is_sample,
  d.created_at, d.updated_at, p.name AS property_name, u.name AS unit_name,
  l.start_date AS lease_start, l.end_date AS lease_end
`;

const FROM = `
  FROM documents d
  LEFT JOIN properties p ON p.id = d.property_id
  LEFT JOIN units u ON u.id = d.unit_id
  LEFT JOIN leases l ON l.id = d.lease_id
`;

function isBrowser() {
  return typeof window !== 'undefined';
}

async function requireUser() {
  const user = await currentUser();
  if (!user) throw new Error('You must be signed in to do that');
  return user;
}

const MANAGERS = new Set(['admin', 'landlord']);
const CONTRACTORS = new Set(['contractor', 'subcontractor', 'inspector']);

function parseTags(value) {
  if (Array.isArray(value)) return value.map((t) => String(t).trim()).filter(Boolean);
  if (typeof value === 'string' && value) {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) return parsed.map((t) => String(t).trim()).filter(Boolean);
    } catch {
      return value.split(',').map((t) => t.trim()).filter(Boolean);
    }
  }
  return [];
}

function tagsJson(tags) {
  return JSON.stringify(parseTags(tags).slice(0, 20).map((t) => t.slice(0, 40)));
}

function shape(row) {
  if (!row) return null;
  return {
    ...row,
    tags: parseTags(row.tags),
    is_sample: Boolean(row.is_sample),
    size_bytes: row.size_bytes == null ? null : Number(row.size_bytes),
    amount_cents: row.amount_cents == null ? null : Number(row.amount_cents),
    current_version: Number(row.current_version ?? 1),
  };
}

function like(term) {
  return `%${term.toLowerCase().replaceAll('\\', '').replaceAll('%', '\\%').replaceAll('_', '\\_')}%`;
}

async function tenantScopeIds(user) {
  const tenant = await queryOne('SELECT id FROM tenants WHERE user_id = ? OR lower(email) = lower(?) LIMIT 1', [
    user.id,
    user.email,
  ]);
  if (!tenant) return { unitIds: [], leaseIds: [], propertyIds: [], workOrderIds: [], paymentIds: [] };
  const leases = await query('SELECT id, unit_id FROM leases WHERE tenant_id = ?', [tenant.id]);
  const unitIds = leases.map((l) => l.unit_id).filter(Boolean);
  const units = unitIds.length
    ? await query(`SELECT id, property_id FROM units WHERE id IN (${unitIds.map(() => '?').join(',')})`, unitIds)
    : [];
  const workOrders = await query('SELECT id FROM work_orders WHERE tenant_id = ?', [tenant.id]);
  const payments = unitIds.length
    ? await query(
        `SELECT p.id FROM payments p JOIN rent_charges c ON c.id = p.charge_id JOIN leases l ON l.id = c.lease_id WHERE l.tenant_id = ?`,
        [tenant.id]
      )
    : [];
  return {
    unitIds,
    leaseIds: leases.map((l) => l.id),
    propertyIds: units.map((u) => u.property_id).filter(Boolean),
    workOrderIds: workOrders.map((w) => w.id),
    paymentIds: payments.map((p) => p.id),
  };
}

async function contractorProjectIds(user) {
  try {
    // Escrow projects the caller works on (project_members links contractor records, not users).
    const rows = await query(
      'SELECT DISTINCT pm.project_id FROM project_members pm JOIN contractors c ON c.id = pm.contractor_id WHERE c.user_id = ?',
      [user.id]
    );
    return rows.map((r) => r.project_id);
  } catch {
    return [];
  }
}

async function sharedIds(user) {
  const rows = await query(
    'SELECT document_id FROM document_shares WHERE grantee_user_id = ? OR grantee_role = ?',
    [user.id, user.role]
  );
  return rows.map((r) => r.document_id);
}

function inList(ids) {
  return ids.length ? ids.map(() => '?').join(',') : null;
}

export async function listDocuments(filters = {}) {
  const user = await requireUser();
  const includeDeleted = Boolean(filters.includeDeleted) && (MANAGERS.has(user.role) || filters.mineOnly);
  const where = [];
  const params = [];
  if (!includeDeleted) {
    where.push('d.deleted_at IS NULL');
  } else if (filters.onlyDeleted) {
    where.push('d.deleted_at IS NOT NULL');
  }
  if (filters.category && CATEGORY_IDS.includes(filters.category)) {
    where.push('d.category = ?');
    params.push(filters.category);
  }
  if (filters.propertyId) {
    where.push('d.property_id = ?');
    params.push(filters.propertyId);
  }
  if (filters.unitId) {
    where.push('d.unit_id = ?');
    params.push(filters.unitId);
  }
  if (filters.leaseId) {
    where.push('d.lease_id = ?');
    params.push(filters.leaseId);
  }
  if (filters.projectId) {
    where.push('d.project_id = ?');
    params.push(filters.projectId);
  }
  if (filters.from) {
    where.push('COALESCE(d.receipt_date, substr(d.created_at, 1, 10)) >= ?');
    params.push(filters.from);
  }
  if (filters.to) {
    where.push('COALESCE(d.receipt_date, substr(d.created_at, 1, 10)) <= ?');
    params.push(filters.to);
  }
  const term = String(filters.q ?? '').trim();
  if (term) {
    where.push('(lower(d.title) LIKE ? OR lower(d.tags) LIKE ? OR lower(COALESCE(d.vendor_name, \'\')) LIKE ?)');
    const needle = like(term);
    params.push(needle, needle, needle);
  }

  if (isBrowser()) {
    // Extra ABAC for the demo database (no RLS). Live Postgres enforces this in policies.
    if (user.role === 'tenant') {
      const scope = await tenantScopeIds(user);
      const shared = await sharedIds(user);
      const parts = ['d.owner_user_id = ?'];
      const extra = [user.id];
      if (scope.unitIds.length) {
        parts.push(`d.unit_id IN (${inList(scope.unitIds)})`);
        extra.push(...scope.unitIds);
      }
      if (scope.leaseIds.length) {
        parts.push(`d.lease_id IN (${inList(scope.leaseIds)})`);
        extra.push(...scope.leaseIds);
      }
      if (scope.propertyIds.length) {
        parts.push(`d.property_id IN (${inList(scope.propertyIds)})`);
        extra.push(...scope.propertyIds);
      }
      if (scope.workOrderIds.length) {
        parts.push(`d.work_order_id IN (${inList(scope.workOrderIds)})`);
        extra.push(...scope.workOrderIds);
      }
      if (scope.paymentIds.length) {
        parts.push(`d.payment_id IN (${inList(scope.paymentIds)})`);
        extra.push(...scope.paymentIds);
      }
      if (shared.length) {
        parts.push(`d.id IN (${inList(shared)})`);
        extra.push(...shared);
      }
      where.push(`(${parts.join(' OR ')})`);
      params.push(...extra);
    } else if (CONTRACTORS.has(user.role)) {
      const projects = await contractorProjectIds(user);
      const shared = await sharedIds(user);
      const parts = ['d.owner_user_id = ?'];
      const extra = [user.id];
      if (projects.length) {
        parts.push(`d.project_id IN (${inList(projects)})`);
        extra.push(...projects);
      }
      if (shared.length) {
        parts.push(`d.id IN (${inList(shared)})`);
        extra.push(...shared);
      }
      where.push(`(${parts.join(' OR ')})`);
      params.push(...extra);
    }
  }

  const sql = `SELECT ${SELECT} ${FROM} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY d.created_at DESC`;
  return (await query(sql, params)).map(shape);
}

export async function getDocument(id) {
  await requireUser();
  const row = await queryOne(`SELECT ${SELECT} ${FROM} WHERE d.id = ?`, [id]);
  return shape(row);
}

export async function listDocumentVersions(id) {
  await requireUser();
  const doc = await getDocument(id);
  if (!doc) return [];
  const rows = await query(
    `SELECT v.id, v.document_id, v.version, v.storage_path, v.mime_type, v.size_bytes, v.sha256,
            v.original_filename, v.uploaded_by, v.created_at, pr.username AS uploaded_by_name
     FROM document_versions v
     LEFT JOIN profiles pr ON pr.id = v.uploaded_by
     WHERE v.document_id = ?
     ORDER BY v.version DESC`,
    [id]
  );
  return rows.map((r) => ({ ...r, size_bytes: Number(r.size_bytes) }));
}

export async function listShareTargets() {
  await requireUser();
  return query(
    `SELECT id, username, email FROM profiles WHERE id IS NOT NULL ORDER BY lower(username)`
  );
}

export async function listDocumentLinks() {
  await requireUser();
  const [properties, units, leases] = await Promise.all([
    query('SELECT id, name FROM properties ORDER BY name'),
    query('SELECT u.id, u.name, u.property_id, p.name AS property_name FROM units u LEFT JOIN properties p ON p.id = u.property_id ORDER BY p.name, u.name'),
    query(
      `SELECT l.id, l.unit_id, u.name AS unit_name, p.name AS property_name, t.first_name, t.last_name
       FROM leases l JOIN units u ON u.id = l.unit_id JOIN properties p ON p.id = u.property_id
       LEFT JOIN tenants t ON t.id = l.tenant_id
       WHERE l.status = 'active' ORDER BY p.name, u.name`
    ),
  ]);
  return { properties, units, leases };
}

function cleanMeta(input = {}) {
  const category = String(input.category ?? 'other');
  if (!CATEGORY_IDS.includes(category)) throw new Error('Choose a valid document category.');
  const title = String(input.title ?? '').trim();
  if (!title) throw new Error('Give the document a title.');
  if (title.length > 200) throw new Error('The title must be 200 characters or fewer.');
  const emptyToNull = (v) => {
    if (v == null || v === '') return null;
    return v;
  };
  const cents = input.amountCents ?? input.amount_cents;
  return {
    category,
    title,
    tags: tagsJson(input.tags ?? []),
    property_id: emptyToNull(input.propertyId ?? input.property_id),
    unit_id: emptyToNull(input.unitId ?? input.unit_id),
    lease_id: emptyToNull(input.leaseId ?? input.lease_id),
    work_order_id: emptyToNull(input.workOrderId ?? input.work_order_id),
    payment_id: emptyToNull(input.paymentId ?? input.payment_id),
    project_id: emptyToNull(input.projectId ?? input.project_id),
    milestone_id: emptyToNull(input.milestoneId ?? input.milestone_id),
    vendor_name: emptyToNull(String(input.vendorName ?? input.vendor_name ?? '').trim())?.slice(0, 200) ?? null,
    amount_cents: cents == null || cents === '' ? null : Math.max(0, Math.round(Number(cents))),
    receipt_date: emptyToNull(input.receiptDate ?? input.receipt_date),
    tax_category: emptyToNull(input.taxCategory ?? input.tax_category)?.slice(0, 80) ?? null,
    payment_method: emptyToNull(input.paymentMethod ?? input.payment_method)?.slice(0, 40) ?? null,
    expires_on: emptyToNull(input.expiresOn ?? input.expires_on),
  };
}

const META_COLUMNS = [
  'category', 'title', 'tags', 'property_id', 'unit_id', 'lease_id', 'work_order_id', 'payment_id',
  'project_id', 'milestone_id', 'vendor_name', 'amount_cents', 'receipt_date', 'tax_category',
  'payment_method', 'expires_on',
];

export async function createDocumentRecord(input, file = null) {
  const user = await requireUser();
  const meta = cleanMeta(input);
  const id = input.id || crypto.randomUUID();
  const now = new Date().toISOString();
  const version = file ? 1 : 0;
  const storagePath = file?.storage_path ?? (file ? `${id}/1/${file.filename ?? 'document'}` : null);
  await transaction(async ({ run, get }) => {
    await run(
      `INSERT INTO documents (
         id, owner_user_id, category, title, tags, property_id, unit_id, lease_id, work_order_id, payment_id,
         project_id, milestone_id, storage_path, mime_type, size_bytes, sha256, current_version,
         vendor_name, amount_cents, receipt_date, tax_category, payment_method, expires_on, is_sample, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id, user.id, meta.category, meta.title, meta.tags, meta.property_id, meta.unit_id, meta.lease_id,
        meta.work_order_id, meta.payment_id, meta.project_id, meta.milestone_id, storagePath,
        file?.mime_type ?? null, file?.size_bytes ?? null, file?.sha256 ?? null, version,
        meta.vendor_name, meta.amount_cents, meta.receipt_date, meta.tax_category, meta.payment_method,
        meta.expires_on, 0, now, now,
      ]
    );
    if (file) {
      await run(
        `INSERT INTO document_versions (
           id, document_id, version, storage_path, mime_type, size_bytes, sha256, original_filename, uploaded_by, created_at
           ${file.file_data != null ? ', file_data' : ''}
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?${file.file_data != null ? ', ?' : ''})`,
        [
          crypto.randomUUID(), id, version, storagePath, file.mime_type, file.size_bytes, file.sha256,
          file.filename ?? null, user.id, now,
          ...(file.file_data != null ? [file.file_data] : []),
        ]
      );
    }
    return get('SELECT id FROM documents WHERE id = ?', [id]);
  });
  return getDocument(id);
}

export async function addDocumentVersion(documentId, file) {
  const user = await requireUser();
  const doc = await getDocument(documentId);
  if (!doc) throw new Error('Document not found.');
  if (doc.deleted_at) throw new Error('Restore the document before adding a new version.');
  const nextVersion = doc.current_version + 1;
  const now = new Date().toISOString();
  const storagePath = file.storage_path ?? `${documentId}/${nextVersion}/${file.filename ?? 'document'}`;
  await transaction(async ({ run }) => {
    await run(
      `INSERT INTO document_versions (
         id, document_id, version, storage_path, mime_type, size_bytes, sha256, original_filename, uploaded_by, created_at
         ${file.file_data != null ? ', file_data' : ''}
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?${file.file_data != null ? ', ?' : ''})`,
      [
        crypto.randomUUID(), documentId, nextVersion, storagePath, file.mime_type, file.size_bytes, file.sha256,
        file.filename ?? null, user.id, now,
        ...(file.file_data != null ? [file.file_data] : []),
      ]
    );
    // Live Postgres has a trigger that copies the latest version onto the document. The demo database does it here.
    if (isBrowser()) {
      await run(
        `UPDATE documents SET current_version = ?, storage_path = ?, mime_type = ?, size_bytes = ?, sha256 = ?, updated_at = ? WHERE id = ?`,
        [nextVersion, storagePath, file.mime_type, file.size_bytes, file.sha256, now, documentId]
      );
    }
  });
  return getDocument(documentId);
}

export async function updateDocument(id, input) {
  await requireUser();
  const existing = await getDocument(id);
  if (!existing) throw new Error('Document not found.');
  const meta = cleanMeta({ ...existing, ...input, tags: input.tags ?? existing.tags });
  const sets = META_COLUMNS.map((col) => `${col} = ?`).join(', ');
  const params = META_COLUMNS.map((col) => meta[col]);
  params.push(id);
  await query(`UPDATE documents SET ${sets} WHERE id = ?`, params);
  return getDocument(id);
}

export async function softDeleteDocument(id) {
  const user = await requireUser();
  const existing = await getDocument(id);
  if (!existing) throw new Error('Document not found.');
  const now = new Date().toISOString();
  const changed = await transaction(async ({ run }) =>
    run('UPDATE documents SET deleted_at = ?, deleted_by = ? WHERE id = ? AND deleted_at IS NULL', [now, user.id, id])
  );
  if (!changed) throw new Error('Document not found or already in the trash.');
  return { message: 'Moved to the trash.' };
}

export async function restoreDocument(id) {
  await requireUser();
  const changed = await transaction(async ({ run }) =>
    run('UPDATE documents SET deleted_at = NULL, deleted_by = NULL WHERE id = ? AND deleted_at IS NOT NULL', [id])
  );
  if (!changed) throw new Error('Document not found or is not in the trash.');
  return { message: 'Document restored.' };
}

export async function shareDocument(id, { userId, role, canWrite = false } = {}) {
  const user = await requireUser();
  const doc = await getDocument(id);
  if (!doc) throw new Error('Document not found.');
  if (!userId && !role) throw new Error('Choose a person or a role to share with.');
  if (userId && role) throw new Error('Share with either a person or a role, not both.');
  await transaction(async ({ run }) => {
    if (userId) await run('DELETE FROM document_shares WHERE document_id = ? AND grantee_user_id = ?', [id, userId]);
    else await run('DELETE FROM document_shares WHERE document_id = ? AND grantee_role = ?', [id, role]);
    await run(
      `INSERT INTO document_shares (id, document_id, grantee_user_id, grantee_role, can_write, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [crypto.randomUUID(), id, userId || null, role || null, canWrite ? 1 : 0, user.id, new Date().toISOString()]
    );
  });
  return { message: 'Sharing updated.' };
}

export async function listDocumentShares(id) {
  await requireUser();
  const doc = await getDocument(id);
  if (!doc) return [];
  return query(
    `SELECT s.id, s.grantee_user_id, s.grantee_role, s.can_write, s.created_at, s.created_by,
            p.username AS grantee_name, p.email AS grantee_email
     FROM document_shares s
     LEFT JOIN profiles p ON p.id = s.grantee_user_id
     WHERE s.document_id = ?
     ORDER BY s.created_at`,
    [id]
  );
}

export async function revokeDocumentShare(shareId) {
  await requireUser();
  const changed = await transaction(async ({ run }) => run('DELETE FROM document_shares WHERE id = ?', [shareId]));
  if (!changed) throw new Error('Share not found.');
  return { message: 'Share removed.' };
}

export async function listExpiringDocuments({ days = 60 } = {}) {
  await requireUser();
  const horizon = new Date();
  horizon.setDate(horizon.getDate() + Number(days));
  const horizonIso = horizon.toISOString().slice(0, 10);
  const today = new Date().toISOString().slice(0, 10);
  const rows = await query(
    `SELECT ${SELECT} ${FROM}
     WHERE d.deleted_at IS NULL AND d.expires_on IS NOT NULL AND d.expires_on <= ?
     ORDER BY d.expires_on`,
    [horizonIso]
  );
  return rows.map((row) => {
    const doc = shape(row);
    return { ...doc, expired: doc.expires_on < today };
  });
}

export async function receiptSummary(filters = {}) {
  const rows = (await listDocuments({ ...filters, category: 'receipt' })).filter((d) => !d.deleted_at);
  const byMonth = new Map();
  const byCategory = new Map();
  const byProperty = new Map();
  for (const row of rows) {
    const month = (row.receipt_date || row.created_at || '').slice(0, 7) || 'unknown';
    const cat = row.tax_category || 'uncategorized';
    const property = row.property_name || 'Unassigned';
    const amount = row.amount_cents ?? 0;
    byMonth.set(month, (byMonth.get(month) ?? 0) + amount);
    byCategory.set(cat, (byCategory.get(cat) ?? 0) + amount);
    byProperty.set(property, (byProperty.get(property) ?? 0) + amount);
  }
  const toList = (map) => [...map.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([key, amount_cents]) => ({ key, amount_cents }));
  return {
    receipts: rows,
    totalCents: rows.reduce((s, r) => s + (r.amount_cents ?? 0), 0),
    byMonth: toList(byMonth),
    byCategory: toList(byCategory),
    byProperty: toList(byProperty),
  };
}

export async function getDemoFile(documentId, version = null) {
  if (!isBrowser()) return null;
  await requireUser();
  const doc = await getDocument(documentId);
  if (!doc) return null;
  const row = version
    ? await queryOne('SELECT * FROM document_versions WHERE document_id = ? AND version = ?', [documentId, version])
    : await queryOne('SELECT * FROM document_versions WHERE document_id = ? ORDER BY version DESC LIMIT 1', [documentId]);
  if (!row) {
    if (doc.is_sample && (doc.storage_path || '').startsWith('/')) {
      return { kind: 'url', url: doc.storage_path || SAMPLE_DOCUMENT_URL, mime: doc.mime_type, filename: doc.title };
    }
    return null;
  }
  if (row.file_data) {
    return { kind: 'data', data: row.file_data, mime: row.mime_type, filename: row.original_filename || doc.title };
  }
  if (row.storage_path?.startsWith('/')) {
    return { kind: 'url', url: row.storage_path, mime: row.mime_type, filename: row.original_filename || doc.title };
  }
  return null;
}

export { SAMPLE_DOCUMENT_URL };
