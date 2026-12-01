# Off-market and DIY seller tools

Branch `offmarket-diy` (next pull request; do not apply `20261130201000_offmarket_diy.sql` to the remote Supabase project until that PR is reviewed).

## Net-sheet and rent-versus-sell

`/sell` estimates walk-away proceeds and compares selling now with keeping the home as a rental for 1–10 years. Every default has a source and a retrieval date in `lib/offmarket/sources.js`. Assumptions are user-editable. Results are labeled estimates. The PDF and on-page copy include a “not tax or legal advice” disclaimer.

Cited defaults (retrieved 30 November 2026, America/Chicago):

- **Missouri transfer tax: $0.** Missouri Constitution, Article X, Section 25 (adopted 2 November 2010).
- **St. Louis County recording:** $26 first page + $3 each additional page. Official county page “Costs to Record a Deed.”
- **St. Charles County recording:** $23 first page + $3 each additional page, fee schedule effective 28 August 2026.
- **St. Louis City recording:** no cited default in this release; the user enters the recorder’s fee.
- **Title and escrow fees:** no official statewide default; the user enters quotes.
- **Commissions:** no official standard rate. Options are 0% (FSBO), a user-entered percent, or a flat fee. NAR practice changes took effect 17 August 2024.
- **IRC § 121:** $250,000 / $500,000 with the 2-out-of-5-year ownership and use tests (26 U.S.C. § 121; IRS Publication 523 (2025); IRS Topic No. 701). Depreciation after 6 May 1997 is not eligible for the exclusion (§ 121(d)(6)).
- **Residential rental depreciation:** 27.5-year straight line, mid-month (IRC § 168; IRS Publications 946 and 527 (2025)). The calculator uses 1/27.5 per year as an estimate.
- **Unrecaptured Section 1250 gain:** maximum 25% (IRC § 1(h); IRS Topic No. 409; 2025 Schedule D instructions).
- **Long-term capital gains rates:** 0%, 15%, or 20% depending on income (IRS Topic No. 409 for 2025). The user enters the rate that applies; there is no income-bracket lookup.
- **NIIT:** 3.8% (IRC § 1411), off by default.
- **Missouri capital-gains subtraction:** the Department of Revenue FAQ (retrieved 30 November 2026) is not internally consistent on whether the first eligible year is 2025 or 2026. The calculator does not assume a $0 Missouri tax.

Rent estimates, when `RENTCAST_API_KEY` is set, come from RentCast’s long-term rent API and are cached in `private.rent_estimate_cache`. When the key is unset, the user enters rent. Cached and live figures are labeled as estimates.

## FSBO and Make Me Move

`/off-market` is the marketplace. Owners post a public FSBO (or for-rent-by-owner) listing or a private Make Me Move price, for sale or for rent. Seekers save criteria at `/off-market/criteria`. Matches and in-app messages live at `/off-market/matches`. There is no agent routing.

**Privacy.** Make Me Move prices, street addresses (for those listings), and contact details sit in `offmarket_listing_terms`. Row-level security shows them only to the owner and to a matched seeker after both sides opt in.

**Abuse protections.** Per-user rate limits (listings, messages, reports), block/report, and an ownership-verification flow: the owner uploads a deed or other proof in the document library and submits it; a platform administrator (`organizations.is_operator` on the primary organization) reviews it. Ordinary landlords cannot approve their own proof.

**Fair Housing.** Listing and message text is screened for conservative phrases tied to federal protected classes (Fair Housing Act, 42 U.S.C. §§ 3601–3619). Discriminatory wording is rejected and logged. Seeker criteria have no protected-class filters. The screen is not a legal determination.

## Licensing (Missouri)

Owners selling or leasing their own property are generally exempt from Missouri broker licensing. RSMo § 339.010.9(1) (retrieved 30 November 2026) says the licensing chapter does not apply to a person or entity who, as owner, lessor, or lessee, performs the listed acts with reference to property owned or leased by them, or to their regular employees: https://revisor.mo.gov/main/OneSection.aspx?section=339.010

The platform must not act as an unlicensed broker and does not take a commission contingent on a sale or lease. The in-app note is also at `/off-market/licensing`. This is not legal advice; rules differ by state.

## Assistant

Tools `estimate_my_net_proceeds` and `show_my_matches` run as the signed-in user under RLS. Register them after deploy with `scripts/setup-elevenlabs-tools.mjs`.

## Operator notes

1. Do **not** apply this migration to project `bfcnupmdawndkbarqvhq` until the next pull request is reviewed.
2. After deploy, set `organizations.is_operator = true` on the primary organization (`PRIMARY_ORG_SLUG`) so platform admins can review verifications and reports.
3. Optionally set `RENTCAST_API_KEY` and re-run `scripts/setup-elevenlabs-tools.mjs`.
