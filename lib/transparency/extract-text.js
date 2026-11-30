import 'server-only';

// PDF via unpdf (serverless-friendly pdf.js). DOCX via mammoth, already a dependency.

const MAX_BYTES = 25 * 1024 * 1024;

export async function extractLeaseText({ buffer, mimeType, fileName }) {
  if (!buffer?.length) throw new Error('The file is empty.');
  if (buffer.length > MAX_BYTES) throw new Error('Each file must be 25 MB or smaller.');
  const name = String(fileName ?? '').toLowerCase();
  const mime = String(mimeType ?? '');
  if (mime === 'application/pdf' || name.endsWith('.pdf')) {
    const { extractText, getDocumentProxy } = await import('unpdf');
    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    const { text } = await extractText(pdf, { mergePages: true });
    return String(text ?? '').trim();
  }
  if (mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' || name.endsWith('.docx')) {
    const mammoth = await import('mammoth');
    const result = await mammoth.extractRawText({ buffer: Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer) });
    return String(result.value ?? '').trim();
  }
  throw new Error('Upload a PDF or a Word document (.docx).');
}
