# Renter transparency and protection

This document describes the landlord scorecards, itemized move-in / “junk fee” breakdown, and lease clause scanner. It is product documentation, not legal advice. Nothing here is a finding that a fee, clause, or scorecard figure is lawful or unlawful in any jurisdiction.

Dates below are America/Chicago unless a source page prints its own timezone.

## 1. Scorecards: accuracy, FCRA, and defamation

Scorecards aggregate four kinds of information by management company or LLC:

- **Municipal code violations** and **eviction filings**, but only from imported public records that have been **explicitly linked** to the entity (a confirmed, reviewable match).
- **Maintenance response times** and **security deposit return history**, computed only from in-app work orders and the deposit ledger on properties with a confirmed link.

Every metric on a scorecard shows:

- its status (`ok`, `insufficient`, or `no data`),
- the as-of date and the window used,
- a short methodology, and
- provenance (which table or open-data source it came from).

If a source is missing, unverified, or has no attributed records, the product shows **No data**. It does not invent a rate of zero or fill gaps with estimates. Tract- or ZIP-level eviction statistics are never assigned to a landlord or LLC.

**Entity matching.** An imported owner or plaintiff name, or a similar address, can create a **proposed** link only. A person in the listing’s organization must confirm or reject it. Confirmed links, the match method, and any written evidence are visible on the scorecard. Landlords can file a dispute and, if they choose, publish a response.

**Fair Credit Reporting Act.** These scorecards are assembled from public records and from activity inside this app. They are **not** prepared as consumer reports, tenant-screening reports, or credit scores, and they must not be used as the sole basis for a housing, credit, insurance, or employment decision about an individual. If you use third-party consumer-report data in your own process, that use is governed by the FCRA (15 U.S.C. § 1681 et seq.) and is outside this feature. See the Federal Trade Commission’s FCRA materials: https://www.ftc.gov/legal-library/browse/statutes/fair-credit-reporting-act

**Defamation and accuracy risk.** Publishing an inaccurate statement that identifies a landlord, LLC, or manager can create legal risk. Operators should keep sources cited, keep matches reviewable, honor disputes, and correct or retract records that cannot be supported. Sample rows are flagged `is_sample` and use fictional names and addresses. Do not treat sample figures as real.

## 2. Verified open-data sources (checked 30 November 2026)

Connectors call a live URL only when this repo verified a successful fetch. Other sources are catalogued and accept a provenance-backed file import, or stay disabled.

| Code | Source | What we verified | Live fetch? |
| --- | --- | --- | --- |
| `stl_city_existing_structures` | City of St. Louis Building Inspections — Existing Structures. Catalog: https://www.stlouis-mo.gov/data/datasets/dataset.cfm?id=11 . API: https://www.stlcitypermits.com/API/HCES/GetExistingStructureInspections . Docs: https://stlcitypermits.com/system/apitest.aspx | HTTP GET on 30 Nov 2026 returned JSON inspections (`InspectionID`, address, `OwnerName`, `Violations[]`, dates, parcel/handle). Related 90-day reporting API (catalog distribution 171): https://stlcitypermits.com/API/HCES/GetAllInspectionsReporting (docs https://www.stlcitypermits.com/DataRequest.aspx). Bulk files: https://dynamic.stlouis-mo.gov/opendata/downloads.cfm | Yes, when the source row is enabled (it is, after this migration). |
| `stl_city_occupancy_inspections` | Catalog distribution 172 lists https://www.stlcitypermits.com/API/Occupancy/GetAllInspections | The official catalog page contained that URL on 30 Nov 2026. A live payload was not separately confirmed in this change. | No (disabled until an operator confirms a fetch). |
| `stl_county_code_enforcement_civicdata` | CivicData catalog listing “Saint Louis County-St Louis County Code Enforcement Records from 2012”: https://www.civicdata.com/dataset/test_17592 and org list https://www.civicdata.com/dataset/?organization=slc-32b78fa5-b110 | `package_search` returned package `test_17592` and resource `42f24cdc-2917-4090-912a-f1742103f952`. `package_show` and `datastore_search` for that id returned “Not found” the same day. County GIS portal (not a verified violations extract): https://data2-stlcogis.opendata.arcgis.com/ | No. Import a CSV if you obtain one from the county or a working CKAN URL. |
| `eviction_lab_ets_st_louis` | Eviction Lab Eviction Tracking System data page: https://evictionlab.org/eviction-tracking/get-the-data/ | ETS publishes weekly and monthly CSVs at census-tract or ZIP geography, with a required citation. Last-updated information on that page was November 2026 at the time of review. | No automatic fetch. CSV import is stored as `geographic_only` and **must not** set `entity_id`. |
| `mo_casenet` | Missouri Case.net: https://www.courts.mo.gov/casenet | Public case search UI. No documented bulk or landlord-level API was found on 30 Nov 2026. STL Cases Filings (https://publicgoodness.org/stlcases/) is access-restricted and is not called automatically. This app does not scrape Case.net. | No. Case-level filings may be imported only with source provenance. |

