import 'server-only';
import { inflateRawSync } from 'node:zlib';

// Text extraction for retrieval ingestion: PDF (unpdf / pdf.js, serverless-friendly), DOCX (reads
// word/document.xml from the zip with node:zlib, no extra dependency), and plain text / Markdown.

const MAX_BYTES = 15 * 1024 * 1024;

function readZipEntry(buffer, wanted) {
  // End of central directory record (last 64 KB).
  let eocd = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65557); i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Not a valid .docx file');
  const count = buffer.readUInt16LE(eocd + 10);
  let offset = buffer.readUInt32LE(eocd + 16);
  for (let n = 0; n < count; n += 1) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) break;
    const method = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer.toString('utf8', offset + 46, offset + 46 + nameLength);
    if (name === wanted) {
      const localNameLength = buffer.readUInt16LE(localOffset + 26);
      const localExtraLength = buffer.readUInt16LE(localOffset + 28);
      const start = localOffset + 30 + localNameLength + localExtraLength;
      const data = buffer.subarray(start, start + compressedSize);
      if (method === 0) return data;
      if (method === 8) return inflateRawSync(data, { maxOutputLength: 50 * 1024 * 1024 });
      throw new Error('Unsupported .docx compression');
    }
    offset += 46 + nameLength + extraLength + commentLength;
  }
  throw new Error('The .docx has no document body');
}

const decodeXml = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

export function docxToText(buffer) {
  const xml = readZipEntry(buffer, 'word/document.xml').toString('utf8');
  return decodeXml(
    xml
      .replace(/<w:tab\/>/g, '\t')
      .replace(/<w:br[^>]*\/>/g, '\n')
      .replace(/<\/w:p>/g, '\n')
      .replace(/<[^>]+>/g, '')
  );
}

export async function extractText({ buffer, mimeType, fileName }) {
  if (buffer.length > MAX_BYTES) throw new Error('File is too large to index (15 MB max)');
  const name = String(fileName ?? '').toLowerCase();
  if (mimeType === 'application/pdf' || name.endsWith('.pdf')) {
    const { extractText: pdfText, getDocumentProxy } = await import('unpdf');
    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    const { text } = await pdfText(pdf, { mergePages: true });
    return String(text ?? '');
  }
  if (mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' || name.endsWith('.docx')) {
    return docxToText(buffer);
  }
  if (/^text\//.test(mimeType ?? '') || /\.(txt|md|markdown)$/.test(name)) return buffer.toString('utf8');
  throw new Error('Upload a PDF, DOCX, TXT or Markdown file');
}
