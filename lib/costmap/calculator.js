// Assembles the buyer and renter "all-in" monthly cost views from cited figures, user inputs, and
// explicit estimates. Missing pieces stay "not available"; nothing is invented to fill a total.

import { projectPropertyTax } from './tax.js';

const dollars = (cents) =>
  cents == null ? null : (Number(cents) / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });

const line = ({ id, label, monthlyCents, annualCents, available = monthlyCents != null || annualCents != null, isEstimate = false, isOverride = false, isSample = false, method, source, asOf, caveats = [] }) => ({
  id,
  label,
  available,
  monthly_cents: monthlyCents ?? (annualCents != null ? Math.round(annualCents / 12) : null),
  annual_cents: annualCents ?? (monthlyCents != null ? monthlyCents * 12 : null),
  monthly_display: dollars(monthlyCents ?? (annualCents != null ? Math.round(annualCents / 12) : null)),
  is_estimate: isEstimate,
  is_override: isOverride,
  is_sample: isSample,
  method: method ?? null,
  source: source ?? null,
  as_of: asOf ?? null,
  caveats,
});

function sumAvailable(lines) {
  const ready = lines.filter((l) => l.available && l.monthly_cents != null);
  if (!ready.length) return { monthly_cents: null, complete: false };
  return { monthly_cents: ready.reduce((sum, l) => sum + l.monthly_cents, 0), complete: lines.every((l) => l.available) };
}

const PRINCIPAL_AND_INTEREST_METHOD =
  'Standard fully amortizing fixed-rate mortgage: M = P × r(1+r)^n / ((1+r)^n − 1), where P is the loan amount (purchase price minus down payment), r is the monthly interest rate, and n is the number of months. This is an estimate using the rate and term you entered, not a lender quote.';

export function mortgagePrincipalAndInterest({ purchasePriceCents, downPaymentCents, annualRatePercent, termYears }) {
  if (purchasePriceCents == null || annualRatePercent == null || termYears == null) {
    return { available: false, monthly_cents: null, method: PRINCIPAL_AND_INTEREST_METHOD, reason: 'Enter a purchase price, interest rate and term to estimate principal and interest.' };
  }
  const down = downPaymentCents ?? 0;
  const principal = Number(purchasePriceCents) - Number(down);
  if (principal <= 0) {
    return { available: false, monthly_cents: null, method: PRINCIPAL_AND_INTEREST_METHOD, reason: 'The down payment covers the purchase price; no loan payment is estimated.' };
  }
  const n = Number(termYears) * 12;
  const monthlyRate = Number(annualRatePercent) / 100 / 12;
  if (n <= 0 || monthlyRate < 0) {
    return { available: false, monthly_cents: null, method: PRINCIPAL_AND_INTEREST_METHOD, reason: 'Interest rate and term must be valid.' };
  }
  const payment =
    monthlyRate === 0
      ? principal / n
      : (principal * (monthlyRate * (1 + monthlyRate) ** n)) / ((1 + monthlyRate) ** n - 1);
  return {
    available: true,
    monthly_cents: Math.round(payment),
    loan_cents: Math.round(principal),
    method: PRINCIPAL_AND_INTEREST_METHOD,
    is_estimate: true,
  };
}

