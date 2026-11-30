// Unit tests for the AI workflow building blocks (no database, no network).
//   npm run test:unit
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { describe, test } from 'node:test';

const { validate, parseModelJson, parseAndValidate } = await import('@/lib/ai/schema');
const { detectHazards, applySafetyOverride } = await import('@/lib/ai/safety');
const { aiConfig } = await import('@/lib/ai/provider');
const { verifyHexHmac, verifyElevenLabsSignature } = await import('@/lib/workflows/signatures');
const { twilioSignature, deliveryDecision, maskAddress, normalizePhone } = await import('@/lib/workflows/notify');
const { TRIAGE_SCHEMA } = await import('@/lib/workflows/maintenance-triage');
const { checkDraft, stageFor, fallbackDraft, DRAFT_SCHEMA } = await import('@/lib/workflows/rent-drafts');
const { parsePrescreenAnswers, evaluatePrescreen } = await import('@/lib/workflows/prescreen-rules');
const { chunkDocument } = await import('@/lib/workflows/chunking');
const { inQuietHours, localParts, nextLocalTime } = await import('@/lib/workflows/time');

describe('JSON schema validation (lib/ai/schema)', () => {
  const good = { category: 'plumbing', urgency: 'routine', diy_fixable: false, diy_steps: [], summary: 'Sink drips', confidence: 0.8 };
  test('accepts a valid triage object', () => assert.equal(validate(TRIAGE_SCHEMA, good).valid, true));
  test('rejects enum, type, range and extra keys', () => {
    const r = validate(TRIAGE_SCHEMA, { ...good, category: 'magic', confidence: 3, diy_fixable: 'no', extra: 1 });
    assert.equal(r.valid, false);
    assert.equal(r.errors.length, 4, r.errors.join('; '));
  });
  test('rejects missing required keys', () => {
    const { summary, ...rest } = good;
    assert.equal(summary, 'Sink drips');
    assert.match(validate(TRIAGE_SCHEMA, rest).errors.join(), /summary/);
  });
  test('array item and length rules', () => {
    assert.equal(validate(TRIAGE_SCHEMA, { ...good, diy_steps: ['a'] }).valid, false);
    assert.equal(validate(TRIAGE_SCHEMA, { ...good, diy_steps: Array(6).fill('step one') }).valid, false);
  });
  test('parses fenced and prose-wrapped model output', () => {
    assert.deepEqual(parseModelJson('```json\n{"a":1}\n```').value, { a: 1 });
    assert.deepEqual(parseModelJson('Sure! {"a":2} hope that helps').value, { a: 2 });
    assert.equal(parseModelJson('[1,2]').ok, false);
    assert.equal(parseModelJson('not json').ok, false);
  });
  test('parseAndValidate returns errors for the retry prompt', () => {
    const r = parseAndValidate('{"subject":"Hi"}', DRAFT_SCHEMA);
    assert.equal(r.ok, false);
    assert.ok(r.errors.length >= 2);
  });
  test('unknown schema keywords are a programming error', () => {
    assert.throws(() => validate({ type: 'string', format: 'email' }, 'x'), /Unsupported schema keyword/);
  });
  test('provider defaults to none without a key', () => {
    assert.equal(aiConfig({}).configured, false);
    assert.equal(aiConfig({ AI_API_KEY: 'k' }).provider, 'openai');
    assert.equal(aiConfig({ AI_PROVIDER: 'anthropic', AI_API_KEY: 'k' }).baseUrl, 'https://api.anthropic.com/v1');
  });
});

