// Fair Housing-safe prescreen rules (pure, unit-tested).
//
// Only four things are ever asked or used: desired move-in date, monthly income (all lawful sources), pets,
// and the number of occupants. Criteria come from the property's published screening_criteria row and are
// applied identically to every applicant. Nothing about race, color, religion, sex, national origin,
// familial status (children), disability, age, marital status, sexual orientation, gender identity or any
// other protected class is asked, stored or used. Assistance animals are not pets and never count against
// pet rules. Where local law bans source-of-income discrimination (default on), vouchers and benefits
// count, and the income test applies to the tenant-paid portion of the rent.

export const ALLOWED_FIELDS = ['unit_id', 'move_in_date', 'monthly_income', 'housing_assistance_monthly', 'pets_count', 'pet_types', 'occupants'];
const PET_TYPES = ['cat', 'dog', 'other'];

export const DEFAULT_CRITERIA = {
  min_income_to_rent: 3,
  occupants_per_bedroom: 2,
  extra_occupants: 1,
  pet_policy: 'cats_and_dogs',
  max_pets: 2,
  max_move_in_days: 90,
};

/** Strictly parses tool/form input. Throws with a user-safe message on anything unexpected. */
export function parsePrescreenAnswers(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Answers are missing');
  const extra = Object.keys(raw).filter((key) => !ALLOWED_FIELDS.includes(key));
  if (extra.length) {
    throw new Error('Only the move-in date, monthly income, pets and the number of occupants are used for prescreening.');
  }
  const moveIn = String(raw.move_in_date ?? '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(moveIn) || Number.isNaN(Date.parse(`${moveIn}T00:00:00Z`))) throw new Error('Move-in date must be YYYY-MM-DD');
  const income = Number(raw.monthly_income);
  if (!Number.isFinite(income) || income < 0 || income > 10_000_000) throw new Error('Monthly income must be a dollar amount');
  const assistance = raw.housing_assistance_monthly == null || raw.housing_assistance_monthly === '' ? 0 : Number(raw.housing_assistance_monthly);
  if (!Number.isFinite(assistance) || assistance < 0 || assistance > 1_000_000) throw new Error('Housing assistance must be a dollar amount');
  const occupants = Number(raw.occupants);
  if (!Number.isInteger(occupants) || occupants < 1 || occupants > 20) throw new Error('Occupants must be a whole number from 1 to 20');
  const petsCount = raw.pets_count == null || raw.pets_count === '' ? 0 : Number(raw.pets_count);
  if (!Number.isInteger(petsCount) || petsCount < 0 || petsCount > 10) throw new Error('Pets must be a whole number');
  const petTypes = [...new Set((Array.isArray(raw.pet_types) ? raw.pet_types : String(raw.pet_types ?? '').split(','))
    .map((t) => String(t).trim().toLowerCase()).filter(Boolean))];
  if (petTypes.some((t) => !PET_TYPES.includes(t))) throw new Error('Pet types must be cat, dog or other');
  return {
    move_in_date: moveIn,
    monthly_income_cents: Math.round(income * 100),
    assistance_cents: Math.round(assistance * 100),
    pets: { count: petsCount, types: petsCount ? petTypes : [] },
    occupants,
  };
}

const petAllowed = (policy, type) =>
  policy === 'all' || (policy === 'cats_and_dogs' && (type === 'cat' || type === 'dog')) || (policy === 'cats' && type === 'cat') || (policy === 'dogs' && type === 'dog');

/**
 * Returns { result: 'qualified' | 'not_qualified', reasons: string[], required_income_cents, max_occupants }.
 * unit: { bedrooms, market_rent_cents }. today: 'YYYY-MM-DD'.
 */
export function evaluatePrescreen({ criteria, unit, answers, countAllLawfulIncome = true, today }) {
  const c = { ...DEFAULT_CRITERIA, ...(criteria ?? {}) };
  const reasons = [];
  const rent = Number(unit.market_rent_cents ?? 0);
  const tenantPortion = countAllLawfulIncome ? Math.max(rent - (answers.assistance_cents || 0), 0) : rent;
  const required = Math.ceil(tenantPortion * Number(c.min_income_to_rent));
  if (answers.monthly_income_cents < required) reasons.push('income_below_published_minimum');

  const maxOccupants = Math.max(1, Math.ceil(Number(unit.bedrooms ?? 1))) * c.occupants_per_bedroom + c.extra_occupants;
  if (answers.occupants > maxOccupants) reasons.push('occupancy_above_published_limit');

  if (answers.pets.count > 0) {
    if (c.pet_policy === 'none') reasons.push('pets_not_accepted');
    else {
      if (answers.pets.count > c.max_pets) reasons.push('too_many_pets');
      if (answers.pets.types.some((t) => !petAllowed(c.pet_policy, t))) reasons.push('pet_type_not_accepted');
    }
  }

  const days = Math.round((Date.parse(`${answers.move_in_date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000);
  if (days < 0) reasons.push('move_in_date_in_past');
  else if (days > c.max_move_in_days) reasons.push('move_in_too_far_out');

  return { result: reasons.length ? 'not_qualified' : 'qualified', reasons, required_income_cents: required, max_occupants: maxOccupants };
}

export const REASON_TEXT = {
  income_below_published_minimum: 'the monthly income is below the published income requirement for this home',
  occupancy_above_published_limit: 'the number of occupants is above the published occupancy limit for this home',
  pets_not_accepted: 'this home does not accept pets (assistance animals are not pets and are always considered)',
  too_many_pets: 'this home allows fewer pets',
  pet_type_not_accepted: 'this home does not accept that type of pet (assistance animals are not pets)',
  move_in_date_in_past: 'the move-in date is in the past',
  move_in_too_far_out: 'the move-in date is further out than this home is being held',
};
