// Seller net-sheet / walk-away proceeds and Section 121 tax estimate.
// All money is integer cents. All rate inputs are fractions (0.06 = 6%).
// Outputs are labeled estimates. This is not tax or legal advice.

import { SOURCES, RECORDING_COUNTIES, DISCLAIMER } from '@/lib/offmarket/sources';

const n = (value) => {
  const num = Number(value);
  return Number.isFinite(num) ? num : 0;
};
const cents = (value) => Math.round(n(value));
const clampRate = (value) => {
  const rate = n(value);
  if (!Number.isFinite(rate)) return 0;
  return Math.min(1, Math.max(0, rate));
};

export const COMMISSION_MODES = ['none', 'percent', 'flat'];
export const FILING_STATUSES = ['single', 'married_joint'];

export function defaultNetSheetInput() {
  return {
    salePriceCents: 0,
    mortgagePayoffCents: 0,
    commissionMode: 'none',
    commissionRate: 0,
    commissionFlatCents: 0,
    sellerConcessionsCents: 0,
    titleFeesCents: null,
    escrowFeesCents: null,
    recordingCounty: 'St. Louis County',
    recordingPages: 1,
    recordingFeesCents: null, // null = use cited county first-page default when a county is selected
    transferTaxRate: 0,
    transferTaxCents: null, // null = rate × sale price; Missouri default rate is 0
    stateCode: 'MO',
    proratedTaxesCents: 0,
    proratedHoaCents: 0,
    repairsCents: 0,
    otherClosingCostsCents: 0,
    bridgePrincipalCents: 0,
    bridgeAnnualRate: 0,
    bridgeTermDays: 0,
    bridgeFeesCents: 0,
    purchasePriceCents: 0,
    improvementsCents: 0,
    depreciationTakenCents: 0,
    isPrincipalResidence: false,
    ownedMonths: 0,
    usedMonths: 0,
    spouseUsedMonths: 0,
    filingStatus: 'single',
    usedExclusionInPriorTwoYears: false,
    longTermCapitalGainsRate: null, // user must choose 0, 0.15, 0.20, or a custom rate
    applyNiit: false,
    unrecaptured1250Rate: SOURCES.unrecaptured1250.rate,
    stateTaxCents: 0,
    label: '',
  };
}

export function recordingFeeDefaultCents(county, pages = 1) {
  const key = RECORDING_COUNTIES[county];
  if (!key) return null;
  const src = SOURCES[key];
  const extra = Math.max(0, Math.round(n(pages)) - 1);
  return src.valueCents + extra * src.additionalPageCents;
}

export function transferTaxDefault({ stateCode, salePriceCents, transferTaxRate, transferTaxCents }) {
  if (transferTaxCents != null && transferTaxCents !== '') return { cents: cents(transferTaxCents), usedDefault: false };
  const state = String(stateCode || '').toUpperCase();
  const rate = transferTaxRate == null || transferTaxRate === '' ? (state === 'MO' ? 0 : null) : clampRate(transferTaxRate);
  if (rate == null) return { cents: 0, usedDefault: false, missing: true };
  return { cents: Math.round(cents(salePriceCents) * rate), usedDefault: state === 'MO' && rate === 0, rate };
}

export function commissionCents(input) {
  const mode = COMMISSION_MODES.includes(input.commissionMode) ? input.commissionMode : 'none';
  if (mode === 'none') return 0;
  if (mode === 'flat') return Math.max(0, cents(input.commissionFlatCents));
  return Math.max(0, Math.round(cents(input.salePriceCents) * clampRate(input.commissionRate)));
}

export function bridgeLoanCostCents(input) {
  const principal = Math.max(0, cents(input.bridgePrincipalCents));
  const days = Math.max(0, n(input.bridgeTermDays));
  const interest = Math.round(principal * clampRate(input.bridgeAnnualRate) * (days / 365));
  const fees = Math.max(0, cents(input.bridgeFeesCents));
  return { interestCents: interest, feesCents: fees, totalCents: interest + fees };
}