describe('life-safety override (lib/ai/safety)', () => {
  const emergencies = [
    ['I smell gas in the kitchen', 'gas'],
    ['there is a rotten egg smell near the stove', 'gas'],
    ['The carbon monoxide detector is beeping', 'carbon_monoxide'],
    ['CO alarm went off', 'carbon_monoxide'],
    ['smoke alarm going off and there is smoke coming from the oven', 'fire'],
    ['The outlet is sparking', 'electrical'],
    ['burning smell from the outlet', 'electrical'],
    ['basement is flooding', 'flooding'],
    ['water gushing from the ceiling', 'flooding'],
    ['burst pipe under the sink', 'flooding'],
  ];
  for (const [text, id] of emergencies) {
    test(`emergency: "${text}"`, () => {
      const r = detectHazards(text);
      assert.equal(r.emergency, true);
      assert.ok(r.hazards.some((h) => h.id === id), JSON.stringify(r.hazards));
      assert.ok(r.instructions.some((i) => /911|utility/i.test(i)));
    });
  }
  const routine = ['smoke detector chirping, low battery', 'the bathroom sink drips', 'fireplace damper is stuck', 'gasket on the fridge door is torn'];
  for (const text of routine) {
    test(`not an emergency: "${text}"`, () => assert.equal(detectHazards(text).emergency, false));
  }
  test('gas instructions name the gas utility number when configured', () => {
    assert.match(detectHazards('I smell gas').instructions[0], /911/);
    assert.equal(detectHazards('I smell gas', { gasUtilityPhone: '314-555-0100' }).instructions[0].includes('314-555-0100'), true);
  });
  test('override beats a model that said "low / DIY"', () => {
    const model = { category: 'appliance', urgency: 'low', diy_fixable: true, diy_steps: ['Relight the pilot'], summary: 'Stove issue', confidence: 0.9 };
    const out = applySafetyOverride(model, detectHazards('stove smells like gas'));
    assert.equal(out.urgency, 'emergency');
    assert.equal(out.diy_fixable, false);
    assert.deepEqual(out.diy_steps, []);
    assert.equal(out.safety_override, true);
  });
  test('no hazard leaves the model output alone', () => {
    const model = { category: 'plumbing', urgency: 'routine', summary: 'Drip' };
    assert.equal(applySafetyOverride(model, detectHazards('slow drip')).urgency, 'routine');
  });
});

describe('webhook signatures', () => {
  const secret = 'x'.repeat(40);
  const body = '{"type":"INSERT"}';
  test('Supabase hex HMAC', () => {
    const sig = createHmac('sha256', secret).update(body).digest('hex');
    assert.equal(verifyHexHmac(secret, body, sig), true);
    assert.equal(verifyHexHmac(secret, `${body} `, sig), false);
    assert.equal(verifyHexHmac('short', body, sig), false);
    assert.equal(verifyHexHmac(secret, body, 'zz'), false);
  });
  test('ElevenLabs t=,v0= signature with replay window', () => {
    const now = Date.UTC(2026, 10, 30, 15, 0, 0);
    const t = Math.floor(now / 1000);
    const v0 = createHmac('sha256', secret).update(`${t}.${body}`).digest('hex');
    assert.equal(verifyElevenLabsSignature(secret, body, `t=${t},v0=${v0}`, { now }), true);
    assert.equal(verifyElevenLabsSignature(secret, body, `t=${t},v0=${v0}`, { now: now + 31 * 60 * 1000 }), false);
    assert.equal(verifyElevenLabsSignature(secret, '{}', `t=${t},v0=${v0}`, { now }), false);
    assert.equal(verifyElevenLabsSignature('', body, `t=${t},v0=${v0}`, { now }), false);
  });
  test('Twilio signature matches the reference test vector', () => {
    // Test vector from twilio-node's request validation spec.
    const params = { CallSid: 'CA1234567890ABCDE', Caller: '+14158675309', Digits: '1234', From: '+14158675309', To: '+18005551212' };
    assert.equal(twilioSignature('12345', 'https://mycompany.com/myapp.php?foo=1&bar=2', params), 'RSOYDt4T1cUTdK1PDd93/VVr8B8=');
    assert.notEqual(twilioSignature('12345', 'https://mycompany.com/myapp.php?foo=1&bar=2', { ...params, Digits: '9' }), 'RSOYDt4T1cUTdK1PDd93/VVr8B8=');
  });
});

