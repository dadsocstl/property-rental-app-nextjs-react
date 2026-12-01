import { after } from 'next/server';
import { elevenLabsAgentId } from '@/lib/server/elevenlabs';
import { verifyToolToken } from '@/lib/server/assistant-token';
import { isDatabaseConfigured } from '@/lib/server/pg';
import { json, verifyElevenLabsSignature } from '@/lib/workflows/http';
import { enqueue, runNow } from '@/lib/workflows/index';

export const dynamic = 'force-dynamic';

// ElevenLabs post-call webhook (post_call_transcription). Verified with the workspace webhook's HMAC secret
// (ELEVENLABS_WEBHOOK_SECRET, header ElevenLabs-Signature, 30-minute replay window). The caller is identified
// only by the signed {{tool_token}} dynamic variable this app minted for the conversation (accepted up to 24 h
// after it expired); conversations without a valid token are ignored. Data-collection results (intent,
// category, urgency, diy_fixable, summary, frustrated, ticket_created) and the "issue_resolved" evaluation
// drive the post_call workflow: file a ticket if the call reported one the agent did not file, and put
// frustrated / unresolved conversations in the human review queue. Only the tenant's own lines are kept.

const pick = (results, key) => {
  const v = results?.[key]?.value;
  return v === undefined || v === null || v === '' ? null : v;
};
const bool = (v) => v === true || v === 'true';

export async function POST(request) {
  const raw = await request.text();
  if (!verifyElevenLabsSignature(process.env.ELEVENLABS_WEBHOOK_SECRET, raw, request.headers.get('elevenlabs-signature'))) {
    return json({ error: 'Invalid signature' }, 401);
  }
  let event;
  try {
    event = JSON.parse(raw);
  } catch {
    return json({ error: 'Invalid JSON' }, 400);
  }
  if (event?.type !== 'post_call_transcription') return json({ ok: true, ignored: event?.type ?? 'unknown' });
  const data = event.data ?? {};
  if (data.agent_id && data.agent_id !== elevenLabsAgentId()) {
    return json({ ok: true, ignored: 'other agent' });
  }
  const vars = data.conversation_initiation_client_data?.dynamic_variables ?? {};
  const identity = verifyToolToken(vars.tool_token, { graceSeconds: 24 * 3600 });
  if (!identity?.org || !isDatabaseConfigured()) return json({ ok: true, ignored: 'unidentified' });

  const results = data.analysis?.data_collection_results ?? {};
  const evaluation = data.analysis?.evaluation_criteria_results ?? {};
  const tenantText = (data.transcript ?? []).filter((t) => t.role === 'user' && t.message).map((t) => t.message).join('\n').slice(0, 4000);
  const q = await enqueue({
    workflow: 'post_call', orgId: identity.org, trigger: 'post_call', key: `conv:${String(data.conversation_id).slice(0, 150)}`,
    subjectTable: 'conversations', subjectId: String(data.conversation_id).slice(0, 80),
    input: {
      conversation_id: String(data.conversation_id).slice(0, 150),
      user_id: identity.sub,
      data: {
        intent: pick(results, 'intent'), category: pick(results, 'category'), urgency: pick(results, 'urgency'),
        diy_fixable: bool(pick(results, 'diy_fixable')), summary: String(pick(results, 'summary') ?? '').slice(0, 300) || null,
        frustrated: bool(pick(results, 'frustrated')), ticket_created: bool(pick(results, 'ticket_created')),
      },
      evaluation: { issue_resolved: evaluation.issue_resolved?.result ?? 'unknown' },
      transcript_summary: String(data.analysis?.transcript_summary ?? '').slice(0, 1000),
      tenant_text: tenantText,
    },
  });
  if (q.created) after(() => runNow(q.id).catch((error) => console.error('post_call failed', error)));
  return json({ ok: true });
}
