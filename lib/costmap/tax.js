// Pure tax projection. No I/O. Every output that is not taken from a bill is marked as an estimate
// and carries a method string. Missing inputs produce nulls, never a guessed levy or assessed value.

export function isOddYear(year) {
  return Number(year) % 2 === 1;
}

export function closingYear(closingDate, asOf = new Date()) {
  if (closingDate) {
    const year = Number(String(closingDate).slice(0, 4));
    if (year >= 1990 && year <= 2100) return year;
  }
  return asOf.getFullYear();
}

/** First January 1 of an odd-numbered year that is strictly after the closing year's January 1. */
export function nextOddYearAfter(year) {
  return isOddYear(year) ? year + 2 : year + 1;
}

export function firstReassessmentYear(rule, year) {
  if (!rule) return null;
  if (rule.state === 'MO' || rule.reassessment_cycle === 'odd_year_january_1') {
    // Closing in an even year: the next odd year (often year 2) is the first reassessment.
    // Closing in an odd year: values were already set on January 1 of that year, so the first
    // reassessment after the sale is the following odd year (year 3).
    return isOddYear(year) ? year + 2 : year + 1;
  }
  if (rule.sale_resets_assessment) {
    // Acquisition-value or just-value reset: the new value generally hits the first full tax year
    // after closing (year 2), with possible mid-year supplementals in year 1.
    return year + 1;
  }
  // Annual appraisal (e.g. Texas): the next appraisal year, typically year 2.
  return year + 1;
}

function roundCents(value) {
  if (value == null || Number.isNaN(Number(value))) return null;
  return Math.round(Number(value));
}

export function taxFromAssessedAndLevy(assessedCents, ratePer100) {
  if (assessedCents == null || ratePer100 == null || ratePer100 <= 0) return null;
  // tax = assessed * (rate / 100)
  return roundCents((Number(assessedCents) * Number(ratePer100)) / 100);
}

export function assessedFromMarket(marketCents, ratio) {
  if (marketCents == null || ratio == null || ratio <= 0) return null;
  return roundCents(Number(marketCents) * Number(ratio));
}

/**
 * Project year-1 tax, the first-reassessment-year tax, and any escrow change.
 *
 * @param {object} args
 * @param {object|null} args.rule  Row from property_tax_state_rules
 * @param {number|null} args.levyRatePer100  Only a complete, official or user-supplied rate
 * @param {boolean} args.levyIsCompleteBillRate
 * @param {number|null} args.purchasePriceCents
 * @param {number|null} args.currentAssessedCents
 * @param {number|null} args.currentAnnualTaxCents
 * @param {string|null} args.closingDate  YYYY-MM-DD
 * @param {Date} [args.asOf]
 */
