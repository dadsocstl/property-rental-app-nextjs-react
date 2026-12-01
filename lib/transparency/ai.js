import 'server-only';
import { generateJson, isAiConfigured } from '@/lib/ai/provider';

// Optional model pass for the lease scanner, on the shared provider gateway from ai-workflows (lib/ai/provider.js:
// AI_PROVIDER, AI_API_KEY, AI_BASE_URL, AI_MODEL, AI_TIMEOUT_MS). Output is schema-validated and retried there.

const LEASE_FLAGS_SCHEMA = {
  type: 'object',
  properties: {
    flags: {
      type: 'array',
      maxItems: 30,
      items: {
        type: 'object',
        properties: {
          rule_id: { type: 'string', maxLength: 80 },
          severity: { type: 'string', enum: ['high', 'medium', 'low', 'info'] },
          title: { type: 'string', maxLength: 200 },
          explanation: { type: 'string', maxLength: 4000 },
          excerpt: { type: 'string', maxLength: 2000 },
          clause_citation: { type: ['string', 'null'], maxLength: 200 },
        },
        required: ['severity', 'title', 'excerpt'],
      },
    },
  },
  required: ['flags'],
};

export { isAiConfigured };

/**
 * Optional second pass over a lease. Returns { ok, flags } and never throws for provider failures.
 * Flags must cite an excerpt that already appears in the lease text.
 */
export async function suggestLeaseFlags({ text, existingRuleIds = [] }) {
  if (!isAiConfigured()) return { ok: false, flags: [], reason: 'AI provider not configured' };
  const body = String(text ?? '').slice(0, 24000);
  const system =
    'You review residential lease text for renter-protection issues. You are not a lawyer and must not give legal advice. ' +
    'Reply with a JSON object { "flags": [ { "rule_id", "severity": "high"|"medium"|"low"|"info", "title", "explanation", "excerpt", "clause_citation" } ] }. ' +
    'Each excerpt MUST be a verbatim substring of the lease. If you are unsure, return fewer flags. Do not invent clauses.';
  const prompt = `Rule ids already flagged (do not repeat them): ${existingRuleIds.join(', ') || 'none'}.\n\nLease text:\n${body}`;
  try {
    const { ok, value: parsed, meta } = await generateJson({ system, prompt, schema: LEASE_FLAGS_SCHEMA, maxTokens: 1200, temperature: 0.1 });
    if (!ok) return { ok: false, flags: [], reason: String(meta.errors?.[0] ?? 'Model output was not usable').slice(0, 200) };
    const flags = [];
    for (const item of parsed?.flags ?? []) {
      const excerpt = String(item.excerpt ?? '').trim();
      if (!excerpt || !body.includes(excerpt)) continue;
      const ruleId = String(item.rule_id ?? 'llm_other').replace(/[^a-z0-9_]/gi, '_').slice(0, 80) || 'llm_other';
      if (existingRuleIds.includes(ruleId)) continue;
      flags.push({
        rule_id: ruleId.startsWith('llm_') ? ruleId : `llm_${ruleId}`,
        severity: ['high', 'medium', 'low', 'info'].includes(item.severity) ? item.severity : 'info',
        title: String(item.title ?? 'Possible issue').slice(0, 200),
        explanation: String(item.explanation ?? '').slice(0, 4000) || 'The model flagged this clause for review. This is not legal advice.',
        excerpt: excerpt.slice(0, 2000),
        clause_citation: item.clause_citation ? String(item.clause_citation).slice(0, 200) : null,
        source: 'llm',
        char_start: body.indexOf(excerpt),
        char_end: body.indexOf(excerpt) + excerpt.length,
      });
    }
    return { ok: true, flags };
  } catch (error) {
    return { ok: false, flags: [], reason: String(error.message).slice(0, 200) };
  }
}
