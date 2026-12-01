#!/usr/bin/env node
// Wires the AI workflows into the existing ElevenLabs agent. Run after a deploy (needs a public https APP_URL):
//   ELEVENLABS_API_KEY=... ELEVENLABS_AGENT_ID=agent_... APP_URL=https://your-domain \
//     node scripts/setup-elevenlabs-workflows.mjs [--dry-run]
// Idempotent: tools are matched by name, the KB doc by name, the webhook by URL, the prompt block by marker.
//
// 1. Webhook tools triage_maintenance, still_broken, lease_question, prescreen, tour_slots, book_tour at
//    APP_URL/api/assistant/tools/<name>, authorized by the per-conversation {{tool_token}} (runs as the user, RLS).
// 2. Data collection (intent, category, urgency, diy_fixable, summary, frustrated, ticket_created) and the
//    evaluation criterion issue_resolved, read by /api/webhooks/elevenlabs after each call.
// 3. Knowledge base: docs/assistant-kb/general-faq.md only (org-neutral). Lease answers come from pgvector.
// 4. A workspace post-call webhook (HMAC) at APP_URL/api/webhooks/elevenlabs, set as this agent's override.
//    The secret is printed ONCE when the webhook is created: store it as ELEVENLABS_WEBHOOK_SECRET.
import { readFile } from 'node:fs/promises';