export function section121(input) {
  const owned = n(input.ownedMonths) >= 24;
  const used = n(input.usedMonths) >= 24;
  const spouseUsed = n(input.spouseUsedMonths) >= 24;
  const isJoint = input.filingStatus === 'married_joint';
  const isResidence = Boolean(input.isPrincipalResidence);
  const lookbackOk = !input.usedExclusionInPriorTwoYears;
  const qualifiesSingle = isResidence && owned && used && lookbackOk;
  const qualifiesJoint = isResidence && owned && used && spouseUsed && lookbackOk && isJoint;
  // Joint $500k requires either spouse to meet ownership (we only have one ownership input) and both to meet use.
  const qualifies = isJoint ? qualifiesJoint : qualifiesSingle;
  const cap = isJoint ? SOURCES.sec121.jointCents : SOURCES.sec121.singleCents;
  return {
    qualifies,
    capCents: qualifies ? cap : 0,
    tests: {
      isPrincipalResidence: isResidence,
      ownershipTwoOfFive: owned,
      useTwoOfFive: used,
      spouseUseTwoOfFive: isJoint ? spouseUsed : null,
      noExclusionInPriorTwoYears: lookbackOk,
      filingStatus: isJoint ? 'married_joint' : 'single',
    },
    notes: [
      'The $500,000 joint exclusion also requires that either spouse meet the ownership test and that neither spouse used the exclusion in the prior two years.',
      'Depreciation allowed or allowable after 6 May 1997 is not eligible for the Section 121 exclusion (26 U.S.C. § 121(d)(6)).',
      'This estimate does not compute a partial exclusion.',
    ],
  };
}

