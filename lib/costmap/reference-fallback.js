// Official figures copied from supabase/migrations/20261130202000_cost_neighborhood.sql so the
// calculator and docs still work in demo mode when Postgres is not connected. These are the same
// cited values, not a second set of invented numbers.

export const FALLBACK_RULES = {
  MO: {
    state: 'MO', name: 'Missouri', sale_resets_assessment: false, reassessment_cycle: 'odd_year_january_1',
    residential_assessment_ratio: 0.19,
    homestead_cap_note: 'Missouri does not use a California-style acquisition-value cap. Article X (Hancock Amendment) can cause levy rollbacks after reassessment, so a higher assessed value does not automatically produce a proportional tax increase.',
    year1_vs_reassessment_method: 'A sale does not reset assessed value. New assessed values are determined as of January 1 of each odd-numbered year and carry through the following even year, except for new construction or improvements (RSMo 137.115; 12 CSR 30-3.001). A recorded sale is evidence of market value at the next reassessment, not an automatic reset. If the purchase closes in an even year, the first possible reassessment is the next odd year (year 2). If it closes in an odd year, the current cycle already applies through the following even year, so the first reassessment is the next odd year (year 3).',
    citation: 'RSMo § 137.115; 12 CSR 30-3.001; Mo. Const. art. X',
    source_name: 'Missouri Revisor of Statutes; Missouri Secretary of State, Code of State Regulations',
    source_url: 'https://www.revisor.mo.gov/main/OneSection.aspx?section=137.115',
    source_as_of: '2026-11-30',
  },
  CA: {
    state: 'CA', name: 'California', sale_resets_assessment: true, reassessment_cycle: 'change_in_ownership_base_year',
    residential_assessment_ratio: 1,
    homestead_cap_note: 'After a change in ownership, assessed value is the purchase price (base-year value). Subsequent annual increases are limited to the inflation factor, not to exceed 2% (Proposition 13). The cap does not transfer to a new owner.',
    year1_vs_reassessment_method: 'A change in ownership resets the base-year value to the purchase price. Year-2 taxes are based on the new base-year value. The year-1 vs year-2 jump can only be projected when the seller’s current assessed value or current tax is entered.',
    citation: 'Cal. Const. art. XIII A; Cal. Rev. & Tax. Code §§ 51, 75–75.80, 110.1',
    source_name: 'California Constitution; California Revenue and Taxation Code',
    source_url: 'https://leginfo.legislature.ca.gov/faces/codes_displaySection.xhtml?lawCode=CONS&sectionNum=XIII%20A',
    source_as_of: '2026-11-30',
  },
  FL: {
    state: 'FL', name: 'Florida', sale_resets_assessment: true, reassessment_cycle: 'just_value_on_transfer',
    residential_assessment_ratio: 1,
    homestead_cap_note: 'Save Our Homes caps do not transfer to a purchaser; assessed value is reset to just value on change of ownership.',
    year1_vs_reassessment_method: 'A sale resets assessed value to just value. The jump can only be projected when the current (seller) assessed value or tax is entered, and it is an estimate.',
    citation: 'Fla. Const. art. VII, § 4(d); Fla. Stat. §§ 193.155, 193.1554',
    source_name: 'Florida Constitution; Florida Statutes',
    source_url: 'https://www.flsenate.gov/Laws/Constitution#A7S04',
    source_as_of: '2026-11-30',
  },
  TX: {
    state: 'TX', name: 'Texas', sale_resets_assessment: false, reassessment_cycle: 'annual_market_appraisal',
    residential_assessment_ratio: 1,
    homestead_cap_note: 'A homestead appraisal cap of 10% applies only after the residence homestead exemption is in place for the owner. It does not transfer to a purchaser.',
    year1_vs_reassessment_method: 'Texas appraises property annually at market value. A sale does not by itself rewrite the current tax year mid-year, but the recorded price is evidence for the next appraisal.',
    citation: 'Tex. Tax Code §§ 23.01, 23.23',
    source_name: 'Texas Tax Code',
    source_url: 'https://statutes.capitol.texas.gov/Docs/TX/htm/TX.23.htm',
    source_as_of: '2026-11-30',
  },
  IL: {
    state: 'IL', name: 'Illinois', sale_resets_assessment: false, reassessment_cycle: 'county_cycle',
    residential_assessment_ratio: 0.3333,
    homestead_cap_note: 'Illinois does not use an acquisition-value cap. Most counties assess at 33 1/3% of fair cash value.',
    year1_vs_reassessment_method: 'A sale does not automatically reset assessed value mid-cycle statewide. The sale is evidence of fair cash value at the next assessment.',
    citation: '35 ILCS 200/9-145',
    source_name: 'Illinois Compiled Statutes',
    source_url: 'https://www.ilga.gov/legislation/ilcs/ilcs3.asp?ActID=177&ChapterID=4',
    source_as_of: '2026-11-30',
  },
};