export function roofReserve({ roofYear, replacementCostCents, asOf = new Date(), typicalLifeYears = 25 }) {
  if (roofYear == null) {
    return line({
      id: 'roof_reserve',
      label: 'Roof replacement reserve',
      available: false,
      method: 'Enter the year the roof was installed. A monthly reserve is calculated only when a replacement cost is also entered.',
    });
  }
  const age = asOf.getFullYear() - Number(roofYear);
  const remaining = typicalLifeYears - age;
  const method =
    `Age is this calendar year minus the entered roof year (${roofYear}), currently ${age} year(s). ` +
    `Remaining life uses a ${typicalLifeYears}-year rule of thumb for a typical asphalt-shingle roof and is not an inspection of this roof. ` +
    'A monthly reserve is replacement cost ÷ remaining months, and is only shown when a replacement cost is entered. It is an estimate, not a contractor bid.';
  if (replacementCostCents == null) {
    return {
      ...line({
        id: 'roof_reserve',
        label: 'Roof replacement reserve',
        available: false,
        isEstimate: true,
        method,
      }),
      roof_year: Number(roofYear),
      roof_age_years: age,
      typical_life_years: typicalLifeYears,
      remaining_years: remaining,
      reason: remaining <= 0
        ? 'The roof is at or past the rule-of-thumb life. A replacement cost is still required to show a reserve; no cost is invented.'
        : 'Replacement cost not provided, so a monthly reserve is not available.',
    };
  }
  if (remaining <= 0) {
    return {
      ...line({
        id: 'roof_reserve',
        label: 'Roof replacement reserve',
        monthlyCents: Math.round(Number(replacementCostCents) / 12),
        isEstimate: true,
        method: method + ' Because remaining rule-of-thumb life is zero or negative, the reserve is shown as replacement cost spread over the next 12 months (estimate).',
      }),
      roof_year: Number(roofYear),
      roof_age_years: age,
      typical_life_years: typicalLifeYears,
      remaining_years: remaining,
    };
  }
  return {
    ...line({
      id: 'roof_reserve',
      label: 'Roof replacement reserve',
      monthlyCents: Math.round(Number(replacementCostCents) / (remaining * 12)),
      isEstimate: true,
      method,
    }),
    roof_year: Number(roofYear),
    roof_age_years: age,
    typical_life_years: typicalLifeYears,
    remaining_years: remaining,
  };
}

function specialAssessmentMonthly(inputs, asOf = new Date()) {
  const amount = inputs?.hoa_special_assessment_cents;
  if (amount == null) return null;
  const start = inputs.hoa_special_assessment_start ? new Date(`${inputs.hoa_special_assessment_start}T00:00:00`) : null;
  const end = inputs.hoa_special_assessment_end ? new Date(`${inputs.hoa_special_assessment_end}T00:00:00`) : null;
  if (start && asOf < start) return 0;
  if (end && asOf > end) return 0;
  if (start && end && end > start) {
    const months = Math.max(1, (end.getFullYear() - start.getFullYear()) * 12 + (end.getMonth() - start.getMonth()));
    return Math.round(Number(amount) / months);
  }
  // No window: show as a one-line note rather than inventing a period.
  return null;
}

