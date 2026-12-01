// Deterministic lease-clause rules. Flags are pointers into the uploaded text, not legal conclusions.
export const RULES_VERSION = '2026.11.1';

const RULES = [
  {
    id: 'auto_renewal',
    severity: 'high',
    title: 'Automatic renewal',
    explanation:
      'This language may renew the lease automatically unless the renter gives notice by a deadline. Note the notice window and how to stop a renewal before you sign.',
    regex: /automat(ic|ically)\s+renew|auto-?renew|shall\s+renew(?:\s+itself)?(?:\s+for)?|successive\s+(?:term|period)|renews?\s+for\s+(?:an\s+)?additional/i,
  },
  {
    id: 'late_fee',
    severity: 'medium',
    title: 'Late fee',
    explanation:
      'A late-fee clause was found. Compare the amount or percentage with the rent and with any cap that applies where the property is located. This scan does not decide whether a fee is lawful.',
    regex: /late\s+fee|late\s+charge|overdue\s+(?:rent\s+)?(?:fee|charge)|fee\s+for\s+late|interest\s+of\s+\d/i,
  },
  {
    id: 'excessive_late_fee',
    severity: 'high',
    title: 'Late fee that may be high relative to rent',
    explanation:
      'The late fee is described as a large flat amount (\$150 or more) or 10% or more of rent. That can be a red flag in some places, but only a lawyer or the statute that applies to this lease can say whether it is allowed.',
    regex: /late\s+(?:fee|charge)[^\n.]{0,80}(\$|usd)?\s*(?:1[5-9]\d|[2-9]\d{2,}|\d{4,})|late\s+(?:fee|charge)[^\n.]{0,80}(1[0-9]|[2-9]\d)\s*%/i,
  },
  {
    id: 'maintenance_shift',
    severity: 'high',
    title: 'Non-standard maintenance liability',
    explanation:
      'This clause may push major repairs (structure, roof, HVAC, or “all repairs”) onto the renter, or ask the renter to accept the home “as is.” Habitability rules in many places still apply even if a lease says otherwise.',
    regex: /tenant(?:\s+shall|\s+agrees\s+to)?\s+(?:be\s+)?(?:solely\s+)?responsible\s+for\s+(?:all|any|major|structural|hvac|heating|roof)|as[\s-]+is(?:\s+condition)?|waives?\s+(?:the\s+)?(?:implied\s+)?warranty\s+of\s+habitability|landlord\s+(?:shall\s+)?not\s+be\s+(?:liable|responsible)\s+for\s+(?:repairs|maintenance|habitability)/i,
  },
  {
    id: 'waived_rights',
    severity: 'high',
    title: 'Waiver of legal rights',
    explanation:
      'The lease may ask the renter to give up a jury trial, notice, the right to sue, habitability protections, or other statutory rights. Some waivers are unenforceable; this is a flag to review, not a conclusion.',
    regex: /waiv(?:e|es|er|ing)\s+(?:of\s+)?(?:the\s+|any\s+|all\s+|and\s+all\s+)*(?:right|jury|notice|habitability|statutory|claim|warranty)|confess(?:ion)?\s+of\s+judgment|jury\s+trial\s+(?:is\s+)?waived|agrees?\s+not\s+to\s+(?:sue|bring\s+(?:a\s+)?claim)/i,
  },
  {
    id: 'self_help_lockout',
    severity: 'high',
    title: 'Self-help eviction or lockout',
    explanation:
      'Language about changing locks, shutting off utilities, or removing belongings without a court process can conflict with eviction procedure. Get advice before agreeing to it.',
    regex: /change(?:s|ing)?\s+the\s+locks|lock\s+out|shut\s+off\s+(?:the\s+)?utilit|self-?help\s+eviction|remove\s+(?:the\s+)?tenant['’]?s\s+(?:belongings|property)\s+without/i,
  },
  {
    id: 'entry_without_notice',
    severity: 'medium',
    title: 'Entry with little or no notice',
    explanation:
      'This clause may let the landlord enter with no notice or on very short notice, including for reasons other than an emergency. Check what notice is required where the property is.',
    regex: /enter(?:\s+the\s+(?:premises|unit|dwelling))?[^\n.]{0,80}(without\s+(?:prior\s+)?notice|any\s+time|at\s+any\s+time)|right\s+of\s+(?:access|entry)[^\n.]{0,60}without\s+notice/i,
  },
  {
    id: 'unilateral_change',
    severity: 'medium',
    title: 'Unilateral lease changes',
    explanation:
      'The landlord may be allowed to change rules, fees, or terms during the lease without the renter’s agreement. Read how notice works and what can change.',
    regex: /landlord\s+may\s+(?:amend|modify|change|update)\s+(?:this\s+(?:lease|agreement)|the\s+(?:rules|terms|fees|rent))|subject\s+to\s+change\s+(?:at\s+any\s+time|without\s+notice)/i,
  },
  {
    id: 'rent_acceleration',
    severity: 'high',
    title: 'Rent acceleration',
    explanation:
      'An acceleration clause can make the rest of the lease’s rent due at once after a default. That is a serious money term to review before signing.',
    regex: /accelerat(?:e|ion)\s+(?:the\s+)?(?:remaining\s+)?rent|entire\s+(?:unpaid\s+)?(?:balance|rent)\s+(?:shall\s+)?(?:be|become)s?\s+(?:immediately\s+)?due/i,
  },
  {
    id: 'one_sided_attorney_fees',
    severity: 'medium',
    title: 'One-sided attorney’s fees',
    explanation:
      'Attorney’s fees appear to be available only to the landlord. Some places treat fee-shifting as reciprocal even when a lease is one-sided.',
    regex: /attorney['’]?s?\s+fees[^\n.]{0,100}(landlord|lessor|owner)(?![^\n.]{0,80}tenant)|(?:landlord|lessor)\s+shall\s+be\s+entitled\s+to\s+(?:recover\s+)?(?:reasonable\s+)?attorney/i,
  },
  {
    id: 'mandatory_arbitration',
    severity: 'medium',
    title: 'Mandatory arbitration or class-action waiver',
    explanation:
      'The lease may require arbitration and/or bar class actions. That affects how a dispute can be heard. This is not advice on whether the clause is enforceable.',
    regex: /binding\s+arbitration|mandatory\s+arbitration|class[\s-]?action\s+waiver|waiv(?:e|es|er)[^\n.]{0,60}class[\s-]?action/i,
  },
  {
    id: 'joint_several_harsh',
    severity: 'low',
    title: 'Joint and several liability',
    explanation:
      'Roommates or co-signers may each be responsible for the full rent and damages, not just a share.',
    regex: /joint(?:ly)?\s+and\s+several(?:ly)?/i,
  },
  {
    id: 'early_termination_penalty',
    severity: 'medium',
    title: 'Early-termination penalty',
    explanation:
      'Breaking the lease may trigger a fixed buyout, several months of rent, or loss of the deposit on top of other amounts. Read the conditions and the total cost.',
    regex: /early\s+terminat|break(?:ing)?\s+(?:this\s+)?(?:the\s+)?lease|cancellation\s+fee|lease\s+break(?:age)?\s+fee/i,
  },
  {
    id: 'utilities_common_area',
    severity: 'medium',
    title: 'Responsibility for common-area or other units’ utilities',
    explanation:
      'The renter may be asked to pay utilities that serve common areas or other dwellings. Confirm what is separately metered.',
    regex: /utilit(?:y|ies)[^\n.]{0,80}(common\s+area|other\s+units?|house\s+meter|master[\s-]?meter)/i,
  },
];

function excerptAround(text, index, length) {
  const start = Math.max(0, index - 80);
  const end = Math.min(text.length, index + length + 80);
  const snippet = text.slice(start, end).replace(/\s+/g, ' ').trim();
  return `${start > 0 ? '…' : ''}${snippet}${end < text.length ? '…' : ''}`.slice(0, 2000);
}

function nearbyHeading(text, index) {
  const prefix = text.slice(Math.max(0, index - 800), index);
  const heading = prefix.match(/(?:^|\n)\s*(?:section|article|paragraph|clause)?\s*(\d+(?:\.\d+)*)[:.\s]+([^\n]{3,80})/i);
  if (heading) return `Section ${heading[1]} (${heading[2].trim()})`.slice(0, 200);
  const caps = prefix.match(/(?:^|\n)\s*([A-Z][A-Z\s]{8,60})\s*$/m);
  if (caps) return caps[1].replace(/\s+/g, ' ').trim().slice(0, 200);
  return null;
}

export function scanLeaseText(text) {
  const body = String(text ?? '');
  const flags = [];
  if (!body.trim()) return { rules_version: RULES_VERSION, flags: [] };
  for (const rule of RULES) {
    const match = body.match(rule.regex);
    if (!match) continue;
    const index = match.index ?? 0;
    flags.push({
      rule_id: rule.id,
      severity: rule.severity,
      title: rule.title,
      explanation: rule.explanation,
      excerpt: excerptAround(body, index, match[0].length),
      clause_citation: nearbyHeading(body, index),
      source: 'rules',
      char_start: index,
      char_end: index + match[0].length,
    });
  }
  return { rules_version: RULES_VERSION, flags };
}

export const LEASE_SCAN_DISCLAIMER =
  'This scan is a reading aid, not legal advice, a legal opinion, or a promise that any clause is valid or invalid. It can miss issues, misread formatting, and does not apply the law of any state. Talk to a licensed attorney in the place where the property is before you sign.';