export const FALLBACK_LEVIES = {
  '29510': {
    state: 'MO', county_name: 'St. Louis City', county_fips: '29510', tax_year: 2025,
    jurisdiction_name: 'City of St. Louis (citywide total)', levy_type: 'total', property_class: 'residential',
    rate_per_100: 8.1867, is_complete_bill_rate: true,
    source_name: 'City of St. Louis Office of the Assessor, Tax rates 2025 (per $100 of assessed value)',
    source_url: 'https://www.stlouis-mo.gov/government/departments/assessor/documents/upload/2025-tax-rates.pdf',
    source_as_of: '2025-10-16',
  },
};

export const FALLBACK_INSURANCE = {
  MO: {
    'HO-3': {
      state: 'MO', policy_form: 'HO-3', data_year: 2023, average_annual_premium_cents: 158900,
      source_name: 'NAIC, Homeowners report, Data for 2023, Table 4, Missouri, Total row, HO-3 column',
      source_url: 'https://content.naic.org/sites/default/files/publication-hmr-zu-homeowners-report.pdf',
      source_as_of: '2026-01-01',
      notes: 'Statewide average, not a quote for a specific house.',
    },
    'HO-4': {
      state: 'MO', policy_form: 'HO-4', data_year: 2023, average_annual_premium_cents: 17300,
      source_name: 'NAIC, Homeowners report, Data for 2023, Table 5, Missouri, Total row, HO-4 column',
      source_url: 'https://content.naic.org/sites/default/files/publication-hmr-zu-homeowners-report.pdf',
      source_as_of: '2026-01-01',
      notes: 'Statewide average tenant premium, not a quote.',
    },
  },
};

// Missouri residential average monthly electric bill from EIA Table 5A, 2024 (released 2025-10-07).
export const FALLBACK_ELECTRIC = {
  MO: {
    state: 'MO', utility_type: 'electric', data_year: 2024, average_monthly_cents: 12918,
    average_monthly_consumption: 1000.566, consumption_unit: 'kWh', average_price: 12.911136, price_unit: 'cents/kWh',
    source_name: 'U.S. Energy Information Administration, Electric Sales, Revenue, and Average Price, Table 5A (2024, released 2025-10-07)',
    source_url: 'https://www.eia.gov/electricity/sales_revenue_price/',
    source_as_of: '2025-10-07',
  },
};

export function fallbackReference({ state, countyFips, countyName }) {
  const st = String(state ?? '').trim().toUpperCase();
  const rule = FALLBACK_RULES[st] ?? null;
  const levy = FALLBACK_LEVIES[countyFips] ?? (String(countyName ?? '').toLowerCase().includes('st. louis city') || String(countyName ?? '').toLowerCase() === 'st. louis city' ? FALLBACK_LEVIES['29510'] : null);
  return {
    rule,
    levy: levy && st === 'MO' ? levy : levy,
    levyContext: levy ? [levy] : [],
    insurance: { ho3: FALLBACK_INSURANCE[st]?.['HO-3'] ?? null, ho4: FALLBACK_INSURANCE[st]?.['HO-4'] ?? null },
    electric: FALLBACK_ELECTRIC[st] ?? null,
    from_fallback: true,
  };
}
