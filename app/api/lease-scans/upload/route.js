import { inspectDocumentFile, sha256Hex } from '@/lib/document-file';
import { jsonError } from '@/lib/payment-input';
import { preferredOrgId } from '@/lib/server/org';
import { clientIp, rateLimit, requireCaller } from '@/lib/server/route-guard';
import { sql, withUser } from '@/lib/server/pg';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { createLeaseScanRecord, deleteLeaseScan, saveLeaseScanResults } from '@/lib/core/transparency';
import { extractLeaseText } from '@/lib/transparency/extract-text';
import { suggestLeaseFlags } from '@/lib/transparency/ai';
import { scanLeaseText } from '@/lib/transparency/lease-rules';
import { LEASE_SCANS_BUCKET, MAX_LEASE_SCAN_BYTES } from '@/lib/transparency';

export const runtime = 'nodejs';

function safeName(filename) {
  const base = String(filename || 'lease').replace(/[/\\]/g, '').replace(/[^\w.\- ()]+/g, '_').slice(0, 80) || 'lease';
  return base.includes('.') ? base : `${base}.pdf`;
}

export async function POST(request) {
  const { caller, response } = await requireCaller(request);
  if (response) return response;
  if (caller.demo) return jsonError('In demo mode, scans stay in this browser. Upload a Word file on the scan page, or open the sample scan.', 400);

  const limited = await rateLimit(`lease-scan:${caller.key ?? clientIp(request)}`, { max: 10, windowSeconds: 60 });
  if (limited) return limited;

  const form = await request.formData();
  const file = form.get('file');
  if (!file || typeof file === 'string') return jsonError('Choose a PDF or Word file.', 400);
  if (file.size > MAX_LEASE_SCAN_BYTES) return jsonError('Each file must be 25 MB or smaller.', 400);
  const agreed = form.get('disclaimerAccepted') === 'true' || form.get('disclaimerAccepted') === 'on';
  if (!agreed) return jsonError('Confirm that you understand this is not legal advice.', 400);

  const bytes = new Uint8Array(await file.arrayBuffer());
  let inspected;
  try {
    inspected = inspectDocumentFile(bytes, { declaredType: file.type, filename: file.name });
  } catch (error) {
    return jsonError(error.message, 400);
  }
  if (!['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'].includes(inspected.mime)) {
    return jsonError('Upload a PDF or a Word document (.docx).', 400);
  }

  const sha256 = await sha256Hex(bytes);
  const id = crypto.randomUUID();
  const filename = safeName(file.name);
  const storagePath = `${caller.userId}/${id}/${filename}`;
  const orgId = caller.orgId ?? (await preferredOrgId());

  let recordCreated = false;
  const supabase = await createSupabaseServerClient();
  try {
    const record = await withUser(
      caller.claims,
      () => createLeaseScanRecord({
        id,
        title: filename,
        file_name: filename,
        mime_type: inspected.mime,
        size_bytes: inspected.size,
        sha256,
        storage_path: storagePath,
        disclaimer_accepted_at: new Date().toISOString(),
      }),
      { orgId }
    );
    recordCreated = true;

    const { error } = await supabase.storage.from(LEASE_SCANS_BUCKET).upload(storagePath, bytes, {
      contentType: inspected.mime,
      upsert: false,
    });
    if (error) throw new Error(error.message);

    let extracted = '';
    let status = 'extracted';
    let errorMessage = null;
    try {
      extracted = await extractLeaseText({ buffer: Buffer.from(bytes), mimeType: inspected.mime, fileName: filename });
    } catch (err) {
      status = 'failed';
      errorMessage = err.message;
    }

    const rules = scanLeaseText(extracted);
    let flags = rules.flags;
    let llmUsed = false;
    if (status !== 'failed' && extracted) {
      const llm = await suggestLeaseFlags({ text: extracted, existingRuleIds: flags.map((f) => f.rule_id) });
      if (llm.ok && llm.flags.length) {
        flags = [...flags, ...llm.flags];
        llmUsed = true;
      }
      status = 'scanned';
    }

    const scan = await withUser(
      caller.claims,
      async () => {
        const saved = await saveLeaseScanResults(record.id, {
          extracted_text: extracted || null,
          flags,
          rules_version: rules.rules_version,
          llm_used: llmUsed,
          status,
          error_message: errorMessage,
        });
        await sql.one('SELECT private.log_access(?, ?::jsonb)', [
          'lease-scan:upload',
          JSON.stringify({ scan_id: record.id, flags: flags.length, llm: llmUsed, mime: inspected.mime }),
        ]);
        return saved;
      },
      { orgId }
    );
    return Response.json({ scan });
  } catch (error) {
    if (recordCreated) {
      try {
        const { error: removalError } = await supabase.storage.from(LEASE_SCANS_BUCKET).remove([storagePath]);
        if (removalError) throw removalError;
        await withUser(caller.claims, () => deleteLeaseScan(id), { orgId });
      } catch {
        return jsonError('The upload failed and cleanup could not be completed. The scan record was retained for safe cleanup.', 500);
      }
    }
    return jsonError(error.message || 'Could not scan the lease.', 400);
  }
}
