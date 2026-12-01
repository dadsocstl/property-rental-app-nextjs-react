// Fair Housing language check for off-market listings and messages.
// This is a conservative phrase screen for the federal protected classes. It is not a legal
// determination and will both miss some violations and occasionally flag innocent wording.
// Source: Fair Housing Act, 42 U.S.C. §§ 3601–3619; HUD Fair Housing Act overview.
// Protected classes under federal law: race, color, national origin, religion, sex
// (including sexual orientation and gender identity, per HUD’s 2021 interpretation),
// familial status, and disability. Retrieved 30 November 2026.
// https://www.hud.gov/program_offices/fair_housing_equal_opp/fair_housing_act_overview

export const FAIR_HOUSING_SOURCE = {
  label: 'Fair Housing Act, 42 U.S.C. §§ 3601–3619',
  url: 'https://www.hud.gov/program_offices/fair_housing_equal_opp/fair_housing_act_overview',
  retrieved: '2026-11-30',
};

// Phrases are matched as whole words / short clauses. Keep this list conservative and documented.
const PHRASES = [
  // Race / color / national origin
  'no blacks', 'no black people', 'whites only', 'white only', 'no whites',
  'no asians', 'no hispanics', 'no mexicans', 'no immigrants', 'no foreigners',
  'no refugees', 'american born only', 'english only speakers', 'no spanish',
  // Religion
  'christians only', 'christian only', 'no christians', 'jews only', 'no jews',
  'muslims only', 'no muslims', 'no islam', 'church-going only',
  // Sex / gender
  'men only', 'women only', 'males only', 'females only', 'no men', 'no women',
  'no gays', 'no lesbians', 'heterosexual only', 'straight only',
  // Familial status
  'no kids', 'no children', 'no child', 'adults only', 'adults-only',
  'no families with children', 'no toddlers', 'no infants', 'couples only no children',
  // Disability
  'no disabled', 'no handicapped', 'able-bodied only', 'no wheelchairs',
  'no service animals', 'no guide dogs',
];

export function normalizeForScreen(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/[_.,;:!?()[\]{}"“”]/g, ' ')
    .replace(/-/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

export function findFairHousingIssues(text) {
  const haystack = ` ${normalizeForScreen(text)} `;
  const hits = [];
  for (const phrase of PHRASES) {
    const needle = ` ${phrase} `;
    if (haystack.includes(needle)) hits.push(phrase);
  }
  // Also catch "no kids." already normalized. Hyphen variants handled above.
  return [...new Set(hits)];
}

export function fairHousingCheck(text) {
  const hits = findFairHousingIssues(text);
  return {
    ok: hits.length === 0,
    hits,
    message: hits.length
      ? `This text may describe people using a protected class under the Fair Housing Act (${hits.join(', ')}). Remove any preference, limitation, or discrimination based on race, color, national origin, religion, sex, familial status, or disability. This automated check is not legal advice.`
      : null,
  };
}

// Filters that must never appear on seeker criteria or listing forms.
export const PROHIBITED_FILTERS = [
  'race', 'color', 'national_origin', 'religion', 'sex', 'gender',
  'familial_status', 'disability', 'children', 'kids',
];
