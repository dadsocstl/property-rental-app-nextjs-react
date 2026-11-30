#!/usr/bin/env node
// Creates (or updates) the assistant's server tools in ElevenLabs and attaches them to the agent.
//   ELEVENLABS_API_KEY=... ELEVENLABS_AGENT_ID=agent_... APP_URL=https://your-domain node scripts/setup-elevenlabs-tools.mjs
// Each tool is a webhook to APP_URL/api/assistant/tools/<name>. The Authorization header is the dynamic
// variable {{tool_token}}, which /api/elevenlabs/session mints per conversation for the signed-in user;
// the language model never sees or sets it.
const { ELEVENLABS_API_KEY: key, ELEVENLABS_AGENT_ID: agentId, APP_URL: appUrl } = process.env;
if (!key || !agentId || !appUrl) {
  console.error('Set ELEVENLABS_API_KEY, ELEVENLABS_AGENT_ID and APP_URL (https://...)');
  process.exit(1);
}
const API = 'https://api.elevenlabs.io/v1/convai';
const call = async (method, path, body) => {
  const res = await fetch(`${API}${path}`, { method, headers: { 'xi-api-key': key, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${JSON.stringify(json).slice(0, 400)}`);
  return json;
};

const noArgs = { type: 'object', properties: {}, required: [] };
const TOOLS = [
  ['whoami', 'Who the signed-in user is: name, organization, role, whether they manage properties.', noArgs],
  ['my_lease', "The signed-in renter's current lease: property, unit, dates, monthly rent, due day.", noArgs],
  ['my_balance', "The signed-in renter's balance due, open charges and last payment.", noArgs],
  ['my_tickets', "The signed-in renter's maintenance requests and their status.", noArgs],
  ['report_maintenance', 'File a maintenance request for the renter\'s unit. Confirm title, description and urgency with the user first.', {
    type: 'object',
    properties: {
      title: { type: 'string', description: 'Short summary, e.g. "Kitchen sink leaking"' },
      description: { type: 'string', description: 'What is wrong and where' },
      priority: { type: 'string', enum: ['low', 'normal', 'high', 'urgent'], description: 'Urgency' },
    },
    required: ['title', 'description', 'priority'],
  }],
  ['portfolio_overview', 'For admins and landlords: units, occupancy, rent due and collected this month, arrears, open work orders.', noArgs],
  ['open_work_orders', 'For admins and landlords: open maintenance work orders on properties they manage.', noArgs],
  ['vacancies', 'For admins and landlords: vacant units they manage, with market rent and days vacant.', noArgs],
  ['my_project_milestones', 'Milestone payments: for landlords, escrow totals and milestones awaiting review; for contractors, their own project milestones, to-dos and payouts.', noArgs],
  ['list_my_documents', 'List documents the signed-in user is allowed to see: title, category, linked property and expiry. Does not return file contents.', noArgs],
];

const existing = (await call('GET', '/tools')).tools ?? [];
const ids = [];
for (const [name, description, schema] of TOOLS) {
  const tool_config = {
    type: 'webhook',
    name,
    description,
    response_timeout_secs: 15,
    api_schema: {
      url: `${appUrl.replace(/\/$/, '')}/api/assistant/tools/${name}`,
      method: 'POST',
      request_headers: { Authorization: { variable_name: 'tool_token' } },
      request_body_schema: { ...schema, description: `Arguments for ${name}` },
    },
  };
  const found = existing.find((t) => t.tool_config?.name === name);
  const saved = found ? await call('PATCH', `/tools/${found.id}`, { tool_config }) : await call('POST', '/tools', { tool_config });
  ids.push(saved.id ?? found.id);
  console.log(`${found ? 'updated' : 'created'} ${name} (${saved.id ?? found.id})`);
}
const agent = await call('GET', `/agents/${agentId}`);
const prompt = agent.conversation_config?.agent?.prompt ?? {};
const toolIds = [...new Set([...(prompt.tool_ids ?? []), ...ids])];
await call('PATCH', `/agents/${agentId}`, { conversation_config: { agent: { prompt: { ...prompt, tool_ids: toolIds } } } });
console.log(`attached ${ids.length} tools to ${agentId}`);
