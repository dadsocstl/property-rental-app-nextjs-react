// Rent-versus-sell / keep-as-rental projection over 1–10 years.
// All money is integer cents. Rates are fractions. Every operating assumption is user-entered.
// Rent may come from a cached RentCast estimate or from the user; both are labeled as estimates.

import { SOURCES, DISCLAIMER } from '@/lib/offmarket/sources';
import { computeNetSheet, dollars } from '@/lib/offmarket/net-sheet';

const n = (value) => {
  const num = Number(value);
  return Number.isFinite(num) ? num : 0;
};
const cents = (value) => Math.round(n(value));
const clampRate = (value) => Math.min(1, Math.max(0, n(value) || 0));

export function defaultRentVsSellInput() {
  return {
    years: 5,
    monthlyRentCents: 0,
    rentSource: 'user', // 'user' | 'rentcast'
    rentSourceLabel: null,
    rentRetrievedAt: null,
    vacancyRate: 0,
    managementRate: 0, // fraction of collected rent
    maintenanceAnnualCents: 0,
    capexAnnualCents: 0,
    insuranceAnnualCents: 0,
    propertyTaxAnnualCents: 0,
    otherAnnualCents: 0,
    appreciationRate: 0,
    annualDebtServiceCents: 0,
    depreciableBasisCents: 0,
    landBasisCents: 0,
    // Starting current-sale assumptions (passed through to the net sheet at year 0 and at exit).
    netSheet: null,
  };
}

export function annualDepreciationCents(depreciableBasisCents) {
  const basis = Math.max(0, cents(depreciableBasisCents));
  return Math.round(basis / SOURCES.depreciationPeriod.years);
}

export function computeRentVsSell(raw = {}, netSheetInput = {}) {
  const input = { ...defaultRentVsSellInput(), ...raw };
  const years = Math.min(10, Math.max(1, Math.round(n(input.years) || 1)));
  const startValue = Math.max(0, cents(netSheetInput.salePriceCents));
  const monthlyRent = Math.max(0, cents(input.monthlyRentCents));
  const vacancy = clampRate(input.vacancyRate);
  const management = clampRate(input.managementRate);
  const appreciation = n(input.appreciationRate); // may be negative
  const debt = Math.max(0, cents(input.annualDebtServiceCents));
  const depreciable = Math.max(0, cents(input.depreciableBasisCents) || (cents(netSheetInput.purchasePriceCents) + cents(netSheetInput.improvementsCents) - cents(input.landBasisCents)));
  const annualDep = annualDepreciationCents(depreciable);

  const alreadyTaken = Math.max(0, cents(netSheetInput.depreciationTakenCents));
  const sellNow = computeNetSheet(netSheetInput);

  const yearRows = [];
  let value = startValue;
  let cumulativeCash = 0;
  let cumulativeDep = alreadyTaken;
  let remainingDepreciable = Math.max(0, depreciable - alreadyTaken);

  for (let year = 1; year <= years; year += 1) {
    const grossRent = monthlyRent * 12;
    const collected = Math.round(grossRent * (1 - vacancy));
    const managementFee = Math.round(collected * management);
    const operating =
      managementFee +
      Math.max(0, cents(input.maintenanceAnnualCents)) +
      Math.max(0, cents(input.capexAnnualCents)) +
      Math.max(0, cents(input.insuranceAnnualCents)) +
      Math.max(0, cents(input.propertyTaxAnnualCents)) +
      Math.max(0, cents(input.otherAnnualCents));
    const noi = collected - operating;
    const cashFlow = noi - debt;
    const depThisYear = Math.min(remainingDepreciable, annualDep);
    remainingDepreciable -= depThisYear;
    cumulativeDep += depThisYear;
    value = Math.round(value * (1 + appreciation));
    cumulativeCash += cashFlow;

    const exitSheet = computeNetSheet({
      ...netSheetInput,
      salePriceCents: value,
      depreciationTakenCents: cumulativeDep,
      // After holding as a rental, the property is no longer (or may no longer be) the principal residence.
      // The user can still mark the tests; we do not auto-qualify Section 121 on the exit sale.
    });

    yearRows.push({
      year,
      grossRentCents: grossRent,
      collectedRentCents: collected,
      operatingExpensesCents: operating,
      noiCents: noi,
      debtServiceCents: debt,
      cashFlowCents: cashFlow,
      cumulativeCashFlowCents: cumulativeCash,
      estimatedValueCents: value,
      depreciationThisYearCents: depThisYear,
      cumulativeDepreciationCents: cumulativeDep,
      exitWalkAwayBeforeTaxCents: exitSheet.walkAwayBeforeTaxCents,
      exitWalkAwayAfterTaxCents: exitSheet.walkAwayAfterTaxCents,
      exitTaxCents: exitSheet.tax.estimatedTaxCents,
      totalIfSellThisYearBeforeTaxCents: cumulativeCash + exitSheet.walkAwayBeforeTaxCents,
      totalIfSellThisYearAfterTaxCents:
        exitSheet.walkAwayAfterTaxCents == null ? null : cumulativeCash + exitSheet.walkAwayAfterTaxCents,
    });
  }

  const last = yearRows[yearRows.length - 1];
  const sellNowAfter = sellNow.walkAwayAfterTaxCents;
  const keepAfter = last.totalIfSellThisYearAfterTaxCents;
  const missing = [];
  if (!monthlyRent) missing.push('monthly rent (enter your figure, or a cached RentCast estimate if one is available)');
  if (!startValue) missing.push('current estimated sale price');
  missing.push(...sellNow.missing.filter((item) => item !== 'sale price'));

  return {
    input: { ...input, years },
    sellNow,
    annualDepreciationCents: annualDep,
    depreciableBasisCents: depreciable,
    years: yearRows,
    comparison: {
      sellNowWalkAwayBeforeTaxCents: sellNow.walkAwayBeforeTaxCents,
      sellNowWalkAwayAfterTaxCents: sellNowAfter,
      keepThenSellBeforeTaxCents: last.totalIfSellThisYearBeforeTaxCents,
      keepThenSellAfterTaxCents: keepAfter,
      differenceAfterTaxCents: sellNowAfter != null && keepAfter != null ? keepAfter - sellNowAfter : null,
    },
    missing,
    estimate: true,
    disclaimer: DISCLAIMER,
    sourcesUsed: ['depreciationPeriod', 'unrecaptured1250', 'sec121'],
  };
}

export { dollars };