export function projectPropertyTax({
  rule,
  levyRatePer100,
  levyIsCompleteBillRate = false,
  levySource = null,
  purchasePriceCents,
  currentAssessedCents,
  currentAnnualTaxCents,
  closingDate,
  asOf = new Date(),
} = {}) {
  const year = closingYear(closingDate, asOf);
  const unavailable = (reason) => ({
    available: false,
    reason,
    closing_year: year,
    year1: null,
    year2: null,
    first_reassessment_year: rule ? firstReassessmentYear(rule, year) : null,
    annual_increase_cents: null,
    monthly_increase_cents: null,
    method: null,
    is_estimate: false,
    caveats: [],
    rule: rule
      ? {
          state: rule.state,
          name: rule.name,
          sale_resets_assessment: rule.sale_resets_assessment,
          citation: rule.citation,
          source_url: rule.source_url,
          source_as_of: rule.source_as_of,
        }
      : null,
  });

  if (!rule) {
    return unavailable('No cited state tax rule is on file for this property’s state. The tax line is not available.');
  }

  const caveats = [rule.year1_vs_reassessment_method];
  if (rule.homestead_cap_note) caveats.push(rule.homestead_cap_note);
  if (rule.notes) caveats.push(rule.notes);

  const usableLevy =
    levyRatePer100 != null && Number(levyRatePer100) > 0 && (levyIsCompleteBillRate || levySource === 'user')
      ? Number(levyRatePer100)
      : null;
  if (levyRatePer100 != null && Number(levyRatePer100) > 0 && !usableLevy) {
    caveats.push(
      'A published levy is on file but is not a complete bill rate for this parcel (for example a county component, or a county where rates vary by tax district). It was not used. Enter the current tax bill or the official total rate for this parcel.'
    );
  }

  // Year 1: prefer the actual current annual tax. Next, assessed × a usable levy.
  let year1Cents = currentAnnualTaxCents != null ? roundCents(currentAnnualTaxCents) : null;
  let year1Method =
    year1Cents != null
      ? 'Current annual tax as entered from the collector / tax bill (not estimated).'
      : null;
  let year1Estimate = false;
  if (year1Cents == null && currentAssessedCents != null && usableLevy != null) {
    year1Cents = taxFromAssessedAndLevy(currentAssessedCents, usableLevy);
    year1Method = `Estimated as current assessed value × a ${levySource === 'user' ? 'user-supplied' : 'published official'} levy of ${usableLevy} per $100 of assessed value.`;
    year1Estimate = true;
  }

  const reassessmentYear = firstReassessmentYear(rule, year);
  const year2IsReassessment = reassessmentYear === year + 1;

  // Projected market at reassessment: purchase price is evidence, never a certainty.
  const ratio = rule.residential_assessment_ratio != null ? Number(rule.residential_assessment_ratio) : null;
  let reassessedCents = null;
  let reassessMethod = null;
  if (rule.sale_resets_assessment && purchasePriceCents != null && ratio != null) {
    reassessedCents = assessedFromMarket(purchasePriceCents, ratio);
    reassessMethod = `Estimate: assessed value after the sale reset ≈ purchase price × the cited residential assessment ratio (${ratio}).`;
  } else if (purchasePriceCents != null && ratio != null) {
    reassessedCents = assessedFromMarket(purchasePriceCents, ratio);
    reassessMethod = `Estimate: assessed value at the next reassessment, using the purchase price as evidence of market value × the cited residential assessment ratio (${ratio}). The assessor is not required to set value equal to the sale price.`;
  }

  let reassessTaxCents = null;
  if (reassessedCents != null && usableLevy != null) {
    reassessTaxCents = taxFromAssessedAndLevy(reassessedCents, usableLevy);
    reassessMethod += ` Tax ≈ that assessed value × a levy of ${usableLevy} per $100. The levy itself may change (including statutory rollbacks).`;
  } else if (reassessedCents != null && currentAnnualTaxCents != null && currentAssessedCents) {
    // Scale the current bill by the change in assessed value, labeled as a rough estimate.
    const factor = reassessedCents / Number(currentAssessedCents);
    if (factor > 0 && Number.isFinite(factor)) {
      reassessTaxCents = roundCents(Number(currentAnnualTaxCents) * factor);
      reassessMethod +=
        ' Tax is scaled from the current bill by the ratio of estimated reassessed value to current assessed value, holding the levy constant (estimate).';
    }
  }

  // Year 2: if the first reassessment is later than year 2 (Missouri odd-year purchase), year 2 stays at year-1 tax.
  let year2Cents = null;
  let year2Method = null;
  let year2Estimate = false;
  if (year2IsReassessment) {
    year2Cents = reassessTaxCents;
    year2Method = reassessMethod;
    year2Estimate = reassessTaxCents != null;
  } else if (year1Cents != null) {
    year2Cents = year1Cents;
    year2Method = `The first cited reassessment year is ${reassessmentYear}, not ${year + 1}. Year-2 tax is shown as the same as year 1 in the absence of a mid-cycle reset (this state’s rule does not reset assessed value on sale).`;
    year2Estimate = year1Estimate;
  }

  const year1Monthly = year1Cents != null ? roundCents(year1Cents / 12) : null;
  const year2Monthly = year2Cents != null ? roundCents(year2Cents / 12) : null;
  const reassessMonthly = reassessTaxCents != null ? roundCents(reassessTaxCents / 12) : null;
  const annualIncrease =
    year1Cents != null && reassessTaxCents != null ? reassessTaxCents - year1Cents : null;

  if (year1Cents == null && reassessTaxCents == null) {
    return {
      ...unavailable(
        'A year-1 tax and a post-reassessment estimate both need a current tax bill, or a current assessed value plus a complete official (or user-entered) levy rate, and — for a projection — a purchase price.'
      ),
      caveats,
      levy_rate_per_100: usableLevy,
      levy_source: levySource,
    };
  }

  return {
    available: true,
    reason: null,
    closing_year: year,
    first_reassessment_year: reassessmentYear,
    year1: year1Cents != null ? { annual_cents: year1Cents, monthly_cents: year1Monthly, method: year1Method, is_estimate: year1Estimate } : null,
    year2: year2Cents != null ? { annual_cents: year2Cents, monthly_cents: year2Monthly, method: year2Method, is_estimate: year2Estimate } : null,
    first_reassessment:
      reassessTaxCents != null
        ? {
            year: reassessmentYear,
            annual_cents: reassessTaxCents,
            monthly_cents: reassessMonthly,
            estimated_assessed_cents: reassessedCents,
            method: reassessMethod,
            is_estimate: true,
          }
        : null,
    annual_increase_cents: annualIncrease,
    monthly_increase_cents: annualIncrease != null ? roundCents(annualIncrease / 12) : null,
    is_estimate: Boolean(year1Estimate || year2Estimate || reassessTaxCents != null),
    caveats,
    levy_rate_per_100: usableLevy,
    levy_source: levySource,
    rule: {
      state: rule.state,
      name: rule.name,
      sale_resets_assessment: rule.sale_resets_assessment,
      reassessment_cycle: rule.reassessment_cycle,
      residential_assessment_ratio: rule.residential_assessment_ratio,
      citation: rule.citation,
      source_name: rule.source_name,
      source_url: rule.source_url,
      source_as_of: rule.source_as_of,
    },
  };
}
