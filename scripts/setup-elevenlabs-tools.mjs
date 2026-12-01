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
  ['explain_my_lease_flags', 'Explain the signed-in user\'s most recent (or specified) lease-scan flags: severity, quoted clause, and a plain-English note. Remind the user this is not legal advice. Only that user\'s scans are visible.', {
    type: 'object',
    properties: { scan_id: { type: 'string', description: 'Optional lease scan id. Defaults to the most recent scan for this user.' } },
    required: [],
  }],
  ['compare_move_in_costs', 'Compare base rent, total mandatory monthly cost, total move-in cash, and application fee refundability across the signed-in user\'s saved listings, or specific property ids they provide.', {
    type: 'object',
    properties: { property_ids: { type: 'array', items: { type: 'string' }, description: 'Optional listing ids to compare. Defaults to saved/bookmarked listings.' } },
    required: [],
  }],
  ['estimate_my_net_proceeds', "Estimate the signed-in homeowner's walk-away sale proceeds and Section 121 / depreciation tax using the figures they provide. Label the result as an estimate, not tax advice. Monetary amounts are integer cents.", {
    type: 'object',
    properties: {
      salePriceCents: { type: 'integer', description: 'Expected sale price in cents' },
      mortgagePayoffCents: { type: 'integer', description: 'Remaining mortgage payoff in cents' },
      commissionMode: { type: 'string', enum: ['none', 'percent', 'flat'], description: 'none for FSBO / 0%, percent, or a flat fee' },
      commissionRate: { type: 'number', description: 'Commission as a fraction, e.g. 0.025 for 2.5%. Used when commissionMode is percent.' },
      commissionFlatCents: { type: 'integer', description: 'Flat commission in cents when commissionMode is flat' },
      sellerConcessionsCents: { type: 'integer' },
      titleFeesCents: { type: 'integer', description: 'Title fees in cents; there is no official default' },
      escrowFeesCents: { type: 'integer', description: 'Escrow or closing-service fees in cents; there is no official default' },
      recordingCounty: { type: 'string', description: 'St. Louis County, St. Charles County, St. Louis City, or Other' },
      recordingPages: { type: 'integer' },
      recordingFeesCents: { type: 'integer', description: 'Override recording fees in cents' },
      stateCode: { type: 'string', description: 'Two-letter state; MO transfer tax defaults to 0' },
      proratedTaxesCents: { type: 'integer' },
      proratedHoaCents: { type: 'integer' },
      repairsCents: { type: 'integer' },
      otherClosingCostsCents: { type: 'integer' },
      bridgePrincipalCents: { type: 'integer' },
      bridgeAnnualRate: { type: 'number' },
      bridgeTermDays: { type: 'integer' },
      bridgeFeesCents: { type: 'integer' },
      purchasePriceCents: { type: 'integer' },
      improvementsCents: { type: 'integer' },
      depreciationTakenCents: { type: 'integer' },
      isPrincipalResidence: { type: 'boolean' },
      ownedMonths: { type: 'integer', description: 'Months of ownership in the last five years' },
      usedMonths: { type: 'integer', description: 'Months of use as a principal residence in the last five years' },
      spouseUsedMonths: { type: 'integer' },
      filingStatus: { type: 'string', enum: ['single', 'married_joint'] },
      usedExclusionInPriorTwoYears: { type: 'boolean' },
      longTermCapitalGainsRate: { type: 'number', description: '0, 0.15, or 0.20 (or another rate that applies)' },
      applyNiit: { type: 'boolean' },
      stateTaxCents: { type: 'integer', description: 'User-entered state tax estimate in cents' },
    },
    required: [],
  }],
  ['show_my_matches', 'List FSBO and Make Me Move matches for the signed-in user (as owner or seeker), including consent status. Does not reveal a private Make Me Move price.', noArgs],
  ['explain_all_in_cost', 'Explain the all-in monthly cost for a property the user can see: year-1 vs first-reassessment tax, insurance, utilities, HOA, flood zone and which figures are estimates or not available. Use when the user asks what it really costs to buy or rent a listing.', {
    type: 'object',
    properties: {
      property_id: { type: 'string', description: 'The property id from the listing the user is asking about' },
    },
    required: ['property_id'],
  }],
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