describe('messaging rules (consent, opt-out, quiet hours)', () => {
  const settings = { timezone: 'America/Chicago', quiet_hours_start: '21:00', quiet_hours_end: '08:00', sms_enabled: true, voice_alerts_enabled: true, email_enabled: true };
  const day = new Date('2026-11-30T18:00:00Z'); // 12:00 PM Chicago
  const night = new Date('2026-12-01T04:30:00Z'); // 10:30 PM Chicago
  const consented = { sms_consent_at: '2026-11-01T00:00:00Z', voice_consent_at: null };
  test('tenant SMS needs consent', () => {
    assert.equal(deliveryDecision({ channel: 'sms', recipientKind: 'tenant', consent: null, settings, now: day }).status, 'blocked_no_consent');
    assert.equal(deliveryDecision({ channel: 'sms', recipientKind: 'tenant', consent: consented, settings, now: day }).status, 'send');
  });
  test('STOP wins even for urgent messages', () => {
    const c = { ...consented, sms_opt_out_at: '2026-11-15T00:00:00Z' };
    assert.equal(deliveryDecision({ channel: 'sms', recipientKind: 'tenant', urgent: true, consent: c, settings, now: day }).status, 'blocked_opt_out');
  });
  test('quiet hours hold non-urgent SMS until 8 AM local; emergencies go now', () => {
    const held = deliveryDecision({ channel: 'sms', recipientKind: 'tenant', consent: consented, settings, now: night });
    assert.equal(held.status, 'held_quiet_hours');
    assert.equal(localParts(held.scheduledFor, 'America/Chicago').hour, 8);
    assert.equal(deliveryDecision({ channel: 'sms', recipientKind: 'tenant', urgent: true, consent: consented, settings, now: night }).status, 'send');
  });
  test('voice needs its own consent and the org flag', () => {
    assert.equal(deliveryDecision({ channel: 'voice', recipientKind: 'tenant', consent: consented, settings, now: day }).status, 'blocked_no_consent');
    assert.equal(deliveryDecision({ channel: 'voice', recipientKind: 'manager', settings: { ...settings, voice_alerts_enabled: false }, now: day }).status, 'not_configured');
  });
  test('email opt-out only blocks non-urgent tenant email', () => {
    const c = { email_opt_out_at: '2026-11-01T00:00:00Z' };
    assert.equal(deliveryDecision({ channel: 'email', recipientKind: 'tenant', consent: c, settings }).status, 'blocked_opt_out');
    assert.equal(deliveryDecision({ channel: 'email', recipientKind: 'tenant', urgent: true, consent: c, settings }).status, 'send');
  });
  test('quiet-hours window across midnight and DST', () => {
    assert.equal(inQuietHours(night, 'America/Chicago'), true);
    assert.equal(inQuietHours(day, 'America/Chicago'), false);
    assert.equal(localParts(nextLocalTime(new Date('2027-03-14T05:00:00Z'), 'America/Chicago', '08:00'), 'America/Chicago').hour, 8);
  });
  test('addresses are masked in the log and phones normalized', () => {
    assert.equal(maskAddress('email', 'riley@example.com'), 'r***@example.com');
    assert.match(maskAddress('sms', '+13145550100'), /0100$/);
    assert.equal(normalizePhone('(314) 555-0100'), '+13145550100');
  });
});

describe('rent reminder drafts (fair-debt tone, lease-only fees)', () => {
  const settings = { reminder_days: [1, 3], formal_days: [5, 10] };
  test('stages', () => {
    assert.equal(stageFor(0, settings), null);
    assert.equal(stageFor(1, settings), 'friendly');
    assert.equal(stageFor(5, settings), 'formal');
    assert.equal(stageFor(4, settings), null);
  });
  const facts = { stage: 'friendly', balanceCents: 150000, lateFeeCents: 7500, rentCents: 150000, payLink: 'https://x.test/renter' };
  const draft = (email, sms = 'Rent of $1,500.00 is open. Pay at https://x.test/renter') => ({ subject: 'Rent reminder', email_body: email, sms_body: sms });
  test('a clean friendly reminder passes', () => {
    assert.deepEqual(checkDraft(draft('Hi, $1,500.00 is open. Pay at https://x.test/renter'), facts), []);
  });
  test('threats are rejected', () => {
    assert.ok(checkDraft(draft('Pay $1,500.00 or we will begin eviction and report you to the credit bureau. https://x.test/renter'), facts).length >= 2);
  });
  test('invented amounts and early late-fee talk are rejected', () => {
    const problems = checkDraft(draft('You owe $1,650.00 including a late fee. https://x.test/renter'), facts);
    assert.ok(problems.some((p) => /not in the ledger/.test(p)));
    assert.ok(problems.some((p) => /late fee/.test(p)));
  });
  test('a formal notice must state the lease late fee', () => {
    const f = { ...facts, stage: 'formal' };
    assert.ok(checkDraft(draft('Balance $1,500.00 is past due. https://x.test/renter'), f).some((p) => /must state/.test(p)));
    assert.deepEqual(checkDraft(draft('Balance $1,500.00 is past due. Under your lease a late fee of $75.00 applies. https://x.test/renter'), f), []);
  });
  test('missing pay link is rejected', () => {
    assert.ok(checkDraft(draft('Hi, $1,500.00 is open.'), facts).some((p) => /pay link/.test(p)));
  });
  test('template fallbacks pass their own checks', () => {
    const f = { stage: 'formal', first_name: 'Riley', balance: '$1,500.00', due_date: '2026-11-01', period: 'November 2026', property: 'Test House', unit: 'Unit 1', days_late: 5, late_fee: '$75.00', pay_link: 'https://x.test/renter', org_name: 'Org A' };
    assert.deepEqual(checkDraft(fallbackDraft(f), { ...facts, stage: 'formal' }), []);
    assert.deepEqual(checkDraft(fallbackDraft({ ...f, stage: 'friendly', late_fee: null }), facts), []);
    assert.equal(validate(DRAFT_SCHEMA, fallbackDraft(f)).valid, true);
  });
});

