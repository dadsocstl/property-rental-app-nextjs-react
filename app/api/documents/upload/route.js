import { addDocumentVersion, createDocumentRecord, getDocument, softDeleteDocument } from '@/lib/core/documents';
import { extensionForMime, inspectDocumentFile, sha256Hex } from '@/lib/document-file';
import { DOCUMENTS_BUCKET, MAX_DOCUMENT_BYTES } from '@/lib/documents-constants';
import { jsonError } from '@/lib/payment-input';
import { preferredOrgId } from '@/lib/server/org';
import { clientIp, rateLimit, requireCaller } from '@/lib/server/route-guard';
import { sql, withUser } from '@/lib/server/pg';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export const runtime = 'nodejs';

function safeName(filename, mime) {
  const base =
    String(filename || 'document')
      .replace(/[/\\]/g, '')
      .replace(/[^\w.\- ()]+/g, '_')
      .slice(0, 80) || 'document';
  return base.includes('.') ? base : `${base}.${extensionForMime(mime)}`;
}

export async function POST(request) {
  const { caller, response } = await requireCaller(request);
  if (response) return response;
  if (caller.demo) return jsonError('In demo mode, uploads stay in this browser.', 400);
  const limited = await rateLimit(`docs-upload:${caller.key ?? clientIp(request)}`, { max: 30, windowSeconds: 60 });
  if (limited) return limited;

  const form = await request.formData();
  const file = form.get('file');
  if (!file || typeof file === 'string') return jsonError('Choose a file to upload.', 400);
  if (file.size > MAX_DOCUMENT_BYTES) return jsonError('Each file must be 25 MB or smaller.', 400);

  let metadata = {};
  const rawMeta = form.get('metadata');
  if (typeof rawMeta === 'string' && rawMeta) {
    try {
      metadata = JSON.parse(rawMeta);
    } catch {
      return jsonError('The document details were not valid.', 400);
    }
  }
  const documentId = typeof form.get('documentId') === 'string' && form.get('documentId') ? form.get('documentId') : null;

  const bytes = new Uint8Array(await file.arrayBuffer());
  let inspected;
  try {
    inspected = inspectDocumentFile(bytes, { declaredType: file.type, filename: file.name });
  } catch (error) {
    return jsonError(error.message, 400);
  }
  const sha256 = await sha256Hex(bytes);
  const filename = safeName(file.name, inspected.mime);
  const orgId = caller.orgId ?? (await preferredOrgId());

  try {
    const document = await withUser(
      caller.claims,
      async () => {
        const currentOrg = (await sql.one('SELECT private.current_org_id() AS id'))?.id;
        if (!currentOrg) throw new Error('No organization is selected for this upload.');
        const supabase = await createSupabaseServerClient();
        const fileInfo = { mime_type: inspected.mime, size_bytes: inspected.size, sha256, filename };

        if (documentId) {
          const existing = await getDocument(documentId);
          if (!existing) throw new Error('Document not found.');
          const version = Number(existing.current_version || 0) + 1;
          const path = `${currentOrg}/${documentId}/${version}/${filename}`;
          const { error } = await supabase.storage.from(DOCUMENTS_BUCKET).upload(path, bytes, {
            contentType: inspected.mime,
            upsert: false,
          });
          if (error) throw new Error(error.message);
          const doc = await addDocumentVersion(documentId, { ...fileInfo, storage_path: path });
          await sql.one('SELECT private.log_access(?, ?::jsonb)', [
            'documents:upload',
            JSON.stringify({ document_id: documentId, version, size: inspected.size, mime: inspected.mime }),
          ]);
          return doc;
        }

        const id = crypto.randomUUID();
        const path = `${currentOrg}/${id}/1/${filename}`;
        // The storage policy looks up the document row, so the metadata must exist first.
        const doc = await createDocumentRecord({ ...metadata, id }, { ...fileInfo, storage_path: path });
        const { error } = await supabase.storage.from(DOCUMENTS_BUCKET).upload(path, bytes, {
          contentType: inspected.mime,
          upsert: false,
        });
        if (error) {
          try {
            await softDeleteDocument(id);
          } catch {}
          throw new Error(error.message);
        }
        await sql.one('SELECT private.log_access(?, ?::jsonb)', [
          'documents:upload',
          JSON.stringify({ document_id: id, version: 1, size: inspected.size, mime: inspected.mime }),
        ]);
        return doc;
      },
      { orgId }
    );
    return Response.json({ document });
  } catch (error) {
    return jsonError(error.message || 'Could not store the file.', 400);
  }
}
