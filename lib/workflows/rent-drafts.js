// Pure helpers for rent reminder drafts (no I/O; unit-tested).

export const DRAFT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['subject', 'email_body', 'sms_body'],
  properties: {
    subject: { type: 'string', minLength: 5, maxLength: 120 },
    email_body: { type: 'string', minLength: 40, maxLength: 2500 },
    sms_body: { type: 'string', minLength: 20, maxLength: 320 },
  },
};

// Threats and collection practices a reminder must never contain (FDCPA-style tone, even though a landlord
// collecting its own rent is usually not a "debt collector" under the Act).
const BANNED = [
  /\barrest/i, /\bjail\b/i, /\bpolice\b/i, /\bcriminal/i, /\bsue\b|\blawsuit\b|\blegal action\b/i, /\bgarnish/i,
  /\bcredit (bureau|report|score)/i, /\bevict/i, /\bdeport|\bimmigration/i, /\bshame|\bembarrass/i, /\bfinal warning\b/i,
];

const money = (c) => `$${(Number(c) / 100).toFixed(2)}`;

/** Which stage a charge is in on a given day, or null. settings.reminder_days / formal_days are day lists. */
export function stageFor(daysLate, settings) {
  if (daysLate <= 0) return null;
  if ((settings.formal_days ?? [5, 10]).includes(daysLate)) return 'formal';
  if ((settings.reminder_days ?? [1, 3]).includes(daysLate)) return 'friendly';
  return null;
}

/** Returns a list of problems (empty = acceptable). */
export function checkDraft(draft, { stage, balanceCents, lateFeeCents, rentCents, payLink }) {
  const problems = [];
  const text = `${draft.subject}\n${draft.email_body}\n${draft.sms_body}`;
  for (const pattern of BANNED) if (pattern.test(text)) problems.push(`contains prohibited language (${pattern})`);
  const allowed = new Set([balanceCents, lateFeeCents, rentCents, balanceCents + (lateFeeCents || 0)].filter((v) => v > 0).map(money));
  for (const match of text.matchAll(/\$\s?([0-9][0-9,]*(?:\.[0-9]{1,2})?)/g)) {
    const normalized = money(Math.round(Number(match[1].replace(/,/g, '')) * 100));
    if (!allowed.has(normalized)) problems.push(`mentions an amount not in the ledger or lease (${match[0]})`);
  }
  if (stage === 'formal' && lateFeeCents > 0 && !draft.email_body.includes(money(lateFeeCents))) problems.push('formal notice must state the lease late fee');
  if (/late fee/i.test(text) && !(stage === 'formal' && lateFeeCents > 0)) problems.push('mentions a late fee it may not');
  if (payLink && !draft.email_body.includes(payLink)) problems.push('email is missing the pay link');
  return problems;
}

export function fallbackDraft(f) {
  if (f.stage === 'formal') {
    return {
      subject: `Notice of overdue rent - ${f.property} ${f.unit}`.slice(0, 120),
      email_body: [
        `Dear ${f.first_name ?? 'Resident'},`,
        '',
        `Our records show a balance of ${f.balance} for rent due ${f.due_date} (${f.period}) at ${f.property}, ${f.unit}, which is now ${f.days_late} days past due.`,
        f.late_fee ? `Under your lease, a late fee of ${f.late_fee} applies to rent that is paid late.` : null,
        '',
        `You can pay securely online at ${f.pay_link}. If you have already paid, thank you, and please disregard this notice. If you are having difficulty paying, please contact us so we can discuss options.`,
        '',
        `Sincerely,`,
        f.org_name ?? 'Property Management',
      ].filter((line) => line !== null).join('\n'),
      sms_body: `${f.org_name ?? 'Property Management'}: rent of ${f.balance} for ${f.period} is ${f.days_late} days past due. Pay at ${f.pay_link} or contact us if you need help. Reply STOP to opt out.`.slice(0, 320),
    };
  }
  return {
    subject: `Friendly reminder: rent for ${f.period}`,
    email_body: `Hi ${f.first_name ?? 'there'},\n\nJust a friendly reminder that ${f.balance} for ${f.period} rent (due ${f.due_date}) is still open. You can pay online at ${f.pay_link}.\n\nIf you've already paid, thank you! If anything is making it hard to pay this month, reply and let us know.\n\n${f.org_name ?? 'Property Management'}`,
    sms_body: `Hi ${f.first_name ?? 'there'}, a friendly reminder: ${f.balance} rent for ${f.period} is open. Pay at ${f.pay_link}. Reply STOP to opt out.`.slice(0, 320),
  };
}
