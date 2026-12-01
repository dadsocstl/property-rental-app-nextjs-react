// Shared document-library constants (safe for the browser and the server).

export const DOCUMENT_CATEGORIES = [
  ['lease', 'Lease'],
  ['application', 'Application'],
  ['id_verification', 'ID / verification'],
  ['receipt', 'Receipt'],
  ['invoice', 'Invoice'],
  ['lien_waiver', 'Lien waiver'],
  ['insurance_coi', 'Insurance (COI)'],
  ['w9', 'W-9'],
  ['permit', 'Permit'],
  ['inspection', 'Inspection'],
  ['contract', 'Contract'],
  ['change_order', 'Change order'],
  ['notice', 'Notice'],
  ['other', 'Other'],
];

export const CATEGORY_LABELS = Object.fromEntries(DOCUMENT_CATEGORIES);
export const CATEGORY_IDS = DOCUMENT_CATEGORIES.map(([id]) => id);

export const RECEIPT_TAX_CATEGORIES = [
  ['repairs', 'Repairs and maintenance'],
  ['supplies', 'Supplies'],
  ['utilities', 'Utilities'],
  ['insurance', 'Insurance'],
  ['professional', 'Professional services'],
  ['travel', 'Travel'],
  ['rent', 'Rent'],
  ['other', 'Other'],
];

export const MAX_DOCUMENT_BYTES = 25 * 1024 * 1024; // 25 MiB, matches the Storage bucket limit

export const ALLOWED_MIME_TYPES = {
  'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/heic': 'heic',
  'image/heif': 'heif',
};

export const ACCEPT_ATTRIBUTE = [
  'application/pdf',
  '.pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.docx',
  'image/jpeg',
  'image/png',
  'image/heic',
  'image/heif',
  '.jpg',
  '.jpeg',
  '.png',
  '.heic',
  '.heif',
].join(',');

export const RECEIPT_ACCEPT = 'image/*,.pdf,application/pdf,.heic,.heif';

export const SHARE_ROLES = [
  ['landlord', 'Landlords'],
  ['tenant', 'Tenants'],
  ['contractor', 'Contractors'],
  ['subcontractor', 'Subcontractors'],
  ['admin', 'Administrators'],
];

export const DOCUMENTS_BUCKET = 'documents';
export const TEMPLATES_MANIFEST_URL = '/templates/manifest.json';
export const SAMPLE_DOCUMENT_URL = '/samples/sample-document.pdf';

export function categoryLabel(id) {
  return CATEGORY_LABELS[id] ?? id;
}

export function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}

export function documentsHomeForRole(role) {
  if (role === 'admin' || role === 'landlord') return '/admin/documents';
  if (role === 'contractor' || role === 'subcontractor') return '/contractor/documents';
  return '/renter#documents';
}

/**
 * Normalize a templates manifest. Accepted shapes:
 *   { version, templates: [{ id, title, category, roles, description, files: [{ format|type, path }], pdf, docx, preview }] }
 *   or a bare array of those objects.
 */
export function normalizeTemplateManifest(raw) {
  const list = Array.isArray(raw) ? raw : raw?.templates;
  if (!Array.isArray(list)) return [];
  const aliases = { insurance_COI: 'insurance_coi', insurance_coi: 'insurance_coi', 'W-9': 'w9', w9: 'w9', 'id/verification': 'id_verification' };
  return list
    .map((item) => {
      if (!item || !item.id || !item.title) return null;
      const files = [];
      const add = (format, path) => {
        if (path) files.push({ format: String(format).toLowerCase(), path: String(path).replace(/^\/+/, '') });
      };
      if (Array.isArray(item.files)) {
        for (const file of item.files) {
          const path = file?.path ?? file?.file ?? file?.href;
          const format = (file?.format ?? file?.type ?? (typeof path === 'string' ? path.split('.').pop() : '')).toLowerCase();
          add(format, path);
        }
      } else if (item.files && typeof item.files === 'object') {
        for (const [format, path] of Object.entries(item.files)) add(format, path);
      }
      add('pdf', item.pdf);
      add('docx', item.docx);
      add('preview', item.preview);
      const rawCategory = item.category;
      const category = CATEGORY_IDS.includes(rawCategory) ? rawCategory : (aliases[rawCategory] ?? 'other');
      const seen = new Set();
      const unique = files.filter((f) => {
        const key = `${f.format}:${f.path}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      return {
        id: String(item.id),
        title: String(item.title),
        category,
        roles: Array.isArray(item.roles) ? item.roles.map(String) : [],
        description: item.description ? String(item.description) : '',
        files: unique,
      };
    })
    .filter(Boolean);
}

export function templateFileUrl(path) {
  if (!path) return '';
  if (/^https?:\/\//i.test(path) || path.startsWith('/')) return path;
  return `/templates/${path}`;
}
