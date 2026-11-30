// Cited figures used by the net-sheet and rent-vs-sell calculators.
// Every default has a source and a retrieval date. Figures without a citable official
// source are left blank for the user to enter. All assumptions are user-editable.
// Retrieved 30 November 2026 (America/Chicago).

export const RETRIEVED_ON = '2026-11-30';
export const RETRIEVED_LABEL = '30 November 2026';

export const SOURCES = {
  moTransferTax: {
    id: 'mo-transfer-tax',
    label: 'Missouri real estate transfer tax',
    value: 0,
    unit: 'percent',
    summary:
      'Missouri has no state, county, or city real estate transfer tax. Article X, Section 25 of the Missouri Constitution, adopted 2 November 2010, prevents the state, counties, and other political subdivisions from imposing any new tax, including a sales tax, on the sale or transfer of homes or any other real estate.',
    source: 'Missouri Constitution, Article X, Section 25 (adopted 2 November 2010)',
    url: 'https://www.sos.mo.gov/elections/constitutions',
    also: 'https://senate.mo.gov/sctp/missouri%20constitution/Missouri%20Constitution%20-%20Article%20X.pdf',
    retrieved: RETRIEVED_ON,
  },
  stlCountyRecording: {
    id: 'stl-county-recording',
    label: 'St. Louis County deed recording (first page)',
    valueCents: 2600,
    additionalPageCents: 300,
    unit: 'usd',
    summary:
      'St. Louis County Recorder of Deeds: $26.00 for the first page and $3.00 for each additional page. A $25 non-standard formatting fee may also apply. eRecording vendors may charge extra. Who pays recording costs is a matter of the purchase contract.',
    source: 'St. Louis County Recorder of Deeds, “Costs to Record a Deed” (official county page, retrieved 30 November 2026)',
    url: 'https://stlouiscountymo.gov/st-louis-county-departments/revenue/recorder-of-deeds/deeds-faqs/costs-to-record-a-deed/',
    retrieved: RETRIEVED_ON,
  },
  stCharlesRecording: {
    id: 'st-charles-recording',
    label: 'St. Charles County deed recording (first page)',
    valueCents: 2300,
    additionalPageCents: 300,
    unit: 'usd',
    summary:
      'St. Charles County Recorder of Deeds fee schedule effective 28 August 2026: $23.00 for the first standard 8.5" × 11" land-records page and $3.00 for each additional page. A $25 non-standard fee may also apply (RSMo 59.310, 59.319, 59.321, 59.800, 67.1063).',
    source: 'St. Charles County Recorder of Deeds Fee Schedule, effective 28 August 2026',
    url: 'https://www.sccmo.org/DocumentCenter/View/28836/82826-FEE-SCHEDULE',
    retrieved: RETRIEVED_ON,
  },
  sec121: {
    id: 'sec-121',
    label: 'IRC Section 121 exclusion',
    singleCents: 25_000_000,
    jointCents: 50_000_000,
    unit: 'usd',
    summary:
      'Up to $250,000 of gain ($500,000 if married filing jointly) on the sale of a principal residence may be excluded if the ownership and use tests are met: the home was owned and used as the taxpayer’s principal residence for periods aggregating at least 2 years during the 5-year period ending on the date of sale. For the $500,000 amount, either spouse must meet the ownership test, both spouses must meet the use test, and neither spouse may have excluded gain on another home sale in the prior 2 years. Depreciation allowed or allowable after 6 May 1997 is not eligible for the exclusion (26 U.S.C. § 121(d)(6)). Partial exclusions may apply in some cases; this calculator does not figure a partial exclusion.',
    source: '26 U.S.C. § 121; IRS Publication 523 (2025), Selling Your Home; IRS Tax Topic No. 701',
    url: 'https://www.irs.gov/publications/p523',
    also: 'https://www.irs.gov/taxtopics/tc701',
    retrieved: RETRIEVED_ON,
  },
  depreciationPeriod: {
    id: 'dep-275',
    label: 'Residential rental recovery period',
    years: 27.5,
    method: 'straight-line, mid-month convention',
    summary:
      'Residential rental property is depreciated using the straight-line method over a 27.5-year recovery period with the mid-month convention (IRC § 168(b)(3), (c), (d)(2)). This calculator uses a simple 27.5-year straight-line annual amount (1/27.5 of depreciable basis) as an estimate; the official first- and last-year fractions are in IRS Publication 527, Table 2-2d, and Publication 946.',
    source: '26 U.S.C. § 168; IRS Publication 946 (2025), How To Depreciate Property; IRS Publication 527 (2025), Residential Rental Property',
    url: 'https://www.irs.gov/publications/p946',
    also: 'https://www.irs.gov/publications/p527',
    retrieved: RETRIEVED_ON,
  },
  unrecaptured1250: {
    id: 'unrecaptured-1250',
    label: 'Unrecaptured Section 1250 gain maximum rate',
    rate: 0.25,
    unit: 'rate',
    summary:
      'The portion of long-term gain attributable to depreciation on Section 1250 real property (unrecaptured Section 1250 gain) is taxed at a maximum rate of 25%. The actual rate is the lesser of the taxpayer’s ordinary income rate and 25%. There is generally no ordinary-income “additional depreciation” recapture on residential rental property depreciated straight-line and held more than one year. The exclusion under § 121 does not apply to the extent of depreciation after 6 May 1997.',
    source: '26 U.S.C. § 1(h); IRS Tax Topic No. 409 (Capital gains and losses); 2025 Instructions for Schedule D (Form 1040), Unrecaptured Section 1250 Gain Worksheet',
    url: 'https://www.irs.gov/taxtopics/tc409',
    also: 'https://www.irs.gov/instructions/i1040sd',
    retrieved: RETRIEVED_ON,
  },
  ltcgRates: {
    id: 'ltcg-rates',
    label: 'Long-term capital gains rate brackets',
    rates: [0, 0.15, 0.2],
    summary:
      'For taxable years beginning in 2025, the tax rate on most net capital gain is 0%, 15%, or 20%, depending on taxable income (IRS Tax Topic No. 409). This calculator does not look up the income brackets; you enter the rate that applies to you, or leave the tax estimate off. Short-term gains are taxed as ordinary income and are not modeled here.',
    source: 'IRS Tax Topic No. 409, Capital gains and losses (discussing taxable years beginning in 2025)',
    url: 'https://www.irs.gov/taxtopics/tc409',
    retrieved: RETRIEVED_ON,
  },
  niit: {
    id: 'niit',
    label: 'Net investment income tax',
    rate: 0.038,
    unit: 'rate',
    summary:
      'A 3.8% Net Investment Income Tax may apply to individuals with net investment income above statutory income thresholds (26 U.S.C. § 1411). It is off by default; turn it on only if it applies to you.',
    source: '26 U.S.C. § 1411; IRS Tax Topic No. 559, Net investment income tax',
    url: 'https://www.irs.gov/taxtopics/tc559',
    retrieved: RETRIEVED_ON,
  },
  moCapitalGainsSubtraction: {
    id: 'mo-cg-subtraction',
    label: 'Missouri individual capital-gains subtraction',
    summary:
      'The Missouri Department of Revenue describes a capital-gains subtraction that permits eligible individuals to subtract 100% of federally reported capital gains from federal adjusted gross income on the Missouri return (claimed on Form MO-A with Form MO-1040). The same FAQ states both that the subtraction is “effective for the 2025 tax year” and that it “applies to tax years beginning on or after January 1, 2026,” first claimable on the 2026 return filed in 2027. Trusts, pass-through entities subject to PTE tax, and corporations (at this time) do not qualify. Because the published guidance is not internally consistent on the first eligible year, this calculator does not assume a $0 Missouri tax. Enter your own state tax estimate and confirm with a tax professional and current Department of Revenue guidance for the year of sale.',
    source: 'Missouri Department of Revenue, “FAQs - Capital Gains Subtraction” (retrieved 30 November 2026); RSMo § 143.121',
    url: 'https://dor.mo.gov/faq/taxation/individual/capital-gains-subtraction.html',
    also: 'https://revisor.mo.gov/main/OneSection.aspx?section=143.121',
    retrieved: RETRIEVED_ON,
  },
  commissions: {
    id: 'commissions',
    label: 'Real estate commissions',
    summary:
      'There is no official standard commission rate. Listing and buyer-broker compensation is negotiable, including 0% for a for-sale-by-owner sale and a flat fee. The National Association of Realtors practice-change settlement took effect on 17 August 2024. This calculator has no default commission; you enter a percent, a flat fee, or $0.',
    source: 'National Association of Realtors, practice changes effective 17 August 2024; no official government-set rate',
    url: 'https://www.nar.realtor/the-facts/nar-settlement-faq',
    retrieved: RETRIEVED_ON,
  },
  titleEscrow: {
    id: 'title-escrow',
    label: 'Title insurance and escrow / closing fees',
    summary:
      'Missouri title-insurance premiums are filed rates that vary by insurer and coverage, and escrow or closing-service fees vary by company and county. No official statewide dollar default is used here. Enter the quotes you receive.',
    source: 'No single official statewide default; enter a quoted amount. Missouri has no transfer tax (see mo-transfer-tax).',
    url: null,
    retrieved: RETRIEVED_ON,
  },
  ownerLicenseExemption: {
    id: 'mo-owner-exemption',
    label: 'Missouri real-estate license exemption for owners',
    summary:
      'Missouri’s broker-licensing chapter does not apply to a person or entity who, as owner, lessor, or lessee, performs the listed brokerage acts with reference to property owned or leased by them, or to their regular employees (RSMo § 339.010.9(1)). The platform itself must not act as an unlicensed broker: it does not negotiate sales for a fee, does not route inquiries through agents, and does not take a commission contingent on a sale or lease.',
    source: 'RSMo § 339.010.9(1), Missouri Revisor of Statutes (retrieved 30 November 2026)',
    url: 'https://revisor.mo.gov/main/OneSection.aspx?section=339.010',
    retrieved: RETRIEVED_ON,
  },
};

export const RECORDING_COUNTIES = {
  'St. Louis County': 'stlCountyRecording',
  'St. Charles County': 'stCharlesRecording',
  'St. Louis City': null,
  Other: null,
};

export const DISCLAIMER =
  'This is an estimate, not tax, legal, or financial advice. Figures use the assumptions you enter and the cited public sources above. Your actual proceeds, taxes, and closing costs depend on your contract, your tax situation, and current official rates. Confirm amounts with a qualified tax professional, closing/title company, and (where relevant) the recorder of deeds before you act.';

export function sourceList() {
  return Object.values(SOURCES);
}
