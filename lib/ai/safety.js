// Deterministic life-safety override for maintenance intake. Runs before (and regardless of) any model:
// a match is always an Emergency, and the tenant is told to get to safety and call 911 or the gas utility
// first. Patterns are deliberately broad; a false positive costs a fast call, a false negative can cost a life.

export const HAZARDS = [
  {
    id: 'gas',
    category: 'gas',
    label: 'possible gas leak',
    patterns: [/\bgas\s*(smell|odou?r|leak|line)\b/i, /\bsmell(s|ing)?\s+(of\s+|like\s+)?(natural\s+)?gas\b/i, /\brotten\s+eggs?\b/i, /\bsulfur\s+smell\b/i, /\bhissing\b.*\b(stove|furnace|meter|pipe)\b/i],
    instruction: (utility) =>
      `Leave the unit now and keep others out. Do not use light switches, flames, or phones inside. From outside, call 911 and the gas utility${utility ? ` (${utility})` : ''}.`,
  },
  {
    id: 'carbon_monoxide',
    category: 'fire_safety',
    label: 'carbon monoxide alarm',
    patterns: [/\bcarbon\s*monoxide\b/i, /\bco\s*(alarm|detector|monitor|sensor)\b/i, /\b(alarm|detector)\b.*\bco\b/i],
    instruction: () => 'Get everyone (and pets) outside into fresh air now, then call 911. Do not go back in until responders say it is safe.',
  },
  {
    id: 'fire',
    category: 'fire_safety',
    label: 'fire or smoke',
    patterns: [
      /\bfire\b(?!\s*(alarm|detector|extinguisher|place|pit|wood|department\s+inspection))/i,
      /\bon\s+fire\b/i,
      /\bflames?\b/i,
      /\bsmoke\b(?!\s*(detector|alarm)s?\b)/i,
      /\b(smoke|fire)\s*(alarm|detector)s?\b[^.]*\b(going\s+off|sounding|ringing|blaring|won'?t\s+stop)\b/i,
      /\bburning\s+smell\b/i,
      /\bsmell(s|ing)?\s+(of\s+|like\s+)?(something\s+)?burning\b/i,
    ],
    instruction: () => 'Get out and call 911 now. Close doors behind you if it is safe, and do not use the elevator.',
  },
  {
    id: 'electrical',
    category: 'electrical',
    label: 'sparking or live electrical hazard',
    patterns: [/\bspark(s|ing|ed)?\b/i, /\barc(ing)?\b.*\b(outlet|panel|breaker|wire)\b/i, /\b(outlet|panel|breaker|wire|wiring)\b.*\b(smok|melt|scorch|burn)/i, /\b(smok|melt|scorch|burn)\w*\b.*\b(outlet|panel|breaker|wire|wiring|switch|plug)\b/i, /\bexposed\s+(live\s+)?wires?\b/i, /\belectric(al)?\s+shock\b/i],
    instruction: () =>
      'Stay away from the outlet or panel and do not touch it. If it is safe to reach, switch off that breaker. If there is smoke, flame, or someone was shocked, call 911.',
  },
  {
    id: 'flooding',
    category: 'water_leak',
    label: 'flooding',
    patterns: [/\bflood(ing|ed)?\b/i, /\bburst\s+pipe\b/i, /\bpipe\s+(burst|broke)\b/i, /\bwater\s+(pouring|gushing|everywhere|coming\s+through\s+the\s+ceiling)\b/i, /\bsewage\b.*\b(backing|overflow)/i],
    instruction: () =>
      'If it is safe, turn off the main water shut-off valve and keep away from water near outlets or appliances. If water is touching electrical, leave and call 911.',
  },
];

/**
 * Returns { emergency, hazards: [{ id, category, label }], instructions: string[] } for free text
 * (ticket title + description, SMS body or call transcript).
 */
export function detectHazards(text, { gasUtilityPhone } = {}) {
  const value = String(text ?? '').slice(0, 20000);
  const found = HAZARDS.filter((hazard) => hazard.patterns.some((pattern) => pattern.test(value)));
  return {
    emergency: found.length > 0,
    hazards: found.map(({ id, category, label }) => ({ id, category, label })),
    instructions: found.map((hazard) => hazard.instruction(gasUtilityPhone)),
  };
}

/** Applies the override to a classification: a hazard always wins over the model. */
export function applySafetyOverride(classification, safety) {
  if (!safety?.emergency) return { ...classification, safety_override: false };
  const primary = safety.hazards[0];
  return {
    category: primary.category,
    urgency: 'emergency',
    diy_fixable: false,
    diy_steps: [],
    summary: classification?.summary || `Reported ${safety.hazards.map((h) => h.label).join(', ')}`,
    confidence: 1,
    safety_override: true,
    hazards: safety.hazards.map((h) => h.id),
  };
}
