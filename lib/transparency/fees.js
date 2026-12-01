// Totals for itemized listing fees. Amounts come only from stored rows plus the listing's base rent.

export const FEE_CATEGORIES = {
  monthly_mandatory: 'Mandatory monthly',
  monthly_conditional: 'Conditional monthly',
  one_time: 'One-time move-in',
};

export const SUGGESTED_FEE_NAMES = {
  monthly_mandatory: ['Valet trash', 'Package locker', 'Tech fee', 'Pest control', 'Amenity fee'],
  monthly_conditional: ['Pet rent', 'Parking', 'Storage locker'],
  one_time: ['Security deposit', 'Application fee', 'Admin / community fee', 'First month rent', 'Last month rent'],
};

export function dollarsToCents(value) {
  if (value == null || value === '') return 0;
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.round(number * 100);
}

export function baseRentCents(property) {
  if (property?.rate_monthly_cents != null) return Number(property.rate_monthly_cents) || 0;
  if (property?.rates?.monthly != null) return dollarsToCents(property.rates.monthly);
  if (property?.rate_monthly != null) return dollarsToCents(property.rate_monthly);
  return 0;
}

export function summarizeFees({ property, fees = [], includeConditional = false } = {}) {
  const active = (fees ?? []).filter((fee) => fee.is_active !== false);
  const monthlyMandatory = active.filter((fee) => fee.category === 'monthly_mandatory' && fee.required !== false);
  const monthlyConditional = active.filter((fee) => fee.category === 'monthly_conditional');
  const oneTime = active.filter((fee) => fee.category === 'one_time');
  const sum = (rows) => rows.reduce((total, fee) => total + Number(fee.amount_cents || 0), 0);
  const base = baseRentCents(property);
  const mandatoryMonthly = sum(monthlyMandatory);
  const conditionalMonthly = sum(monthlyConditional);
  const moveIn = sum(oneTime);
  const applicationFees = oneTime.filter((fee) => /application/i.test(fee.name));
  return {
    base_rent_cents: base,
    mandatory_monthly_fees_cents: mandatoryMonthly,
    total_mandatory_monthly_cents: base + mandatoryMonthly,
    conditional_monthly_fees_cents: conditionalMonthly,
    total_monthly_if_conditional_cents: includeConditional ? base + mandatoryMonthly + conditionalMonthly : null,
    move_in_cents: moveIn,
    total_move_in_cash_cents: moveIn,
    application_fees: applicationFees.map((fee) => ({
      name: fee.name,
      amount_cents: fee.amount_cents,
      refundable: Boolean(fee.refundable),
      refund_policy: fee.refund_policy ?? null,
    })),
    monthly_mandatory: monthlyMandatory,
    monthly_conditional: monthlyConditional,
    one_time: oneTime,
    has_itemization: active.length > 0,
    is_sample: active.some((fee) => fee.is_sample),
  };
}

export function compareListings(entries) {
  return (entries ?? []).map((entry) => {
    const summary = summarizeFees(entry);
    return {
      property_id: entry.property?._id ?? entry.property?.id ?? null,
      name: entry.property?.name ?? 'Listing',
      street: entry.property?.location?.street ?? entry.property?.street ?? null,
      city: entry.property?.location?.city ?? entry.property?.city ?? null,
      ...summary,
      is_sample: Boolean(entry.property?.is_sample) || summary.is_sample,
    };
  });
}