export function computeNetSheet(raw = {}) {
  const input = { ...defaultNetSheetInput(), ...raw };
  const sale = Math.max(0, cents(input.salePriceCents));
  const payoff = Math.max(0, cents(input.mortgagePayoffCents));
  const commission = commissionCents(input);
  const concessions = Math.max(0, cents(input.sellerConcessionsCents));
  const title = input.titleFeesCents == null || input.titleFeesCents === '' ? 0 : Math.max(0, cents(input.titleFeesCents));
  const escrow = input.escrowFeesCents == null || input.escrowFeesCents === '' ? 0 : Math.max(0, cents(input.escrowFeesCents));
  const defaultRecording = recordingFeeDefaultCents(input.recordingCounty, input.recordingPages ?? 1);
  const recordingUsedDefault = input.recordingFeesCents == null || input.recordingFeesCents === '';
  const recording = recordingUsedDefault ? (defaultRecording ?? 0) : Math.max(0, cents(input.recordingFeesCents));
  const transfer = transferTaxDefault(input);
  const proratedTaxes = cents(input.proratedTaxesCents);
  const proratedHoa = cents(input.proratedHoaCents);
  const repairs = Math.max(0, cents(input.repairsCents));
  const other = Math.max(0, cents(input.otherClosingCostsCents));
  const bridge = bridgeLoanCostCents(input);

  const sellingExpenses =
    commission + concessions + title + escrow + recording + transfer.cents + Math.max(0, proratedTaxes) + Math.max(0, proratedHoa) + repairs + other + bridge.totalCents;

  const walkAwayBeforeTax = sale - payoff - sellingExpenses;

  const basis = Math.max(0, cents(input.purchasePriceCents) + cents(input.improvementsCents) - Math.max(0, cents(input.depreciationTakenCents)));
  const realizedGain = sale - sellingExpenses + bridge.totalCents - basis;
  // Bridge financing is a cost of the seller but is not a selling expense that reduces amount realized in the same way;
  // we already included it in sellingExpenses above. For gain, amount realized is generally sale price minus selling expenses
  // (commission, concessions, title, recording, transfer tax, etc.). Bridge-loan interest/fees are typically not selling
  // expenses of the residence. We add them back when figuring gain.
  const gainForTax = sale - (sellingExpenses - bridge.totalCents) - basis;
  const depreciation = Math.max(0, cents(input.depreciationTakenCents));
  const sec121 = section121(input);
  // Unrecaptured 1250 (depreciation) cannot be excluded under § 121(d)(6).
  const unrecaptured = Math.max(0, Math.min(depreciation, Math.max(0, gainForTax)));
  const remainingGain = Math.max(0, gainForTax - unrecaptured);
  const excluded = sec121.qualifies ? Math.min(sec121.capCents, remainingGain) : 0;
  const taxableLtcg = Math.max(0, remainingGain - excluded);

  const recaptureRate = input.unrecaptured1250Rate == null || input.unrecaptured1250Rate === ''
    ? SOURCES.unrecaptured1250.rate
    : clampRate(input.unrecaptured1250Rate);
  const recaptureTax = Math.round(unrecaptured * recaptureRate);
  const ltcgRate = input.longTermCapitalGainsRate == null || input.longTermCapitalGainsRate === ''
    ? null
    : clampRate(input.longTermCapitalGainsRate);
  const ltcgTax = ltcgRate == null ? null : Math.round(taxableLtcg * ltcgRate);
  const niit = input.applyNiit ? Math.round((unrecaptured + taxableLtcg) * SOURCES.niit.rate) : 0;
  const stateTax = Math.max(0, cents(input.stateTaxCents));
  const federalTaxKnown = ltcgTax != null;
  const estimatedTax = recaptureTax + (ltcgTax ?? 0) + niit + stateTax;
  const walkAwayAfterTax = federalTaxKnown || stateTax || recaptureTax
    ? walkAwayBeforeTax - estimatedTax
    : null;

  const missing = [];
  if (!sale) missing.push('sale price');
  if (input.titleFeesCents == null || input.titleFeesCents === '') missing.push('title fees (no official default; enter a quote)');
  if (input.escrowFeesCents == null || input.escrowFeesCents === '') missing.push('escrow / closing-service fees (no official default; enter a quote)');
  if (recordingUsedDefault && defaultRecording == null) missing.push('recording fees (no cited default for this county; enter the recorder’s fee)');
  if (ltcgRate == null && taxableLtcg > 0) missing.push('long-term capital gains rate (choose 0%, 15%, 20%, or another rate that applies to you)');

  return {
    input,
    lines: {
      salePriceCents: sale,
      mortgagePayoffCents: payoff,
      commissionCents: commission,
      sellerConcessionsCents: concessions,
      titleFeesCents: title,
      titleFeesEntered: input.titleFeesCents != null && input.titleFeesCents !== '',
      escrowFeesCents: escrow,
      escrowFeesEntered: input.escrowFeesCents != null && input.escrowFeesCents !== '',
      recordingFeesCents: recording,
      recordingUsedDefault,
      recordingDefaultCents: defaultRecording,
      transferTaxCents: transfer.cents,
      transferTaxUsedMissouriDefault: Boolean(transfer.usedDefault),
      proratedTaxesCents: proratedTaxes,
      proratedHoaCents: proratedHoa,
      repairsCents: repairs,
      otherClosingCostsCents: other,
      bridgeInterestCents: bridge.interestCents,
      bridgeFeesCents: bridge.feesCents,
      bridgeTotalCents: bridge.totalCents,
      sellingExpensesCents: sellingExpenses,
    },
    walkAwayBeforeTaxCents: walkAwayBeforeTax,
    tax: {
      adjustedBasisCents: basis,
      realizedGainCents: gainForTax,
      depreciationTakenCents: depreciation,
      unrecaptured1250Cents: unrecaptured,
      section121: sec121,
      excludedCents: excluded,
      taxableLongTermGainCents: taxableLtcg,
      recaptureRate,
      recaptureTaxCents: recaptureTax,
      longTermCapitalGainsRate: ltcgRate,
      longTermCapitalGainsTaxCents: ltcgTax,
      niitCents: niit,
      stateTaxCents: stateTax,
      estimatedTaxCents: estimatedTax,
      federalTaxKnown,
    },
    walkAwayAfterTaxCents: walkAwayAfterTax,
    missing,
    estimate: true,
    disclaimer: DISCLAIMER,
    sourcesUsed: [
      'moTransferTax',
      input.recordingCounty === 'St. Charles County' ? 'stCharlesRecording' : 'stlCountyRecording',
      'sec121',
      'unrecaptured1250',
      'ltcgRates',
      'niit',
      'moCapitalGainsSubtraction',
      'commissions',
      'titleEscrow',
    ].map((id) => SOURCES[id === 'stCharlesRecording' || id === 'stlCountyRecording' ? id : id]),
  };
}

export function dollars(centsValue) {
  if (centsValue == null || !Number.isFinite(Number(centsValue))) return '—';
  return (Number(centsValue) / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
}
