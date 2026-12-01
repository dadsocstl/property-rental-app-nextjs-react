import 'server-only';
import { createHash } from 'node:crypto';
import { parseAndValidate } from '@/lib/ai/schema';

// One provider-agnostic gateway for the model calls ElevenLabs does not cover (vision triage of photos,
// drafting reminders, grounded lease answers, embeddings). Configure with env:
//   AI_PROVIDER = openai (any OpenAI-compatible API: OpenAI, Azure OpenAI v1, Groq, Together, Ollama, vLLM,
//                 LiteLLM...) | anthropic | none (default when no key: deterministic fallbacks only)
//   AI_API_KEY, AI_BASE_URL, AI_MODEL, AI_VISION_MODEL, AI_EMBEDDING_PROVIDER/AI_EMBEDDING_* (see .env.example)
// Every structured call is validated against a JSON schema and retried on parse/validation failure, with the
// validation errors fed back to the model. Prompts are never logged; ai_runs stores a SHA-256 of the input.

export const EMBEDDING_DIMENSIONS = 1536;
const TIMEOUT_MS = Number(process.env.AI_TIMEOUT_MS) || 15000;

export function aiConfig(env = process.env) {
  const provider = (env.AI_PROVIDER || (env.AI_API_KEY ? 'openai' : 'none')).toLowerCase();
  return {
    provider,
    configured: provider !== 'none' && Boolean(env.AI_API_KEY || (provider === 'openai' && env.AI_BASE_URL)),
    model: env.AI_MODEL || (provider === 'anthropic' ? 'claude-sonnet-4-5' : 'gpt-4.1-mini'),
    visionModel: env.AI_VISION_MODEL || env.AI_MODEL || (provider === 'anthropic' ? 'claude-sonnet-4-5' : 'gpt-4.1-mini'),
    baseUrl: (env.AI_BASE_URL || (provider === 'anthropic' ? 'https://api.anthropic.com/v1' : 'https://api.openai.com/v1')).replace(/\/$/, ''),
    embeddingBaseUrl: (env.AI_EMBEDDING_BASE_URL || env.AI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, ''),
    embeddingKey: env.AI_EMBEDDING_API_KEY || (provider === 'openai' ? env.AI_API_KEY : ''),
    embeddingModel: env.AI_EMBEDDING_MODEL || 'text-embedding-3-small',
    priceIn: Number(env.AI_PRICE_INPUT_PER_MTOK) || 0,
    priceOut: Number(env.AI_PRICE_OUTPUT_PER_MTOK) || 0,
  };
}

export const isAiConfigured = () => aiConfig().configured;
export const isEmbeddingConfigured = () => Boolean(aiConfig().embeddingKey || process.env.AI_EMBEDDING_BASE_URL);

export const sha256 = (value) => createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(value)).digest('hex');

async function post(url, headers, body) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: 'no-store',
  });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = json?.error?.message || json?.message || `HTTP ${response.status}`;
    throw new Error(`AI provider error: ${String(message).slice(0, 200)}`);
  }
  return json;
}

async function complete(config, { system, messages, model, maxTokens, temperature }) {
  if (config.provider === 'anthropic') {
    const json = await post(`${config.baseUrl}/messages`, { 'x-api-key': process.env.AI_API_KEY, 'anthropic-version': '2023-06-01' }, {
      model,
      system,
      max_tokens: maxTokens,
      temperature,
      messages: messages.map((m) => ({
        role: m.role,
        content: m.images?.length
          ? [
              ...m.images.map((img) => ({ type: 'image', source: { type: 'base64', media_type: img.mimeType, data: img.base64 } })),
              { type: 'text', text: m.text },
            ]
          : m.text,
      })),
    });
    return {
      text: (json.content ?? []).filter((c) => c.type === 'text').map((c) => c.text).join(''),
      inputTokens: json.usage?.input_tokens ?? null,
      outputTokens: json.usage?.output_tokens ?? null,
    };
  }
  const json = await post(`${config.baseUrl}/chat/completions`, process.env.AI_API_KEY ? { Authorization: `Bearer ${process.env.AI_API_KEY}` } : {}, {
    model,
    temperature,
    max_tokens: maxTokens,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: system },
      ...messages.map((m) => ({
        role: m.role,
        content: m.images?.length
          ? [
              { type: 'text', text: m.text },
              ...m.images.map((img) => ({ type: 'image_url', image_url: { url: `data:${img.mimeType};base64,${img.base64}`, detail: 'low' } })),
            ]
          : m.text,
      })),
    ],
  });
  return {
    text: json.choices?.[0]?.message?.content ?? '',
    inputTokens: json.usage?.prompt_tokens ?? null,
    outputTokens: json.usage?.completion_tokens ?? null,
  };
}

