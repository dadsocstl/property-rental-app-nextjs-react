# Cost and neighborhood data sources

The public catalog is the `/cost-data-sources` page, which reads `lib/costmap/sources.js`. That module is the single list of every source, its license, refresh cadence, and limitations.

Rules this feature follows:

- No fabricated official statistics. If a figure cannot be sourced, the UI shows “not available”.
- Every displayed figure has provenance (source name, URL when one exists, and an as-of date).
- Estimates are labeled, with the method (for example, purchase price × Missouri’s 19% residential assessment ratio × a complete official levy).
- Paid or keyed services (`EIA_API_KEY`, `FCC_BDC_USERNAME` + `FCC_BDC_HASH`, optional `FRA_GCIS_TOKEN`) degrade gracefully when missing.
- Live payloads are cached in `private.costmap_cache`. Demo rendering uses `is_sample` rows and the labeled sample payload in `lib/costmap/samples.js`.
- The migration `supabase/migrations/20261130202000_cost_neighborhood.sql` must not be applied to the remote Supabase project from this branch. Test it locally with `supabase/tests/run.sh`.

## Verified vs unavailable (core market)

Verified official sources include FEMA NFHL and National Risk Index, Census Geocoder, EIA Table 5A (2024 electric bills), NAIC 2023 Missouri HO-3 / HO-4 averages, City of St. Louis 2025 tax rate sheet, FAA airports, BTS 2022 transportation noise tiles, NTAD / FRA grade crossings, MoDOT AADT, EPA ECHO facilities, City of St. Louis permits and zoning, and St. Louis County zoning.

Unavailable or omitted:

- St. Louis County building permits: not present on the official OpenData FeatureServer verified on 30 November 2026.
- A single countywide levy for St. Louis County or St. Charles County: rates vary by tax district; the calculator will not invent a blended rate.
- Water and trash statewide averages comparable to EIA Table 5A: not loaded; user/landlord overrides only.
- Neighborhood cut-through traffic: no verified dataset; the layer is omitted.
- FCC address-level coverage: official, but requires `FCC_BDC_USERNAME` and `FCC_BDC_HASH`. Without them the card links to [broadbandmap.fcc.gov](https://broadbandmap.fcc.gov) and does not invent a dead zone.