Managers can run a verified fetch from `POST /api/scorecards/import` with `{ "code": "stl_city_existing_structures" }`. Suggested name/address matches are saved as **proposed** links for review.

## 3. Move-in and “junk fee” breakdown

Landlords itemize fees on `/admin/fees`. Each fee is mandatory monthly, conditional monthly (for example pet rent), or one-time. Listings show, side by side:

- advertised **base rent**,
- **total mandatory monthly** (base + required monthly add-ons),
- **total move-in cash** (itemized one-time amounts).

Saved listings can be compared on `/properties/saved`. Application fees and whether they are refundable are shown on the listing and again on `/apply` **before** the renter submits an application.

If a landlord has not itemized fees, the product says so and shows only advertised base rent. It does not invent valet, tech, or admin amounts.

### Fee-disclosure laws (sources only; not legal claims)

This product’s layout (all-in monthly cost and application-fee refundability before apply) is a design choice. It is not a representation that any of the following statutes applies to a given listing, landlord, or state.

- **FTC Rule on Unfair or Deceptive Fees**, 16 CFR Part 464, in effect since 12 May 2025, covers live-event tickets and **short-term lodging** (hotels, motels, inns, short-term or vacation rentals). It does **not**, by its own terms, cover long-term residential leases. https://www.ecfr.gov/current/title-16/part-464
- The FTC has also used its deception authority in the rental-advertising context; treat any press release or proposed order as applying to the parties and facts it names, not as a general apartment-fee rule.
- **Colorado HB 25-1090** (signed 21 April 2025, effective 1 January 2026) requires a clear total price for goods, services, or property and adds landlord-specific fee limits and disclosures in Colorado law (including C.R.S. 6-1-737). Official bill: https://leg.colorado.gov/bills/HB25-1090 — Division of Real Estate summary: https://dre.colorado.gov/hb25-1090-summary
- **California SB 478** (Civ. Code § 1770(a)(29)) bars advertising a price that omits mandatory fees, with stated exceptions. Attorney General guidance discusses tickets, hotels, and similar offers; whether a long-term residential lease is covered is not assumed here. Statute: https://leginfo.legislature.ca.gov/
- **Missouri.** This review did not find a statewide “junk fee” disclosure statute for long-term residential leases comparable to Colorado HB 25-1090. That is not a conclusion that Missouri law is silent on deception or landlord-tenant fees; it is only a note that this product does not claim a specific Missouri all-in-rent mandate.

Always check the current statute or ordinance that applies to the property’s location, including local rules on application fees and security deposits (for example Missouri’s security-deposit provisions in RSMo chapter 535, which should be read in the official text, not from this summary).

## 4. Lease clause scanner

A signed-in renter can upload a lease PDF or Word file (`.docx`) at `/lease-scan`. Files go in the private `lease-scans` storage bucket (`{user_id}/{scan_id}/filename`). Extracted text, flags, and the file are **visible only to the uploader** (RLS). The assistant tool `explain_my_lease_flags` runs as that user and cannot see anyone else’s scans.

The scanner always runs a deterministic rules pass (automatic renewal, late fees, maintenance shift, waived rights, lockout language, entry without notice, unilateral changes, rent acceleration, one-sided attorney’s fees, mandatory arbitration, early-termination penalties, and similar patterns). Each flag quotes an excerpt from the upload, a severity, and a plain-English note. An optional model pass (`AI_PROVIDER`, `AI_API_KEY`, `AI_BASE_URL`, `AI_MODEL`) may add further flags only when the excerpt is a verbatim substring of the lease. If no key is set, only the rules pass runs.

**Not legal advice.** The page, the stored disclaimer, and the assistant tool all state that the scan is a reading aid, can miss issues, and does not apply the law of any state. Renters should consult a licensed attorney where the property is before signing.

## 5. Assistant tools and environment

After deploy, register the new tools with `scripts/setup-elevenlabs-tools.mjs`:

- `explain_my_lease_flags`
- `compare_move_in_costs`

Optional environment variables are listed in `.env.example` and `lib/env.mjs`. No new secret is required for the verified City of St. Louis inspections API.

## 6. Database migration (not applied to the remote project in this change)

`supabase/migrations/20261130200000_renter_transparency.sql` is next-PR work. It has **not** been applied to Supabase project `bfcnupmdawndkbarqvhq`. Test it locally with `supabase/tests/run.sh`. When you are ready to ship this pull request, apply the migration then, not before.