describe('Fair Housing-safe prescreen', () => {
  const base = { unit_id: 1, move_in_date: '2026-12-15', monthly_income: 4500, occupants: 2 };
  test('only the published questions are accepted', () => {
    assert.throws(() => parsePrescreenAnswers({ ...base, children: 2 }), /Only the move-in date/);
    assert.throws(() => parsePrescreenAnswers({ ...base, religion: 'x' }), /Only the move-in date/);
    assert.throws(() => parsePrescreenAnswers({ ...base, disability: true }), /Only the move-in date/);
    assert.equal(parsePrescreenAnswers(base).monthly_income_cents, 450000);
  });
  const unit = { bedrooms: 2, market_rent_cents: 150000 };
  const criteria = { min_income_to_rent: 3, occupants_per_bedroom: 2, extra_occupants: 1, pet_policy: 'cats', max_pets: 1, max_move_in_days: 60 };
  const today = '2026-11-30';
  test('qualifies on the published income multiple', () => {
    const r = evaluatePrescreen({ criteria, unit, answers: parsePrescreenAnswers(base), today });
    assert.equal(r.result, 'qualified');
    assert.equal(r.max_occupants, 5);
  });
  test('housing assistance counts (source-of-income): income test is on the tenant portion', () => {
    const answers = parsePrescreenAnswers({ ...base, monthly_income: 1500, housing_assistance_monthly: 1100 });
    assert.equal(evaluatePrescreen({ criteria, unit, answers, today }).result, 'qualified');
    assert.equal(evaluatePrescreen({ criteria, unit, answers, today, countAllLawfulIncome: false }).result, 'not_qualified');
  });
  test('reasons are objective and logged', () => {
    const answers = parsePrescreenAnswers({ ...base, monthly_income: 1000, occupants: 6, pets_count: 2, pet_types: ['dog'], move_in_date: '2027-06-01' });
    assert.deepEqual(evaluatePrescreen({ criteria, unit, answers, today }).reasons.sort(), [
      'income_below_published_minimum', 'move_in_too_far_out', 'occupancy_above_published_limit', 'pet_type_not_accepted', 'too_many_pets',
    ]);
  });
});

describe('lease chunking', () => {
  test('keeps section labels and bounds chunk size', () => {
    const text = `RESIDENTIAL LEASE\n\nSection 1. Rent\nRent is $1,500 due on the 1st.\n\nSection 2. Pets\n${'Cats are allowed with a deposit. '.repeat(80)}\n\nSection 3. Parking\nOne space.`;
    const chunks = chunkDocument(text);
    assert.ok(chunks.length >= 4);
    assert.ok(chunks.every((c) => c.content.length <= 1200));
    assert.ok(chunks.some((c) => /Pets/.test(c.section ?? '')));
    assert.ok(chunks.some((c) => /Parking/.test(c.section ?? '') && /One space/.test(c.content)));
  });
});
