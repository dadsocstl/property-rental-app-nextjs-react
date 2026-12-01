import { isEmbeddingConfigured } from '@/lib/ai/provider';
import { publicErrorMessage } from '@/lib/server/errors';
import { sql, withUser } from '@/lib/server/pg';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { extractText } from '@/lib/workflows/extract-text';
import { json, requireRole } from '@/lib/workflows/http';
import { start } from '@/lib/workflows/index';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const KINDS = ['lease', 'building_rules', 'faq', 'policy'];

/**
 * Index a lease or building rules for the assistant (multipart). Fields: title, source_kind, property_id?,
 * lease_id?, replace?, and one of file (PDF/DOCX/TXT/MD), text, or document_id (a document-library row the
 * manager can read; downloaded with the manager's own session). The scope is checked as the manager under RLS
 * before anything is embedded; text is processed in memory only.
 */
export async function POST(request) {
  const { caller, response } = await requireRole('manager');
  if (response) return response;
  if (!isEmbeddingConfigured()) return json({ error: 'Embeddings are not configured (AI_EMBEDDING_API_KEY or AI_API_KEY)' }, 503);
  const form = await request.formData().catch(() => null);
  if (!form) return json({ error: 'Send multipart/form-data' }, 400);
  const sourceKind = String(form.get('source_kind') ?? 'building_rules');
  if (!KINDS.includes(sourceKind)) return json({ error: 'Unknown document kind' }, 400);
  let title = String(form.get('title') ?? '').trim().slice(0, 200);
  let propertyId = String(form.get('property_id') ?? '').trim() || null;
  let leaseId = Number(form.get('lease_id')) || null;
  const documentId = String(form.get('document_id') ?? '').trim() || null;
  const replace = form.get('replace') === 'true';
  try {
    let text = String(form.get('text') ?? '');
    let fileName = null;
    const file = form.get('file');
    const scope = await withUser(
      caller.claims,
      async () => {
        let doc = null;
        if (documentId) {
          doc = await sql.one('SELECT id, title, storage_path, mime_type, property_id, lease_id FROM public.documents WHERE id = ?::uuid AND deleted_at IS NULL', [documentId]);
          if (!doc) throw new Error('Document not found');
          title ||= doc.title;
          propertyId ||= doc.property_id;
          leaseId ||= doc.lease_id;
        }
        if (leaseId) {
          const lease = await sql.one('SELECT l.id, u.property_id FROM public.leases l JOIN public.units u ON u.id = l.unit_id WHERE l.id = ?', [leaseId]);
          if (!lease) throw new Error('Lease not found');
          propertyId = lease.property_id;
        }
        if (propertyId) {
          const ok = await sql.one('SELECT 1 AS ok FROM public.properties WHERE id = ?::uuid AND id IN (SELECT private.managed_property_ids())', [propertyId]);
          if (!ok) throw new Error('You do not manage that property');
        } else if (caller.role !== 'admin') {
          throw new Error('Only administrators can add organization-wide documents');
        }
        if (sourceKind === 'lease' && !leaseId) throw new Error('A lease document needs a lease');
        if (replace && title) {
          await sql.run(
            `DELETE FROM public.document_chunks WHERE title = ? AND property_id IS NOT DISTINCT FROM ?::uuid AND lease_id IS NOT DISTINCT FROM ?::bigint`,
            [title, propertyId, leaseId]
          );
        }
        return { orgId: await sql.one('SELECT private.current_org_id() AS id').then((r) => r.id), doc };
      },
      { orgId: caller.orgId }
    );
    if (scope.doc?.storage_path) {
      const supabase = await createSupabaseServerClient();
      const { data, error } = await supabase.storage.from('documents').download(scope.doc.storage_path);
      if (error) throw new Error('Could not read that document from the library');
      text = await extractText({ buffer: Buffer.from(await data.arrayBuffer()), mimeType: scope.doc.mime_type, fileName: scope.doc.storage_path });
    } else if (file && typeof file === 'object' && file.size > 0) {
      fileName = String(file.name ?? '').slice(0, 200);
      text = await extractText({ buffer: Buffer.from(await file.arrayBuffer()), mimeType: file.type, fileName });
      title ||= fileName.replace(/\.[a-z0-9]+$/i, '');
    }
    if (!title) return json({ error: 'Give the document a title' }, 400);
    if (text.trim().length < 20) return json({ error: 'No readable text found (scanned PDFs need OCR first)' }, 400);
    const run = await start(
      {
        workflow: 'document_ingest', orgId: scope.orgId, propertyId, trigger: 'manual',
        key: `ingest:${caller.userId}:${Date.now()}`, subjectTable: documentId ? 'documents' : null, subjectId: documentId,
        input: { title, source_kind: sourceKind, property_id: propertyId, lease_id: leaseId, document_id: documentId, uploaded_by: caller.userId, file_name: fileName },
      },
      { ephemeral: { text: text.slice(0, 2_000_000) } }
    );
    if (run.status !== 'succeeded') return json({ error: run.error ?? 'Indexing did not finish; it will retry automatically' }, 502);
    return json({ ok: true, ...run.output });
  } catch (error) {
    return json({ error: publicErrorMessage(error) }, 400);
  }
}