const { ELEVENLABS_API_KEY: key, ELEVENLABS_AGENT_ID: agentId, APP_URL: rawUrl } = process.env;
const dryRun = process.argv.includes('--dry-run');
if (!key || !agentId || !rawUrl || !/^https:\/\//.test(rawUrl)) {
  console.error('Set ELEVENLABS_API_KEY, ELEVENLABS_AGENT_ID and APP_URL (https://...)');
  process.exit(1);
}
const appUrl = rawUrl.replace(/\/$/, '');
const call = async (method, path, body) => {
  if (dryRun && method !== 'GET') {
    console.log(`[dry-run] ${method} ${path}`, body ? JSON.stringify(body).slice(0, 300) : '');
    return { id: `dry_${path}` };
  }
  const res = await fetch(`https://api.elevenlabs.io/v1${path}`, {
    method,
    headers: { 'xi-api-key': key, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${JSON.stringify(json).slice(0, 400)}`);
  return json;
};

const obj = (properties, required = Object.keys(properties)) => ({ type: 'object', properties, required });
const TOOLS = [
  ['triage_maintenance', 'File a maintenance request for the renter\'s home and start AI triage. Use this instead of report_maintenance. If the renter mentions gas, carbon monoxide, fire, smoke, sparking or flooding, first tell them to get to safety and call 911 or the gas utility, then call this tool. Read back the say_first text if returned.', obj({
    title: { type: 'string', description: 'Short summary, e.g. "Kitchen sink leaking"' },
    description: { type: 'string', description: 'What is wrong, where, and since when, in the renter\'s words' },
  })],
  ['still_broken', 'The renter tried the suggested fix and the problem is not solved. Schedules a technician.', obj({
    ticket_id: { type: 'integer', description: 'The ticket number from triage_maintenance or my_tickets' },
  })],
  ['lease_question', "Answer a question about the signed-in renter's own lease or property rules (pets, parking, late fee, notice, utilities). Returns an answer with citations or escalates to the property manager. Never guess lease terms.", obj({
    question: { type: 'string', description: 'The renter\'s question' },
  })],
  ['prescreen', 'Fair Housing-safe prescreen for a rental. Ask ONLY these questions: desired move-in date, total monthly income (all lawful income counts, including vouchers), housing assistance amount if any, pets, number of occupants. Never ask about or comment on race, color, religion, sex, national origin, familial status, disability, age, or source of income.', obj({
    unit_id: { type: 'integer', description: 'Unit id of the home' },
    move_in_date: { type: 'string', description: 'YYYY-MM-DD' },
    monthly_income: { type: 'number', description: 'Total monthly income in dollars' },
    housing_assistance_monthly: { type: 'number', description: 'Monthly housing assistance paid to the landlord, dollars; 0 if none' },
    pets_count: { type: 'integer', description: 'Number of pets, excluding assistance animals' },
    pet_types: { type: 'array', items: { type: 'string', enum: ['cat', 'dog', 'other'], description: 'Pet type' }, description: 'Pet types' },
    occupants: { type: 'integer', description: 'Number of people who will live there' },
  }, ['unit_id', 'move_in_date', 'monthly_income', 'occupants'])],
  ['tour_slots', 'Open tour times for a qualified prescreen.', obj({ prescreen_id: { type: 'integer', description: 'From prescreen' } })],
  ['book_tour', 'Book one of the open tour times. Confirm the time with the user first.', obj({
    prescreen_id: { type: 'integer', description: 'From prescreen' },
    showing_id: { type: 'integer', description: 'From tour_slots' },
  })],
];

const DATA_COLLECTION = {
  intent: { type: 'string', description: 'Main reason for the call', enum: ['maintenance', 'rent', 'lease_question', 'prescreen', 'tour', 'other'] },
  category: { type: 'string', description: 'Maintenance category if any: plumbing, electrical, hvac, appliance, pest, structural, locks_security, exterior, other' },
  urgency: { type: 'string', description: 'Maintenance urgency if any', enum: ['emergency', 'urgent', 'routine', 'low'] },
  diy_fixable: { type: 'boolean', description: 'True if the renter can safely fix it themselves with simple steps' },
  summary: { type: 'string', description: 'One or two sentence factual summary of the renter\'s request. No personal opinions.' },
  frustrated: { type: 'boolean', description: 'True if the caller was clearly upset, frustrated or asked for a human' },
  ticket_created: { type: 'boolean', description: 'True if a maintenance ticket was filed during the call (triage_maintenance or report_maintenance succeeded)' },
};
const EVALUATION = [
  {
    id: 'issue_resolved',
    name: 'Issue resolved',
    type: 'prompt',
    conversation_goal_prompt:
      'Success if the caller\'s request was fully handled: a ticket was filed, a question was answered from the lease or FAQ, or a tour was booked. Failure if the caller left without an answer, the agent guessed lease terms, or the caller asked for a human.',
  },
];
const PROMPT_MARKER = '## Workflows (managed by setup-elevenlabs-workflows)';
const PROMPT_BLOCK = `${PROMPT_MARKER}
- Safety first: gas smell, carbon monoxide alarm, fire or smoke, sparking, or flooding means tell the caller to get to safety and call 911 (or the gas utility for gas) BEFORE anything else, then file with triage_maintenance.
- Maintenance: use triage_maintenance (not report_maintenance). If a DIY fix was suggested and failed, use still_broken.
- Lease and rules: use lease_question. Never state rent, fees, deposits or rules from memory; the general FAQ only covers policy that applies to everyone.
- Rent: be factual and respectful. Never threaten, never mention credit reporting, eviction or legal action, and only mention a late fee if lease_question or my_balance returns it.
- Prospects: use prescreen, then tour_slots and book_tour. Ask only the prescreen questions. Never ask about protected characteristics.`;

// 1. Tools
const existing = (await call('GET', '/convai/tools')).tools ?? [];
const toolIds = [];
for (const [name, description, schema] of TOOLS) {
  const tool_config = {
    type: 'webhook',
    name,
    description,
    response_timeout_secs: 20,
    api_schema: {
      url: `${appUrl}/api/assistant/tools/${name}`,
      method: 'POST',
      request_headers: { Authorization: { variable_name: 'tool_token' } },
      request_body_schema: { ...schema, description: `Arguments for ${name}` },
    },
  };
  const found = existing.find((t) => t.tool_config?.name === name);
  const saved = found ? await call('PATCH', `/convai/tools/${found.id}`, { tool_config }) : await call('POST', '/convai/tools', { tool_config });
  toolIds.push(found?.id ?? saved.id);
  console.log(`${found ? 'updated' : 'created'} tool ${name}`);
}

// 3. Knowledge base (general FAQ only)
const kbName = 'Timeless Carat general renter FAQ';
const kbText = await readFile(new URL('../docs/assistant-kb/general-faq.md', import.meta.url), 'utf8');
const kbList = (await call('GET', `/convai/knowledge-base?search=${encodeURIComponent(kbName)}`)).documents ?? [];
let kb = kbList.find((d) => d.name === kbName);
if (kb) {
  await call('PATCH', `/convai/knowledge-base/${kb.id}`, { name: kbName, content: kbText }).catch((e) => console.warn(`KB update skipped: ${e.message}`));
  console.log('updated KB document');
} else {
  kb = await call('POST', '/convai/knowledge-base/text', { text: kbText, name: kbName });
  console.log('created KB document');
}

// 4. Post-call webhook
const webhookUrl = `${appUrl}/api/webhooks/elevenlabs`;
const hooks = (await call('GET', '/workspace/webhooks')).webhooks ?? [];
let hook = hooks.find((h) => h.webhook_url === webhookUrl && !h.is_disabled);
if (!hook) {
  const created = await call('POST', '/workspace/webhooks', { settings: { auth_type: 'hmac', name: 'Timeless Carat post-call', webhook_url: webhookUrl } });
  hook = { webhook_id: created.webhook_id ?? created.id };
  console.log('\ncreated post-call webhook. Store this secret now as ELEVENLABS_WEBHOOK_SECRET (shown once):');
  console.log(`  ${created.webhook_secret ?? '(not returned; copy it from the ElevenLabs dashboard)'}\n`);
} else {
  console.log('post-call webhook already exists');
}

// 2 + attach: one agent PATCH with the merged prompt, tools, KB, analysis and webhook override
const agent = await call('GET', `/convai/agents/${agentId}`);
const prompt = agent.conversation_config?.agent?.prompt ?? {};
const base = String(prompt.prompt ?? '').split(PROMPT_MARKER)[0].trimEnd();
const kbRefs = [...(prompt.knowledge_base ?? []).filter((d) => d.id !== kb.id), { type: 'text', name: kbName, id: kb.id, usage_mode: 'auto' }];
const platform = agent.platform_settings ?? {};
await call('PATCH', `/convai/agents/${agentId}`, {
  conversation_config: {
    agent: {
      prompt: {
        ...prompt,
        prompt: `${base}\n\n${PROMPT_BLOCK}`,
        tool_ids: [...new Set([...(prompt.tool_ids ?? []), ...toolIds])],
        knowledge_base: kbRefs,
      },
    },
  },
  platform_settings: {
    data_collection: { ...(platform.data_collection ?? {}), ...DATA_COLLECTION },
    evaluation: { criteria: [...(platform.evaluation?.criteria ?? []).filter((c) => !EVALUATION.some((e) => e.id === c.id)), ...EVALUATION] },
    workspace_overrides: {
      ...(platform.workspace_overrides ?? {}),
      webhooks: { post_call_webhook_id: hook.webhook_id, events: ['transcript'] },
    },
  },
});
console.log(`agent ${agentId} updated: ${toolIds.length} workflow tools, general FAQ, data collection, evaluation, post-call webhook`);
console.log('If the agent uses branches/drafts, publish the draft in the ElevenLabs dashboard.');
