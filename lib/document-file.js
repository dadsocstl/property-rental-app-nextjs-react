// File-type checks for the document library. Runs in the browser (pre-flight) and on the server (enforcement).
import { ALLOWED_MIME_TYPES, MAX_DOCUMENT_BYTES } from '@/lib/documents-constants';

const PDF = [0x25, 0x50, 0x44, 0x46]; // %PDF
const JPEG = [0xff, 0xd8, 0xff];
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const ZIP = [0x50, 0x4b, 0x03, 0x04];

function startsWith(bytes, sig, offset = 0) {
  return sig.every((b, i) => bytes[offset + i] === b);
}

function ascii(bytes, start, length) {
  return String.fromCharCode(...bytes.subarray(start, start + length));
}

function includesAscii(bytes, text) {
  const needle = new TextEncoder().encode(text);
  outer: for (let i = 0; i <= bytes.length - needle.length; i += 1) {
    for (let j = 0; j < needle.length; j += 1) {
      if (bytes[i + j] !== needle[j]) continue outer;
    }
    return true;
  }
  return false;
}

function looksLikeHeic(bytes) {
  // ISO BMFF: bytes 4-8 are 'ftyp', then a brand such as heic / heif / mif1 / msf1.
  if (bytes.length < 12) return false;
  if (ascii(bytes, 4, 4) !== 'ftyp') return false;
  const brand = ascii(bytes, 8, 4).toLowerCase();
  return ['heic', 'heif', 'mif1', 'msf1', 'heix', 'hevc'].includes(brand) || includesAscii(bytes.subarray(8, 24), 'heic') || includesAscii(bytes.subarray(8, 24), 'heif');
}

function looksLikeDocx(bytes) {
  if (!startsWith(bytes, ZIP)) return false;
  // A DOCX is a ZIP that contains the WordprocessingML document part.
  return includesAscii(bytes, 'word/document') || includesAscii(bytes, 'wordprocessingml');
}

const BY_DECLARED = {
  'application/pdf': (bytes) => startsWith(bytes, PDF),
  'image/jpeg': (bytes) => startsWith(bytes, JPEG),
  'image/png': (bytes) => startsWith(bytes, PNG),
  'image/heic': looksLikeHeic,
  'image/heif': looksLikeHeic,
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': looksLikeDocx,
};

export function sniffMime(bytes, declaredType = '') {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (startsWith(view, PDF)) return 'application/pdf';
  if (startsWith(view, JPEG)) return 'image/jpeg';
  if (startsWith(view, PNG)) return 'image/png';
  if (looksLikeHeic(view)) return declaredType === 'image/heif' ? 'image/heif' : 'image/heic';
  if (looksLikeDocx(view)) return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  return null;
}

/**
 * Returns `{ mime }` when the file is an allowed PDF, DOCX, JPEG, PNG or HEIC under the size limit,
 * otherwise throws an Error with a user-facing message.
 */
export function inspectDocumentFile(bytes, { declaredType = '', filename = '', maxBytes = MAX_DOCUMENT_BYTES } = {}) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (!view.byteLength) throw new Error('The file is empty.');
  if (view.byteLength > maxBytes) throw new Error('Each file must be 25 MB or smaller.');
  const declared = String(declaredType || '').toLowerCase();
  const sniffed = sniffMime(view, declared);
  if (!sniffed || !ALLOWED_MIME_TYPES[sniffed]) {
    throw new Error('Upload a PDF, a Word document (.docx), or a receipt photo (JPG, PNG or HEIC).');
  }
  if (declared && ALLOWED_MIME_TYPES[declared] && declared !== sniffed) {
    // Trust the bytes over a mismatched Content-Type (e.g. application/octet-stream is fine; pdf declared as png is not).
    if (declared !== 'application/octet-stream') {
      throw new Error('The file contents do not match its type. Upload a PDF, DOCX, JPG, PNG or HEIC.');
    }
  }
  return { mime: sniffed, size: view.byteLength, filename: filename || 'document' };
}

export async function sha256Hex(bytes) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const digest = await crypto.subtle.digest('SHA-256', view);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function extensionForMime(mime) {
  return ALLOWED_MIME_TYPES[mime] ?? 'bin';
}