export function buildAllInCost({
  mode = 'buyer', // 'buyer' | 'renter'
  rule,
  levy,
  inputs = {},
  insuranceAverage = null, // { annual_cents, policy_form, data_year, source_name, source_url, source_as_of, notes }
  electricAverage = null,
  mortgageInput = {},
  rentMonthlyCents = null,
  flood = null,
  asOf = new Date(),
  isSample = false,
} = {}) {
  const tax = projectPropertyTax({
    rule,
    levyRatePer100: inputs.levy_rate_per_100 ?? levy?.rate_per_100,
    levyIsCompleteBillRate: Boolean(inputs.levy_rate_per_100) || Boolean(levy?.is_complete_bill_rate),
    levySource: inputs.levy_rate_per_100 != null ? 'user' : levy?.is_complete_bill_rate ? 'official' : null,
    purchasePriceCents: inputs.listing_price_cents ?? mortgageInput.purchasePriceCents,
    currentAssessedCents: inputs.current_assessed_value_cents,
    currentAnnualTaxCents: inputs.current_annual_tax_cents,
    closingDate: mortgageInput.closingDate,
    asOf,
  });

  const taxLine = line({
    id: 'property_tax',
    label: mode === 'renter' ? 'Property tax (usually included in rent unless shown on a bill)' : 'Property tax escrow (year 1)',
    monthlyCents: mode === 'renter' ? null : tax.year1?.monthly_cents ?? null,
    annualCents: mode === 'renter' ? null : tax.year1?.annual_cents ?? null,
    available: mode === 'renter' ? false : Boolean(tax.year1),
    isEstimate: Boolean(tax.year1?.is_estimate),
    isSample,
    method: mode === 'renter'
      ? 'Renters typically do not pay the property tax bill directly. It is omitted from the renter total unless a separately billed amount is entered later.'
      : tax.year1?.method ?? tax.reason,
    source: tax.rule
      ? { name: tax.rule.source_name ?? tax.rule.citation, url: tax.rule.source_url, as_of: tax.rule.source_as_of, citation: tax.rule.citation }
      : null,
    asOf: tax.rule?.source_as_of,
    caveats: tax.caveats,
  });

  const mortgage = mortgagePrincipalAndInterest({
    purchasePriceCents: inputs.listing_price_cents ?? mortgageInput.purchasePriceCents,
    downPaymentCents: mortgageInput.downPaymentCents,
    annualRatePercent: mortgageInput.annualRatePercent,
    termYears: mortgageInput.termYears,
  });
  const mortgageLine = line({
    id: 'mortgage',
    label: 'Mortgage principal and interest',
    monthlyCents: mode === 'buyer' && mortgage.available ? mortgage.monthly_cents : null,
    available: mode === 'buyer' && mortgage.available,
    isEstimate: true,
    method: mortgage.method + (mortgage.reason ? ` ${mortgage.reason}` : ''),
  });

  const hasQuote = inputs.insurance_quote_annual_cents != null;
  const insuranceAnnual = hasQuote
    ? inputs.insurance_quote_annual_cents
    : insuranceAverage?.average_annual_premium_cents ?? insuranceAverage?.annual_cents ?? null;
  const insuranceLine = line({
    id: 'insurance',
    label: mode === 'renter' ? 'Renter’s insurance (HO-4 average or your quote)' : 'Homeowners insurance (HO-3 average or your quote)',
    annualCents: insuranceAnnual,
    available: insuranceAnnual != null,
    isEstimate: !hasQuote && insuranceAnnual != null,
    isOverride: hasQuote,
    isSample,
    method: hasQuote
      ? `User-entered annual premium${inputs.insurance_quote_issuer ? ` from ${inputs.insurance_quote_issuer}` : ''}${inputs.insurance_quote_as_of ? `, dated ${inputs.insurance_quote_as_of}` : ''}. This overrides any statewide average.`
      : insuranceAnnual != null
        ? `Statewide average annual premium from the cited NAIC report (data year ${insuranceAverage.data_year}), not a quote for this property or climate zone. Enter a quote to replace it.`
        : 'No user-entered quote and no cited statewide average is on file for this state and policy form.',
    source: hasQuote
      ? { name: inputs.insurance_quote_issuer ?? 'User-entered quote', as_of: inputs.insurance_quote_as_of }
      : insuranceAverage
        ? { name: insuranceAverage.source_name, url: insuranceAverage.source_url, as_of: insuranceAverage.source_as_of }
        : null,
    asOf: hasQuote ? inputs.insurance_quote_as_of : insuranceAverage?.source_as_of,
    caveats: [
      ...(insuranceAverage?.notes ? [insuranceAverage.notes] : []),
      flood?.in_special_flood_hazard_area
        ? 'This property’s FEMA flood zone is a Special Flood Hazard Area. The homeowners average does not include a flood-insurance premium; no flood premium is invented. Ask an insurer for a quote.'
        : flood?.zone
          ? `FEMA flood zone ${flood.zone} is shown on the neighborhood card. It is not a flood-insurance quote.`
          : 'Flood insurance is not included unless you enter it as part of a quote.',
    ],
  });

  const utility = (type, overrideCents, average, label) => {
    if (overrideCents != null) {
      return line({
        id: type,
        label,
        monthlyCents: overrideCents,
        isOverride: true,
        isSample,
        method: inputs.utilities_override_note
          ? `User- or landlord-entered monthly amount. ${inputs.utilities_override_note}`
          : 'User- or landlord-entered monthly amount for this unit.',
      });
    }
    if (average?.average_monthly_cents != null) {
      return line({
        id: type,
        label,
        monthlyCents: average.average_monthly_cents,
        isEstimate: true,
        isSample,
        method: `State residential average monthly bill from ${average.source_name} (data year ${average.data_year}). Not a history for this unit.`,
        source: { name: average.source_name, url: average.source_url, as_of: average.source_as_of },
        asOf: average.source_as_of,
        caveats: average.notes ? [average.notes] : [],
      });
    }
    return line({
      id: type,
      label,
      available: false,
      method: `No user-entered amount and no cited ${type} average is on file for this state.`,
    });
  };

  const electricLine = utility('electric', inputs.electric_monthly_override_cents, electricAverage, 'Electricity');
  const gasLine = utility('gas', inputs.gas_monthly_override_cents, null, 'Natural gas');
  const waterLine = utility('water', inputs.water_monthly_override_cents, null, 'Water');
  const trashLine = utility('trash', inputs.trash_monthly_override_cents, null, 'Trash');

  const hoaDues = line({
    id: 'hoa_dues',
    label: 'HOA dues',
    monthlyCents: inputs.hoa_dues_monthly_cents,
    available: inputs.hoa_dues_monthly_cents != null,
    isOverride: true,
    isSample,
    method: inputs.hoa_dues_monthly_cents != null
      ? `Landlord- or HOA-entered monthly dues${inputs.hoa_name ? ` (${inputs.hoa_name})` : ''}.`
      : 'No HOA dues have been entered. This is shown as not available rather than assumed to be zero, except where the landlord has explicitly entered 0.',
  });

  const specialMonthly = specialAssessmentMonthly(inputs, asOf);
  const hoaSpecial = line({
    id: 'hoa_special',
    label: 'HOA special assessment (monthly share)',
    monthlyCents: specialMonthly,
    available: specialMonthly != null,
    isEstimate: specialMonthly != null && Boolean(inputs.hoa_special_assessment_start && inputs.hoa_special_assessment_end),
    isSample,
    method:
      inputs.hoa_special_assessment_cents == null
        ? 'No special assessment has been entered.'
        : specialMonthly == null
          ? `A special assessment of ${dollars(inputs.hoa_special_assessment_cents)} is on file, but no start and end dates were provided, so a monthly share is not calculated.`
          : 'Monthly share = entered special assessment ÷ the number of months between the entered start and end dates (estimate of cash flow, not legal advice).',
  });

  const roof = mode === 'buyer' ? roofReserve({ roofYear: inputs.roof_year, replacementCostCents: inputs.roof_replacement_cost_cents, asOf }) : line({
    id: 'roof_reserve',
    label: 'Roof replacement reserve',
    available: false,
    method: 'Omitted from the renter view (a landlord cost unless a lease says otherwise).',
  });

  const rentLine = line({
    id: 'rent',
    label: 'Base rent',
    monthlyCents: rentMonthlyCents,
    available: mode === 'renter' && rentMonthlyCents != null,
    method: 'Monthly rent from the listing.',
  });

  const buyerLines = [mortgageLine, taxLine, insuranceLine, electricLine, gasLine, waterLine, trashLine, hoaDues, hoaSpecial, roof];
  const renterLines = [rentLine, taxLine, insuranceLine, electricLine, gasLine, waterLine, trashLine, hoaDues, hoaSpecial];
  const lines = mode === 'renter' ? renterLines : buyerLines;
  const totals = sumAvailable(lines);

  return {
    mode,
    is_sample: Boolean(isSample),
    as_of: asOf.toISOString().slice(0, 10),
    lines,
    total_monthly_cents: totals.monthly_cents,
    total_monthly_display: dollars(totals.monthly_cents),
    total_is_complete: totals.complete,
    total_method: totals.complete
      ? 'Sum of every line, including estimates and overrides as labeled.'
      : 'Sum of the lines that have a figure. Lines marked “not available” are omitted, so this is not a complete all-in total.',
    tax,
    hoa_rental_cap: inputs.hoa_rental_cap ?? null,
    hoa_name: inputs.hoa_name ?? null,
    hoa_notes: inputs.hoa_notes ?? null,
    flood,
  };
}