/**
 * Structured generation. Returns { ok, value, meta } where meta is ready for ai_runs:
 * { provider, model, input_sha256, status, attempts, latency_ms, input_tokens, output_tokens, cost_usd, errors }.
 * Never throws for provider/validation problems; callers fall back to deterministic behaviour when !ok.
 */
export async function generateJson({ system, prompt, images = [], schema, maxRetries = 2, maxTokens = 800, temperature = 0.1 }) {
  const config = aiConfig();
  const model = images.length ? config.visionModel : config.model;
  const meta = {
    provider: config.provider,
    model: config.configured ? model : 'none',
    input_sha256: sha256({ system, prompt, images: images.map((i) => sha256(i.base64 ?? '')) }),
    status: 'error',
    attempts: 0,
    latency_ms: 0,
    input_tokens: 0,
    output_tokens: 0,
    cost_usd: null,
    errors: [],
  };
  if (!config.configured) {
    meta.errors.push('AI provider not configured');
    return { ok: false, value: null, meta };
  }
  const started = Date.now();
  const fullSystem = `${system}\n\nRespond with ONE JSON object only, no prose, matching this JSON schema:\n${JSON.stringify(schema)}`;
  const messages = [{ role: 'user', text: prompt, images }];
  let last = null;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    meta.attempts = attempt + 1;
    try {
      const result = await complete(config, { system: fullSystem, messages, model, maxTokens, temperature });
      meta.input_tokens += result.inputTokens ?? 0;
      meta.output_tokens += result.outputTokens ?? 0;
      const checked = parseAndValidate(result.text, schema);
      if (checked.ok) {
        meta.status = 'ok';
        last = checked.value;
        break;
      }
      meta.status = 'invalid_output';
      meta.errors.push(checked.errors.slice(0, 5).join('; '));
      // Feed the errors back once per retry; images are only sent on the first turn.
      messages.push({ role: 'assistant', text: String(result.text).slice(0, 4000) });
      messages.push({ role: 'user', text: `That was not valid. Problems: ${checked.errors.slice(0, 8).join('; ')}. Reply again with only the corrected JSON object.` });
    } catch (error) {
      meta.status = 'error';
      meta.errors.push(String(error.message).slice(0, 200));
      break;
    }
  }
  meta.latency_ms = Date.now() - started;
  if (config.priceIn || config.priceOut) {
    meta.cost_usd = Number(((meta.input_tokens * config.priceIn + meta.output_tokens * config.priceOut) / 1e6).toFixed(6));
  }
  return { ok: meta.status === 'ok', value: last, meta };
}

/** Embeds texts (batch). Returns number[][] of EMBEDDING_DIMENSIONS each. Throws when not configured. */
export async function embed(texts) {
  const config = aiConfig();
  if (!isEmbeddingConfigured()) throw new Error('Embeddings are not configured (set AI_EMBEDDING_API_KEY or AI_API_KEY with AI_PROVIDER=openai)');
  const out = [];
  for (let i = 0; i < texts.length; i += 64) {
    const batch = texts.slice(i, i + 64);
    const json = await post(`${config.embeddingBaseUrl}/embeddings`, config.embeddingKey ? { Authorization: `Bearer ${config.embeddingKey}` } : {}, {
      model: config.embeddingModel,
      input: batch,
      dimensions: EMBEDDING_DIMENSIONS,
    });
    for (const row of json.data ?? []) {
      if (!Array.isArray(row.embedding) || row.embedding.length !== EMBEDDING_DIMENSIONS) {
        throw new Error(`Embedding model must return ${EMBEDDING_DIMENSIONS} dimensions`);
      }
      out.push(row.embedding);
    }
  }
  return out;
}

export const toPgVector = (values) => `[${values.map((v) => Number(v).toFixed(7)).join(',')}]`;

function jsonForLog(value) {
  if (value == null) return null;
  const text = JSON.stringify(value);
  return text.length <= 15000 ? text : JSON.stringify({ truncated: true, sha256: sha256(text) });
}

/** INSERT for public.ai_runs, run through whichever sql runner the caller is in (user or engine). */
export async function recordAiRun(run, { orgId, runId = null, propertyId = null, workflow, purpose, meta, output, confidence = null, safetyOverride = false, status }) {
  await run(
    `INSERT INTO public.ai_runs (org_id, run_id, property_id, workflow, purpose, provider, model, input_sha256, output, status,
       attempts, confidence, safety_override, latency_ms, input_tokens, output_tokens, cost_usd)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      orgId, runId, propertyId, workflow, purpose, meta.provider, meta.model, meta.input_sha256,
      jsonForLog(output), status ?? meta.status, meta.attempts || 1,
      confidence, safetyOverride, meta.latency_ms ?? null, meta.input_tokens || null, meta.output_tokens || null, meta.cost_usd,
    ]
  );
}
