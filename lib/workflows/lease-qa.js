import 'server-only';
import { embed, generateJson, isAiConfigured, isEmbeddingConfigured, recordAiRun, sha256, toPgVector, aiConfig } from '@/lib/ai/provider';
import { sql } from '@/lib/server/pg';
import { PermanentError, defineWorkflow } from '@/lib/workflows/engine';
import { chunkDocument } from '@/lib/workflows/chunking';

// Lease and FAQ assistant (retrieval over public.document_chunks with pgvector).
// answerLeaseQuestion() runs as the signed-in user inside withUser(): the retrieval RPC is SECURITY INVOKER, so
// RLS limits passages to the tenant's own lease plus their property's / organization's rules. Answers must cite
// retrieved passages; low confidence, no passages, or a frustrated tenant hands the question to a person
// (human_review_queue) with a drafted reply. General building rules/FAQs that are the same for every tenant can
// also live in the ElevenLabs agent knowledge base; anything lease-specific comes only from here.

export const ANSWER_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['intent', 'frustrated', 'answer', 'citations', 'confidence'],
  properties: {
    intent: { type: 'string', enum: ['lease', 'building_rules', 'rent', 'maintenance', 'other'] },
    frustrated: { type: 'boolean' },
    answer: { type: 'string', minLength: 1, maxLength: 1200 },
    citations: { type: 'array', maxItems: 4, items: { type: 'integer', minimum: 1 } },
    confidence: { type: 'number', minimum: 0, maximum: 1 },
  },
};

const FRUSTRATION = /\b(ridiculous|unacceptable|furious|angry|fed up|sick of|lawyer|attorney|this is the (third|fourth|\d+(st|nd|rd|th)) time|nobody (answers|responds|helps)|speak to (a|an) (human|person|manager))\b/i;

export async function answerLeaseQuestion(question, { userId }) {
  const q = String(question ?? '').trim().slice(0, 1000);
  if (!q) throw new Error('Ask a question about your lease or building rules');
  const context = await sql.one(
    `SELECT t.id AS tenant_id, l.id AS lease_id, u.property_id, private.current_org_id() AS org_id
     FROM public.tenants t JOIN public.leases l ON l.tenant_id = t.id AND l.status IN ('active', 'upcoming')
     JOIN public.units u ON u.id = l.unit_id
     WHERE t.user_id = auth.uid() ORDER BY l.start_date DESC LIMIT 1`
  );
  if (!context) return { answered: false, message: 'I could not find a lease linked to your account.' };
  const frustratedByRule = FRUSTRATION.test(q);

  let passages = [];
  if (isEmbeddingConfigured()) {
    const [vector] = await embed([q]);
    passages = await sql.query('SELECT * FROM public.match_document_chunks(?::extensions.vector, ?::uuid, ?::bigint, 6, 0.25)', [
      toPgVector(vector), context.property_id, context.lease_id,
    ]);
  }
  const numbered = passages.map((p, i) => ({ n: i + 1, ...p }));
  let result = null;
  let meta = { provider: aiConfig().provider, model: 'none', input_sha256: sha256(q), attempts: 0, latency_ms: 0, status: 'error' };
  if (numbered.length && isAiConfigured()) {
    const ai = await generateJson({
      system: `You answer a tenant's question using ONLY the numbered passages from their own lease and building rules.
Cite passage numbers in "citations". If the passages do not answer it, say you will ask the property manager and set
confidence below 0.5. Never give legal advice, never guess amounts or dates, keep it under 120 words.
Set frustrated=true if the tenant sounds upset or asks for a person.`,
      prompt: `Question: ${q}\n\nPassages:\n${numbered.map((p) => `[${p.n}] (${p.title}${p.section ? ` - ${p.section}` : ''})\n${p.content}`).join('\n\n')}`,
      schema: ANSWER_SCHEMA,
      maxTokens: 500,
    });
    meta = ai.meta;
    if (ai.ok) {
      const valid = ai.value.citations.filter((n) => n >= 1 && n <= numbered.length);
      result = { ...ai.value, citations: valid, confidence: valid.length ? ai.value.confidence : Math.min(ai.value.confidence, 0.4) };
    }
  }
  const frustrated = frustratedByRule || Boolean(result?.frustrated);
  const confident = result && result.confidence >= 0.65 && result.citations.length > 0;
  const sources = (result?.citations ?? []).map((n) => numbered[n - 1]).map((p) => ({ title: p.title, section: p.section, kind: p.source_kind }));
  await recordAiRun(sql.run, {
    orgId: context.org_id, propertyId: context.property_id, workflow: 'lease_qa', purpose: 'answer', meta,
    output: { confidence: result?.confidence ?? null, citations: sources, escalated: !confident || frustrated }, confidence: result?.confidence ?? null,
    status: result ? 'ok' : meta.status === 'error' && meta.model === 'none' ? 'fallback' : meta.status,
  });

  if (!confident || frustrated) {
    const draft = result?.answer && confident
      ? result.answer
      : numbered.length
        ? `Thanks for your question. The relevant part of your lease appears to be ${numbered[0].section ?? numbered[0].title}. ${numbered[0].content.slice(0, 300)}... We'll confirm the details shortly.`
        : 'Thanks for your question. We are checking your lease and will get back to you shortly.';
    await sql.run(
      `INSERT INTO public.human_review_queue (org_id, property_id, tenant_id, kind, priority, title, reason, channel, draft_subject, draft_body,
         subject_table, subject_id, context, requested_by)
       VALUES (private.current_org_id(), ?, ?, 'faq_escalation', ?, ?, ?, 'in_app', 'Re: your question', ?, 'leases', ?, ?::jsonb, auth.uid())`,
      [context.property_id, context.tenant_id, frustrated ? 'high' : 'normal', `Tenant question: ${q.slice(0, 150)}`,
        frustrated ? 'Tenant sounds frustrated or asked for a person' : numbered.length ? 'Low confidence answer' : 'No matching lease passage',
        draft.slice(0, 5000), String(context.lease_id), JSON.stringify({ question: q, sources })]
    );
    return {
      answered: Boolean(confident),
      answer: confident ? result.answer : null,
      sources,
      handed_to_person: true,
      message: frustrated
        ? "I'm sorry this has been frustrating. I've passed your question to your property manager, who will follow up."
        : "I'm not certain from your lease documents, so I've asked your property manager to confirm. They'll reply in the app.",
    };
  }
  void userId;
  return { answered: true, answer: result.answer, sources, handed_to_person: false };
}

