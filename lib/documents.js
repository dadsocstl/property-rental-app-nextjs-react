// Data access for the document library. Demo mode runs lib/core against the in-browser SQLite database;
// live mode calls the same functions as Server Actions against Supabase Postgres with RLS.
import * as remote from '@/lib/actions/documents';
import * as core from '@/lib/core/documents';
import { inspectDocumentFile, sha256Hex } from '@/lib/document-file';
import { DEMO_DATA } from '@/lib/dev';
import { unwrap } from '@/lib/remote';

export {
  ACCEPT_ATTRIBUTE,
  CATEGORY_LABELS,
  DOCUMENT_CATEGORIES,
  DOCUMENTS_BUCKET,
  MAX_DOCUMENT_BYTES,
  RECEIPT_ACCEPT,
  RECEIPT_TAX_CATEGORIES,
  SAMPLE_DOCUMENT_URL,
  SHARE_ROLES,
  TEMPLATES_MANIFEST_URL,
  categoryLabel,
  documentsHomeForRole,
  formatBytes,
  normalizeTemplateManifest,
  templateFileUrl,
} from '@/lib/documents-constants';

const live = (name) => (...args) => unwrap(remote[name](...args));
const pick = (name) => (DEMO_DATA ? core[name] : live(name));

export const listDocuments = pick('listDocuments');
export const getDocument = pick('getDocument');
export const listDocumentVersions = pick('listDocumentVersions');
export const listShareTargets = pick('listShareTargets');
export const listDocumentLinks = pick('listDocumentLinks');
export const updateDocument = pick('updateDocument');
export const softDeleteDocument = pick('softDeleteDocument');
export const restoreDocument = pick('restoreDocument');
export const shareDocument = pick('shareDocument');
export const listDocumentShares = pick('listDocumentShares');
export const revokeDocumentShare = pick('revokeDocumentShare');
export const listExpiringDocuments = pick('listExpiringDocuments');
export const receiptSummary = pick('receiptSummary');

function toBase64(bytes) {
  let binary = '';
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const chunk = 0x8000;
  for (let i = 0; i < view.length; i += chunk) {
    binary += String.fromCharCode(...view.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function readFile(file) {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const inspected = inspectDocumentFile(bytes, { declaredType: file.type, filename: file.name });
  const sha256 = await sha256Hex(bytes);
  return { bytes, ...inspected, sha256 };
}

/** Upload one file into a new library document (or, when `documentId` is set, as a new version). */
export async function uploadDocument(file, metadata = {}, { documentId, onProgress } = {}) {
  const inspected = await readFile(file);
  onProgress?.(20);
  if (DEMO_DATA) {
    const payload = {
      mime_type: inspected.mime,
      size_bytes: inspected.size,
      sha256: inspected.sha256,
      filename: inspected.filename,
      file_data: `data:${inspected.mime};base64,${toBase64(inspected.bytes)}`,
    };
    onProgress?.(70);
    const result = documentId
      ? await core.addDocumentVersion(documentId, payload)
      : await core.createDocumentRecord(metadata, payload);
    onProgress?.(100);
    return result;
  }

  const form = new FormData();
  form.set('file', file, file.name);
  form.set('metadata', JSON.stringify(metadata));
  if (documentId) form.set('documentId', documentId);

  const result = await new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/documents/upload');
    xhr.responseType = 'json';
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress?.(20 + Math.round((event.loaded / event.total) * 70));
    };
    xhr.onload = () => {
      const body = xhr.response ?? {};
      if (xhr.status >= 200 && xhr.status < 300 && body.document) resolve(body.document);
      else reject(new Error(body.error || `Upload failed (${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error('Upload failed. Check your connection and try again.'));
    xhr.send(form);
  });
  onProgress?.(100);
  return result;
}

export async function getDocumentFileUrl(id, { download = false, version } = {}) {
  if (DEMO_DATA) {
    const file = await core.getDemoFile(id, version ?? null);
    if (!file) throw new Error('No file is attached to this document.');
    if (file.kind === 'url') return { url: file.url, mime: file.mime, filename: file.filename, revoke: false };
    const url = file.data;
    return { url, mime: file.mime, filename: file.filename, revoke: false };
  }
  const params = new URLSearchParams();
  if (download) params.set('download', '1');
  if (version) params.set('version', String(version));
  const res = await fetch(`/api/documents/${id}/${download ? 'download' : 'preview'}?${params}`);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || 'Could not open the file.');
  return { url: body.url, mime: body.mime, filename: body.filename, revoke: false };
}

export async function startFromTemplate(template, format = 'docx') {
  const file = (template.files ?? []).find((f) => f.format === format) ?? template.files?.[0];
  if (!file) throw new Error('This template has no file to copy yet.');
  const href = file.path.startsWith('/') || /^https?:/i.test(file.path) ? file.path : `/templates/${file.path}`;
  const res = await fetch(href);
  if (!res.ok) throw new Error('The template file is not available yet.');
  const blob = await res.blob();
  const name = file.path.split('/').pop() || `${template.id}.${format}`;
  const type = blob.type || (format === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  const asFile = new File([blob], name, { type });
  return uploadDocument(asFile, {
    title: template.title,
    category: template.category || 'other',
    tags: ['template', template.id],
  });
}
