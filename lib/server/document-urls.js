import 'server-only';
import { getDocument, listDocumentVersions } from '@/lib/core/documents';
import { DOCUMENTS_BUCKET } from '@/lib/documents-constants';
import { jsonError } from '@/lib/payment-input';
import { clientIp, rateLimit, requireCaller } from '@/lib/server/route-guard';
import { preferredOrgId } from '@/lib/server/org';
import { sql, withUser } from '@/lib/server/pg';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export async function signedDocumentResponse(request, { params, download }) {
  const { caller, response } = await requireCaller(request);
  if (response) return response;
  if (caller.demo && !caller.claims) return jsonError('In demo mode, files are opened from this browser.', 400);
  const limited = await rateLimit(`docs-read:${caller.key ?? clientIp(request)}`, { max: 60, windowSeconds: 60 });
  if (limited) return limited;

  const { id } = await params;
  const version = request.nextUrl.searchParams.get('version');
  const orgId = caller.orgId ?? (await preferredOrgId());

  try {
    const payload = await withUser(
      caller.claims,
      async () => {
        const doc = await getDocument(id);
        if (!doc) throw new Error('Document not found.');
        const versions = await listDocumentVersions(id);
        const chosen = version ? versions.find((v) => String(v.version) === String(version)) : versions[0];
        const path = chosen?.storage_path || doc.storage_path;
        if (!path) throw new Error('No file is attached to this document.');
        const supabase = await createSupabaseServerClient();
        const options = download ? { download: chosen?.original_filename || doc.title } : {};
        const { data, error } = await supabase.storage.from(DOCUMENTS_BUCKET).createSignedUrl(path, 60, options);
        const url = data?.signedUrl;
        if ((!url || error) && doc.is_sample) {
          await sql.one('SELECT private.log_access(?, ?::jsonb)', [
            download ? 'documents:download' : 'documents:preview',
            JSON.stringify({ document_id: doc.id, version: chosen?.version ?? doc.current_version, fallback: 'sample' }),
          ]);
          return {
            url: '/samples/sample-document.pdf',
            mime: chosen?.mime_type || doc.mime_type || 'application/pdf',
            filename: chosen?.original_filename || doc.title,
          };
        }
        if (error || !url) throw new Error(error?.message || 'Could not create a download link.');
        await sql.one('SELECT private.log_access(?, ?::jsonb)', [
          download ? 'documents:download' : 'documents:preview',
          JSON.stringify({ document_id: doc.id, version: chosen?.version ?? doc.current_version }),
        ]);
        return {
          url,
          mime: chosen?.mime_type || doc.mime_type,
          filename: chosen?.original_filename || doc.title,
        };
      },
      { orgId }
    );
    return Response.json(payload);
  } catch (error) {
    return jsonError(error.message || 'Could not open the file.', 400);
  }
}
