import { jsonError } from '@/lib/payment-input';
import { clientIp, rateLimit, requireCaller } from '@/lib/server/route-guard';
import { withUser } from '@/lib/server/pg';
import { preferredOrgId } from '@/lib/server/org';
import {
  getDataSourceByCode,
  insertCodeViolations,
  listEntitiesAndPropertiesForMatching,
  recordImportBatch,
  linkEntityToProperty,
} from '@/lib/core/transparency';
import { fetchVerifiedSource, suggestEntityMatches } from '@/lib/transparency/sources';
import { createHash } from 'node:crypto';

export const runtime = 'nodejs';

export async function POST(request) {
  const { caller, response } = await requireCaller(request);
  if (response) return response;
  if (caller.demo) return jsonError('Imports are not run from the in-browser demo.', 400);
  const limited = await rateLimit(`scorecard-import:${caller.key ?? clientIp(request)}`, { max: 5, windowSeconds: 60 });
  if (limited) return limited;

  const body = await request.json().catch(() => ({}));
  const code = body.code || 'stl_city_existing_structures';
  const orgId = caller.orgId ?? (await preferredOrgId());

  try {
    const result = await withUser(
      caller.claims,
      async () => {
        const source = await getDataSourceByCode(code);
        if (!source) throw new Error('Unknown data source.');
        const fetched = await fetchVerifiedSource(source, { query: body.query });
        if (!fetched.ok) {
          const batch = await recordImportBatch({
            source_id: source.id,
            status: 'failed',
            record_count: 0,
            notes: fetched.reason,
            error_message: fetched.reason,
          });
          return { import_id: batch.id, ok: false, reason: fetched.reason, stored: 0, suggestions: [] };
        }
        const sha = createHash('sha256').update(JSON.stringify(fetched.records)).digest('hex');
        const batch = await recordImportBatch({
          source_id: source.id,
          status: 'completed',
          record_count: fetched.records.length,
          source_url: fetched.url,
          retrieved_at: fetched.retrievedAt,
          content_sha256: sha,
          notes: `Live fetch of ${source.name}`,
        });
        const mapped = fetched.records.map((row) => ({
          ...row,
          source_id: source.id,
          import_id: batch.id,
          source_url: source.homepage_url,
        }));
        const stored = source.kind === 'code_violation' ? await insertCodeViolations(mapped) : { count: 0 };
        const catalog = await listEntitiesAndPropertiesForMatching();
        const suggestions = [];
        for (const record of fetched.records.slice(0, 200)) {
          for (const suggestion of suggestEntityMatches({ record, entities: catalog.entities, properties: catalog.properties })) {
            if (suggestion.entity_id && suggestion.property_id) {
              suggestions.push(suggestion);
            } else if (suggestion.entity_id || suggestion.property_id) {
              suggestions.push({ ...suggestion, record_address: record.address, owner: record.owner_name_as_filed });
            }
          }
        }
        // Proposed links only when both sides are known; leftover suggestions are returned for the review UI.
        let proposed = 0;
        const both = suggestions.filter((s) => s.entity_id && s.property_id);
        for (const suggestion of both.slice(0, 50)) {
          await linkEntityToProperty({
            entity_id: suggestion.entity_id,
            property_id: suggestion.property_id,
            match_method: suggestion.match_method,
            evidence: suggestion.evidence,
            match_status: 'proposed',
          });
          proposed += 1;
        }
        return {
          ok: true,
          import_id: batch.id,
          retrieved_at: fetched.retrievedAt,
          source_url: fetched.url,
          fetched: fetched.records.length,
          stored: stored.count,
          proposed_matches: proposed,
          unmatched_suggestions: suggestions.length,
        };
      },
      { orgId }
    );
    return Response.json(result);
  } catch (error) {
    return jsonError(error.message || 'Import failed.', 400);
  }
}