/**
 * document_ingest: chunks text, embeds it and stores chunks for one scope (organization, property, lease).
 * The text arrives in ctx.ephemeral (never stored in workflow_runs); a retry without it fails permanently and
 * asks for a re-upload.
 */
defineWorkflow({
  name: 'document_ingest',
  steps: [
    {
      name: 'chunk',
      async run(ctx) {
        const text = ctx.ephemeral.text;
        if (!text) throw new PermanentError('The document text is no longer available; upload it again');
        const chunks = chunkDocument(text);
        if (!chunks.length) throw new PermanentError('No readable text found');
        ctx.ephemeral.chunks = chunks;
        return { chunks: chunks.length };
      },
    },
    {
      name: 'embed_store',
      async run(ctx) {
        const chunks = ctx.ephemeral.chunks ?? chunkDocument(ctx.ephemeral.text ?? '');
        if (!chunks.length) throw new PermanentError('The document text is no longer available; upload it again');
        const started = Date.now();
        const vectors = await embed(chunks.map((c) => `${ctx.input.title}${c.section ? ` - ${c.section}` : ''}\n${c.content}`));
        const model = aiConfig().embeddingModel;
        const inserted = await ctx.db(async () => {
          let n = 0;
          for (let i = 0; i < chunks.length; i += 1) {
            const c = chunks[i];
            n += await sql.run(
              `INSERT INTO public.document_chunks (org_id, property_id, lease_id, document_id, source_kind, title, section, chunk_index, content,
                 content_sha256, embedding, embedding_model, metadata)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?::extensions.vector, ?, ?::jsonb)
               ON CONFLICT DO NOTHING`,
              [ctx.orgId, ctx.input.property_id ?? null, ctx.input.lease_id ?? null, ctx.input.document_id ?? null, ctx.input.source_kind,
                ctx.input.title, c.section, c.index, c.content, sha256(c.content), toPgVector(vectors[i]), model,
                JSON.stringify({ uploaded_by: ctx.input.uploaded_by ?? null, file_name: ctx.input.file_name ?? null })]
            );
          }
          await recordAiRun(sql.run, {
            orgId: ctx.orgId, runId: ctx.runId, propertyId: ctx.input.property_id ?? null, workflow: 'document_ingest', purpose: 'embed',
            meta: { provider: aiConfig().provider, model, input_sha256: sha256(ctx.ephemeral.text ?? ''), attempts: 1, latency_ms: Date.now() - started, status: 'ok', cost_usd: null },
            output: { chunks: chunks.length, inserted: n }, status: 'ok',
          });
          return n;
        });
        return { inserted, chunks: chunks.length };
      },
    },
  ],
  summarize: (r) => r.embed_store,
});
