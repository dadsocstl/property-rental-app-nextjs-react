// Text screening for reviews, responses, disputes and renter profiles. The database is the authority
// (private.review_terms + private.check_text in supabase/migrations/*_applications_profiles_reviews.sql); this
// mirror gives instant feedback in the browser and enforces the same rules in demo mode. Keep both lists in step.

const P = 'profanity';
const X = 'protected';
const A = 'protected_ambiguous';

// [term, kind, category, match]
export const REVIEW_TERMS = [
  ['fuck', P, 'profanity', 'prefix'], ['shit', P, 'profanity', 'prefix'], ['bitch', P, 'profanity', 'prefix'],
  ['bastard', P, 'profanity', 'prefix'], ['asshole', P, 'profanity', 'prefix'], ['cunt', P, 'profanity', 'prefix'],
  ['dick', P, 'profanity', 'word'], ['dickhead', P, 'profanity', 'word'], ['slut', P, 'profanity', 'prefix'],
  ['whore', P, 'profanity', 'prefix'], ['retard', P, 'slur', 'prefix'],
  ['race', X, 'race or color', 'word'], ['racial', X, 'race or color', 'word'], ['ethnicity', X, 'national origin', 'word'],
  ['ethnic', X, 'national origin', 'word'], ['hispanic', X, 'national origin', 'word'], ['latino', X, 'national origin', 'word'],
  ['latina', X, 'national origin', 'word'], ['mexican', X, 'national origin', 'word'], ['asian', X, 'race or color', 'word'],
  ['african', X, 'race or color', 'word'], ['immigrant', X, 'national origin', 'prefix'], ['foreigner', X, 'national origin', 'prefix'],
  ['national origin', X, 'national origin', 'word'], ['nationality', X, 'national origin', 'word'],
  ['citizenship', X, 'national origin', 'word'], ['illegal alien', X, 'national origin', 'word'],
  ['accent', A, 'national origin', 'word'], ['black', A, 'race or color', 'word'], ['white', A, 'race or color', 'word'],
  ['religion', X, 'religion', 'word'], ['religious', X, 'religion', 'word'], ['christian', X, 'religion', 'prefix'],
  ['muslim', X, 'religion', 'prefix'], ['islam', X, 'religion', 'prefix'], ['jewish', X, 'religion', 'word'], ['jew', X, 'religion', 'word'],
  ['hindu', X, 'religion', 'prefix'], ['sikh', X, 'religion', 'prefix'], ['atheist', X, 'religion', 'prefix'],
  ['mosque', X, 'religion', 'word'], ['synagogue', X, 'religion', 'word'], ['church', A, 'religion', 'word'],
  ['gay', X, 'sex or sexual orientation', 'word'], ['lesbian', X, 'sex or sexual orientation', 'word'],
  ['homosexual', X, 'sex or sexual orientation', 'word'], ['transgender', X, 'sex or gender identity', 'word'],
  ['pregnant', X, 'familial status', 'word'], ['pregnancy', X, 'familial status', 'word'], ['single mom', X, 'familial status', 'word'],
  ['single mother', X, 'familial status', 'word'], ['single dad', X, 'familial status', 'word'], ['kids', A, 'familial status', 'word'],
  ['children', A, 'familial status', 'word'], ['baby', A, 'familial status', 'word'], ['toddler', A, 'familial status', 'word'],
  ['disabled', X, 'disability', 'word'], ['disability', X, 'disability', 'word'], ['handicap', X, 'disability', 'prefix'],
  ['wheelchair', X, 'disability', 'word'], ['mental illness', X, 'disability', 'word'], ['mentally ill', X, 'disability', 'word'],
  ['autistic', X, 'disability', 'word'], ['service animal', X, 'disability', 'word'], ['emotional support', X, 'disability', 'word'],
  ['section 8', X, 'source of income', 'word'], ['housing voucher', X, 'source of income', 'word'], ['welfare', X, 'source of income', 'word'],
  ['food stamps', X, 'source of income', 'word'], ['too old', X, 'age', 'word'], ['elderly', X, 'age', 'word'],
  ['divorced', A, 'marital status', 'word'],
];

const escape = (term) => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+');
const PATTERNS = REVIEW_TERMS.map(([term, kind, category, match]) => ({
  term,
  kind,
  category,
  // Postgres \m / \M word boundaries ~ JS lookarounds on letters and digits.
  re: new RegExp(`(?<![a-z0-9])${escape(term)}${match === 'word' ? '(?![a-z0-9])' : ''}`, 'i'),
}));

/** Returns { profane, protectedCategory, flagged[] } for a piece of text. */
export function screenText(text) {
  const value = String(text ?? '').toLowerCase();
  const hits = value ? PATTERNS.filter((p) => p.re.test(value)) : [];
  return {
    profane: hits.some((h) => h.kind === P),
    protectedCategory: hits.filter((h) => h.kind === X).map((h) => h.category).sort()[0] ?? null,
    flagged: [...new Set(hits.filter((h) => h.kind === A).map((h) => h.term))],
  };
}

/** Throws the same message the database raises; returns ambiguous terms for the moderator. */
export function checkText(text, what = 'Reviews') {
  const result = screenText(text);
  if (result.profane) throw new Error(`${what} cannot contain profanity or slurs`);
  if (result.protectedCategory) {
    throw new Error(
      `${what} cannot mention protected characteristics (${result.protectedCategory}). Fair housing law bars using them in housing decisions; describe the tenancy instead.`
    );
  }
  return result.flagged;
}
