# Maintenance Log: Timeless Carat Properties

Operational record for this repository (fork of `elvan/property-rental-app-nextjs-react`).
Dates are America/Chicago. Newest entries first. Add an entry for every dependency upgrade, config change,
secret rotation, incident or deploy-affecting change.

---

## Change log

### 2026-12-17 (America/Chicago) — Full Link Audit, Duplicate AdminShell Cleanup & DB CRUD Completion

- **Link & layout audit (58 routes, 0 broken links, 0 orphan pages)**:
  - Removed duplicate `<AdminShell>` wrappers in `components/transparency/DepositLedgerView.jsx`, `components/transparency/FeeEditor.jsx`, and `components/transparency/EntityReview.jsx` (already wrapped by `app/admin/layout.jsx`), fixing double sidebars on `/admin/deposits`, `/admin/fees`, and `/admin/scorecards`.
  - Connected previously unlinked `/prescreen` across `components/renter/RenterNav.jsx`, `components/Footer.jsx`, and `components/CommandPalette.jsx`, and expanded `CommandPalette` with direct shortcuts to `/renter/applications`, off-market workflows (`/off-market/new`, `/off-market/criteria`, `/off-market/matches`), and all core admin management views.
- **Database CRUD & UI refresh fixes (Supabase Postgres `bfcnupmdawndkbarqvhq`, verified RLS policies)**:
  - **Units**: wired `admin.updateUnit` edit dialog into `components/admin/views/UnitsView.jsx` and added `deleteUnit` (guarded against active/upcoming leases and last-unit deletion) across `lib/core/admin.js`, `lib/actions/admin.js`, and `lib/admin.js`.
  - **Tenants**: added `deleteTenant` (guarded against active/upcoming leases) and wired delete controls in `components/admin/views/TenantsView.jsx`.
  - **Leases**: added `updateLease` (edit dates, rent, deposit, due day, late fee, notes) and `deleteLease` (for non-active leases without recorded payments) in `components/admin/views/LeasesView.jsx`.
  - **Maintenance & Vendors**: added `deleteWorkOrder`, `updateVendor`, and `deleteVendor` (guarded against active assigned jobs) in `components/admin/views/MaintenanceView.jsx`.
  - **Off-Market Listings**: added `deleteListing` (owner-scoped, backed by existing `offmarket_listings` DELETE RLS policy & FK cascades) in `lib/core/offmarket.js`, `lib/actions/offmarket.js`, `lib/offmarket.js`, and `components/offmarket/ListingDetail.jsx`; fixed `ListingForm` with an `onSaved` callback so inline edits on `ListingDetail` immediately refresh live state and close the editor.
- **Verification**: Static audit confirmed 0 broken internal links and 0 orphan pages across all 58 routes; `npm run lint` and `npm run build` passed with 0 errors; no new DB migrations required (all 85 public tables already have matching RLS policies and FK cascade/set-null rules).

### 2026-12-17 (America/Chicago) — Mobile Wireframe Text-Containment & Full Route/Link Audit

- **Mobile wireframe containment (773 baseline violations → 0)**:
  - Hardened `components/layout/Wireframe.jsx` (`WireframePage`, `WireframeSection`, `WireframeGrid`, `WireframeCard`, `WireframeTableFrame`) and `assets/styles/globals.css` with strict `min-w-0 max-w-full overflow-hidden break-words [overflow-wrap:anywhere]` containment so text, badges, URLs, and emails never leak out of cards or frames on 375px/390px mobile viewports.
  - Updated `components/ui/button.jsx`, `components/ui/badge.jsx`, `components/ui/card.jsx`, `components/SectionHeading.jsx`, `components/admin/primitives.jsx` (`PageHeader`, `StatusBadge`, `TableShell`), and `components/Hero.jsx` to replace rigid mobile `whitespace-nowrap` and oversized display scales with responsive wrapping and mobile-safe padding.
  - Rebuilt `app/cost-data-sources/page.jsx` on `WireframePage` + `WireframeCard` with `min-w-0` and `break-all` URL links, eliminating all 773 mobile/tablet/desktop container text-leakage findings.
  - Tightened `app/properties/page.jsx` and `app/properties/search-results/page.jsx` with `overflow-x-clip` and responsive container padding, and added `as='h1'` landmarks to `/escrow` and `/neighborhoods`.
- **Full link & route rendering audit (57 routes, 178 internal links)**:
  - Removed duplicate `<AdminShell>` wrapper in `app/admin/off-market/page.jsx` (already provided by `app/admin/layout.jsx`).
  - Added `app/renter/applications/page.jsx` rendering `<MyApplicationsView />` directly so `/renter/applications` renders renter applications instead of 404.
  - Added shared wireframe `components/renter/RenterNav.jsx` across `/renter`, `/applications`, `/renter/applications`, `/apply`, and `/renter/profile` linking My Rent, My Applications, Apply to Rent, Renter Profile, and Lease Scan.
  - Upgraded `components/views/ApplyView.jsx` (`/apply`) so direct visits without `?property=` show an available-residences picker plus a direct link to `/applications` instead of a one-line dead end.
  - Updated `components/Navbar.jsx` (added `Applications` to authenticated nav and a full Account & Portals section in `#mobile-menu`) and `components/CommandPalette.jsx` (added `/applications`, `/renter/profile`, `/admin/applications`, and `/admin/rent`).
- **Verification**: `npm run lint` (0 errors), `npm run build` (0 errors), and headless Chrome DOM containment audit across 20 routes × 4 viewports (375×812, 390×844, 768×1024, 1280×800 = 80 checks) passed with 0 page overflows, 0 viewport leaks, 0 self overflows, 0 frame leaks, and 0 height clips.

### 2026-12-17 (America/Chicago) — Pass 3: PR #9 live, Neighborhood Guides, Lease Scan showcase, Core Web Vitals splitting & Drive sync

- **PR #9 merged & deployed live**: Merged `prod-awwwards-pass2` into `main` (`c3c32c8`), Vercel deployment `dpl_2ae4WcTUBritejtYDtRt65jVSUc2` READY with enforced `Content-Security-Policy`, 200 on all routes, and 0 runtime errors.
- **St. Louis Neighborhood Guides (`/neighborhoods`)**: Added editorial guides for Central West End (63108), Tower Grove South (63116), Cherokee Street & Benton Park (63118), and Lafayette Square & Soulard (63104) with live data-source readiness badges (FEMA NFHL public live, Walk Score & HUD FMR key status — zero invented scores). Linked in `CommandPalette` and `Footer`.
- **Interactive Before-and-After Lease Scan Showcase**: Added `components/transparency/LeaseScanShowcase.jsx` on the homepage with clearly labeled illustrative examples (Hidden Monthly Fees, Auto-Renewal Trap, Deposit Return Rules), accessible tablist controls, and direct CTA to `/lease-scan`.
- **Core Web Vitals & WCAG AA polish**: Dynamically imported `@react-pdf/renderer` + `NetSheetPdf` on click in `NetSheetCalculator.jsx` (slashing `/sell` initial JS bundle weight) and dynamically imported `PropertyImages` in `PropertyView.jsx`. Verified WCAG AA focus-visible rings, zero CLS aspect containers, and 0 overlaps across all routes/viewports.
- **Remaining external-key / user-decision items**: Supabase Dashboard Leaked Password Protection; Stripe live keys + `STRIPE_WEBHOOK_SECRET`; Plaid `PLAID_ENV=production` + `PLAID_TOKEN_ENCRYPTION_KEY` + `PLAID_IDV_TEMPLATE_ID`; Mapbox / Google Geocoding / RentCast / HUD / Walk Score / USPS / Resend / Twilio / AI keys; legal review of `/terms`, `/privacy`, and FCRA tenant reviews.

### 2026-12-17 (America/Chicago) — Pass 2: Production hardening (env, FK indexes, CSP), Awwwards Pass 2 & Google Drive sync

- **Vercel production env vars**: Set `NEXT_PUBLIC_SITE_URL=https://timeless.alethelabs.io`, generated and stored `ASSISTANT_TOOL_SECRET` (`sensitive`) and `SUPABASE_WEBHOOK_SECRET` (`sensitive`) on `dadsocs-projects/property-rental`.
- **Supabase performance advisors**: Created and applied `supabase/migrations/20261217170000_index_foreign_keys.sql` adding covering indexes for all 54 unindexed foreign keys across `public.*`. Re-ran `get_advisors(performance)`: `unindexed_foreign_keys` reduced from **54 to 0**. (`unused_index` is expected on a newly seeded low-traffic database; `multiple_permissive_policies` left intact to preserve SRG-tested RLS policy isolation.)
- **Enforced Content-Security-Policy**: Promoted `Content-Security-Policy-Report-Only` to enforcing `Content-Security-Policy` in `next.config.mjs` with verified origins for `self`, Supabase, `git.alethelabs.dev`, Stripe, Plaid, Mapbox, and ElevenLabs.
- **Awwwards Pass 2 upgrades**:
  - Full-width architectural editorial header + specs strip (`PropertyHeaderImage.jsx`, `PropertyView.jsx`) and accessible keyboard-navigable lightbox gallery (`PropertyImages.jsx`: `Escape`, `ArrowLeft`, `ArrowRight`, counter, thumbnail strip).
  - Scroll-reactive frosted `Navbar` + full-screen `<lg` mobile overlay menu + global `⌘K` quick search & command palette (`CommandPalette.jsx`).
  - Split Map + Listing Highlight Sync on `/properties` (`PropertiesView.jsx`) with bi-directional hover/focus pin sync and architectural neighborhood canvas fallback.
  - Interactive Quick Scenario Sliders with live `tabular-nums` net-proceeds readout on `/sell` (`NetSheetCalculator.jsx`).
- **Google Drive sync**: Published formatted Google Doc `Timeless Carat — Maintenance Log` in Google Drive.

### 2026-12-17 (America/Chicago) — Follow-up: DB-backed admins, strict OIDC, wireframe layout, Escrow hub & Plaid/Stripe wiring

- **DB-backed platform admins**: Added schema-only migration `supabase/migrations/20261217160000_platform_admins.sql` (`public.platform_admins` with forced RLS + `private.is_platform_admin(text)`), applied to Supabase `bfcnupmdawndkbarqvhq`, and seeded the primary admin directly in the database (zero admin emails hardcoded in git or app code). Wired `lib/server/admin-emails.js`, `lib/server/org-bootstrap.js`, `lib/actions/custom-reviews.js`, and `app/api/demo/reset/route.js` to check `public.platform_admins`.
- **GitLab OIDC hardening**: Updated `lib/server/oidc.js` to require `email_verified === true` strictly (never defaulting missing/false claims to verified) while permitting all verified `git.alethelabs.dev` accounts and any `@dadsoc.com` email domain.
- **`demo-reset` safety audit**: Verified `public.reset_demo_data()` and `private.delete_sample_org_rows(p_org)` in Postgres — `anon` and `authenticated` have no EXECUTE privilege, and the function strictly targets only `is_sample = true` (`timeless-carat-sample`) and `private.demo_personas`, leaving production organizations and users untouched.
- **Wireframe UI layout system**: Added deterministic wireframe primitives (`components/layout/Wireframe.jsx`), explicit z-index layer tokens (`assets/styles/globals.css`), bottom clearance on `<main>` so the floating assistant (`z-[45]`) never overlaps page content or footer controls, responsive `Navbar` containment, `AdminShell` `minmax(0,1fr)` grid, and narrow-viewport badge overflow guards on `PropertyCard`.
- **Escrow + Plaid + Stripe unification**: Added top-level `/escrow` hub (`app/escrow/page.jsx`), added `Escrow` to the primary `Navbar`, added `/api/integrations/status`, and mounted `IntegrationsStatusPanel` on `/escrow` and `/admin` linking directly to Contractor Escrow (`/admin/escrow`, `/contractor`), Plaid (`/apply`, `/renter`), Stripe (`/renter`, `/admin/rent`), and AletheLabs SSO.

### 2026-12-17 (America/Chicago): Production readiness checklist, git.alethelabs.dev OIDC auth, and Awwwards Phase 1 foundation

**Production deployment status & checklist.**
- **Live & verified**: Deployed on Vercel (`dadsocs-projects/property-rental`) serving `https://timeless.alethelabs.io` and `https://property-rental-murex.vercel.app`, connected to Supabase PostgreSQL (`bfcnupmdawndkbarqvhq`, `us-east-2`) via transaction pooler (`DATABASE_URL` on Production). All `public.*` tables have RLS enabled. Demo login and demo data remain off in Production.
- **Completed in this pass**:
  - Registered confidential OAuth/OIDC application `Timeless Carat Properties` (App ID `3`, Client ID `85d7b8433dd06f65b57405de119ec0a820bc84476ecbf208ef30ec46f8e89bd3`, scopes `openid profile email`) on self-hosted GitLab (`https://git.alethelabs.dev`) via the Harvester cluster `gitlab-toolbox`, with callback URIs for `timeless.alethelabs.io`, `property-rental-murex.vercel.app`, Supabase Auth callback, and `localhost:3000`.
  - Stored `GITLAB_OIDC_ISSUER`, `GITLAB_OIDC_CLIENT_ID`, `GITLAB_OIDC_CLIENT_SECRET` (sensitive), `NEXT_PUBLIC_GITLAB_OIDC_ENABLED=true`, and a 64-char random `CRON_SECRET` (sensitive) on Vercel project `property-rental`.
  - Implemented full Authorization Code + PKCE S256 + `state` + `nonce` + JWKS signature verification OIDC flow (`lib/server/oidc.js`, `/api/auth/oidc/login`, `/api/auth/oidc/callback`) that bridges verified `git.alethelabs.dev` identities into standard Supabase Auth sessions via `SUPABASE_SECRET_KEY` so `middleware.js`, `getVerifiedClaims()`, `auth.uid()`, and Postgres RLS policies apply identically to native logins.
  - Added "Continue with AletheLabs SSO (git.alethelabs.dev)" to `SignInDialog`, updated `lib/env.mjs`, `.env.example`, and CSP `form-action` / `connect-src` in `next.config.mjs`.
  - Added `GET /api/health` readiness probe (`app/api/health/route.js` + `pingDatabase()` in `lib/server/pg.js`) reporting DB, Supabase, OIDC, and Cron readiness with `Cache-Control: no-store` and zero secret leakage.
  - Enabled `image/avif` alongside `image/webp` in `next.config.mjs`.
- **Remaining Production items (external / dashboard / legal)**:
  - Enable Supabase Auth Leaked Password Protection (flagged by Supabase security advisor `auth_leaked_password_protection`).
  - Switch Stripe from test keys to live keys + configure `STRIPE_WEBHOOK_SECRET` (and `STRIPE_CONNECT_WEBHOOK_SECRET` only when escrow is approved).
  - Configure `PLAID_ENV=production` + `PLAID_TOKEN_ENCRYPTION_KEY` + `PLAID_IDV_TEMPLATE_ID` when ready for live applicant screening.
  - Add `NEXT_PUBLIC_MAPBOX_TOKEN`, `NEXT_PUBLIC_GOOGLE_GEOCODING_API_KEY`, `RENTCAST_API_KEY`, `HUD_API_TOKEN`, `WALKSCORE_API_KEY`, `USPS_*`, Resend/email and Twilio/SMS keys, `ASSISTANT_TOOL_SECRET`, `SUPABASE_WEBHOOK_SECRET`, and `NEXT_PUBLIC_SITE_URL=https://timeless.alethelabs.io`.
  - Promote `Content-Security-Policy-Report-Only` to enforcing `Content-Security-Policy` after verifying live Stripe/Plaid/Mapbox keys.
  - Complete legal review of `/terms`, `/privacy`, and FCRA compliance for tenant reviews; clean up orphan `sample.*` accounts; address Supabase performance advisors (unindexed foreign keys / multiple permissive policies).

**Awwwards Top-Contender Phase 1 foundation (completed in this pass).**
- Added editorial serif pairing (`Cormorant Garamond` as `--font-serif`) alongside `Space Grotesk` and `Inter`.
- Added hairline gold/saffron scroll progress indicator (`components/motion/ScrollProgress.jsx`, reduced-motion safe).
- Elevated `Hero.jsx` with architectural index framing (`01`), italic serif accent, subtle architectural grid overlay, 4-pillar transparency ribbon, and scroll exploration cue.
- Added `.luxury-card` luminous top-sheen + tactile lift micro-interactions to `PropertyCard` and `FeaturedPropertyCard`, and refined `SectionHeading` with editorial hairline rules.

### 2026-11-30 (early morning, America/Chicago): Integration branch `renter-buyer-seller-tools`

Merged `renter-transparency`, `offmarket-diy` and `cost-neighborhood` on top of PR #6 as one stacked pull request.
Migrations renumbered so they are unique and sort after every remote migration: `20261130200000_renter_transparency.sql`,
`20261130201000_offmarket_diy.sql`, `20261130202000_cost_neighborhood.sql`, plus `20261130203000_demo_mode_renter_buyer_seller.sql`
(extends `private.delete_sample_org_rows` and `private.seed_demo_property_data` so `reset_demo_data()` clears and re-seeds
labeled sample fees, a deposit ledger, a lease scan for Jordan, a scorecard link, off-market listings/criteria/match, a net sheet
and cost inputs in the single sample org). **None of these are applied to remote Supabase.** Demo SQLite schema bumped once to v16.
Lease-scan AI now uses the shared `lib/ai` gateway (duplicate AI_* env entries removed). Fixed `listDepositLedger` for Postgres
(untyped `? IS NULL` parameter). Known follow-up: `lib/offmarket/rentcast.js` duplicates the property-data RentCast client.

### 2026-11-30 (early morning, America/Chicago): All-in cost calculator and neighborhood layers

Branch `cost-neighborhood` (worktree `/workspace/property-rental-costmap`), for the **next** pull request after PR #6. Commit is local only; this branch was not pushed. The migration was **not** applied to remote Supabase project `bfcnupmdawndkbarqvhq`.

**Calculator.** Buyer and renter all-in monthly cost cards on each listing (`components/costmap/AllInCostCard.jsx`). Missouri is modeled from RSMo § 137.115 and 12 CSR 30-3.001: a sale does not reset assessed value; the first reassessment is the next odd-numbered year (year 2 if the closing is in an even year, year 3 if it is in an odd year). California, Florida, Texas and Illinois rules are cited and modeled at a high level. Year-1 tax prefers a current tax bill. A levy is used only when it is an official complete bill rate (City of St. Louis 2025 residential total $8.1867 per $100, Assessor PDF dated 16 October 2025) or a user-entered total rate. St. Louis County and St. Charles County have no single countywide rate in this table; the calculator will not invent one. Insurance uses a user quote when entered, otherwise the cited NAIC 2023 Missouri HO-3 ($1,589) or HO-4 ($173) statewide average. Electricity uses EIA Table 5A (2024, released 7 October 2025). Gas, water and trash are user/landlord overrides only (no invented averages). Roof reserve requires an entered replacement cost. HOA dues, special assessments and rental caps are landlord-entered, with optional document metadata.

**Map layers.** `NeighborhoodMap` adds official overlays on the existing Mapbox map: FEMA NFHL flood zone, FEMA National Risk Index (tract), BTS 2022 transportation noise tiles, FAA airports, NTAD/FRA grade crossings, MoDOT AADT, EPA ECHO facilities, City of St. Louis permits and zoning, St. Louis County zoning, and St. Charles County permits when that GIS responds. Cut-through traffic is omitted (no verified dataset). FCC address-level coverage stays “not available” until `FCC_BDC_USERNAME` and `FCC_BDC_HASH` are set, and dead-zone alerts are labeled not verified.

**Schema.** Migration `supabase/migrations/20261130202000_cost_neighborhood.sql`: reference tables (`property_tax_state_rules`, `county_levy_rates`, `insurance_premium_averages`, `utility_average_costs`), `property_cost_inputs`, `property_hoa_documents`, private `costmap_cache`, and a private `cost-neighborhood` storage bucket. Forced RLS, `(select auth.uid())` / private org helpers, stamp_org_id. Do not apply this file to the remote project from this branch.

**Assistant.** New RLS-scoped tool `explain_all_in_cost` (property_id). Register after deploy with `scripts/setup-elevenlabs-tools.mjs`.

**Docs.** Public catalog at `/cost-data-sources` (from `lib/costmap/sources.js`) and `docs/COST_AND_NEIGHBORHOOD_SOURCES.md`.

**Env (all optional):** `EIA_API_KEY`, `FCC_BDC_USERNAME`, `FCC_BDC_HASH`, `FRA_GCIS_TOKEN`.

**Tests.** `supabase/tests/costmap.test.mjs` (tax math, levy rules, amortization, roof reserve, org isolation, forced RLS, public reference reads) is wired into `supabase/tests/run.sh`.

---


### 2026-11-30 (early morning, America/Chicago): Off-market and DIY seller tools

Branch `offmarket-diy` (next pull request, separate from PR #6). Migration `20261130201000_offmarket_diy.sql` is in the repo and has **not** been applied to Supabase project `bfcnupmdawndkbarqvhq`.

**Net-sheet and walk-away calculator** (`/sell`). Sale price, mortgage payoff, negotiable commission (0% FSBO, percent, or flat fee), seller concessions, title/escrow (user-entered; no official default), recording fees (cited St. Louis County $26 + $3/page and St. Charles County $23 + $3/page, retrieved 30 November 2026), Missouri transfer tax $0 (Const. Art. X § 25), prorated taxes/HOA, repairs, Section 121 exclusion tests ($250k / $500k; depreciation after 6 May 1997 is not excluded), and optional bridge-loan cost. Rent-versus-sell projection over 1–10 years: user-entered or cached RentCast rent, vacancy, management, maintenance, capex, insurance, taxes, appreciation, 27.5-year depreciation, and unrecaptured § 1250 recapture on a later sale (max 25%). PDF export and a “not tax or legal advice” disclaimer. All assumptions are editable. Sources: `lib/offmarket/sources.js` and `docs/OFFMARKET.md`.

**FSBO and Make Me Move** (`/off-market`). Owners post a public FSBO / for-rent-by-owner listing or a private Make Me Move price. Seekers save criteria; the app matches them. Direct in-app messaging, no agent routing. Contact details and private prices are visible only after both sides opt in. Anti-spam: rate limits, report/block, ownership verification (deed/document upload reviewed by a platform administrator). Fair Housing screening on listings and messages (no protected-class filters). Licensing note at `/off-market/licensing` and in `docs/OFFMARKET.md` (RSMo § 339.010.9(1) owner exemption; the platform does not act as a broker or take a contingent commission).

**Schema.** Forced RLS, `(select auth.uid())`, org stamping, private helpers, audit triggers, `is_sample`. `offmarket_listing_terms` is visible only to the owner and to matched seekers after mutual consent.

**Assistant.** Tools `estimate_my_net_proceeds` and `show_my_matches` (RLS-scoped). Register after deploy with `scripts/setup-elevenlabs-tools.mjs`.

**Demo.** In-browser schema v14 seeds clearly labeled sample FSBO and Make Me Move listings, a seeker search, a proposed match, and a sample net-sheet.

**Operator notes.** After the next PR is merged: apply the migration; set `organizations.is_operator = true` on the primary organization; optionally set `RENTCAST_API_KEY`; re-run the ElevenLabs tool setup.

### 2026-11-30 (America/Chicago): Renter transparency and protection

Branch `renter-transparency` (next pull request, **not** part of PR #6). Local commit only; this work is meant to rebase onto `production-readiness-dashboards` after the in-flight branches land. The migration has **not** been applied to Supabase project `bfcnupmdawndkbarqvhq`.

**Scorecards.** Public pages at `/scorecards` and `/scorecards/[id]` show management-company / LLC scorecards: municipal code violations, case-level eviction filings, in-app maintenance response times, and in-app security deposit return history. Every metric has a source, methodology, window and as-of date. Missing or unverified sources display "No data" rather than an estimate. Entity-to-listing matches are explicit and reviewable (`proposed` until a manager confirms or rejects them). Landlords can dispute a metric and publish a response. Tract- or ZIP-level eviction statistics cannot be stored with an `entity_id`.

**Open data.** Connector catalog in `data_sources`, documented in `docs/RENTER_TRANSPARENCY.md`. Live fetch is enabled only for the City of St. Louis Existing Structures inspections API, which returned JSON on 30 Nov 2026 at `https://www.stlcitypermits.com/API/HCES/GetExistingStructureInspections`. St. Louis County CivicData, Eviction Lab ETS (geographic context only), and Missouri Case.net (no bulk API) are catalogued and stay disabled or import-only. Managers can run `POST /api/scorecards/import`.

**Fees.** Landlords itemize mandatory monthly add-ons, conditional monthly fees (for example pet rent), and one-time move-in costs at `/admin/fees`. Listings show base rent, total mandatory monthly, and total move-in cash. Saved listings have a comparison table. Application fees and refundability appear on the listing and on `/apply` before the renter submits.

**Lease scanner.** `/lease-scan` accepts a PDF or DOCX (private `lease-scans` bucket, path `{user_id}/{scan_id}/…`). Text is extracted with `unpdf` and `mammoth`. A deterministic rules pass always runs; an optional model pass uses `AI_PROVIDER` / `AI_API_KEY` / `AI_BASE_URL` / `AI_MODEL` and only keeps excerpts that appear verbatim in the lease. Results are private to the uploader. The page states that the scan is not legal advice.

**Deposits.** `/admin/deposits` is the in-app deposit ledger used for the deposit-return metric. Leases with no ledger row are omitted, not treated as a zero return.

**Assistant.** New RLS-scoped tools `explain_my_lease_flags` and `compare_move_in_costs`, registered in `scripts/setup-elevenlabs-tools.mjs`.

**Schema.** `supabase/migrations/20261130200000_renter_transparency.sql` (unapplied on the remote project). Forced RLS, `(select auth.uid())`, org ABAC, no PUBLIC execute. Sample entities and records are flagged `is_sample`. Demo SQLite schema is v16 (after integration).

**Tests.** `supabase/tests/renter-transparency.test.mjs` is included in `supabase/tests/run.sh`. Local run on 30 Nov 2026 (America/Chicago): 33 RLS checks, 10 escrow checks, and 13 renter-transparency checks passed. `npm run lint` and `npm run build` passed (Next.js 15.5.29, 45 pages).

**Docs.** `docs/RENTER_TRANSPARENCY.md` covers FCRA / defamation cautions, verified sources, and fee-disclosure law citations (FTC 16 CFR Part 464, Colorado HB 25-1090, California SB 478) without claiming those laws apply to a given listing.

---


### 2026-11-30: Demo login labels, always-on assistant, live permits (PR #6)

Branch `fixes-t35`, merged to `production-readiness-dashboards`. Entry written 2026-11-30 01:15 America/Chicago.

- Demo sign-in cards now read **Log in as Landlord (demo)** and **Log in as Tenant (demo)** as the primary labels, with the persona name in secondary text. The contractor option stays available but is less prominent.
- The site assistant launcher is visible on every page. Root cause of the missing widget: it was still mounted in `app/layout.jsx` but `AgentChatLauncher` returned null unless `ELEVENLABS_API_KEY` and `ELEVENLABS_AGENT_ID` were both set, the visitor was signed in, and `DEMO_DATA` was false. Preview builds without `DATABASE_URL` turn `DEMO_DATA` on automatically, so the button disappeared. Signed-out visitors and unconfigured deploys now get a public FAQ mode plus a sign-in prompt. Live demo personas can use the ElevenLabs agent under RLS when the API key is present. `ELEVENLABS_AGENT_ID` falls back to the public id `agent_0501m8nffy4pec6bfr2rwapgmchb`. The API key is never exposed.
- Building permits and zoning within a half mile now render on property and listing pages from official public GIS feeds (City of St. Louis permits and zoning, St. Louis County zoning, St. Charles County permits). St. Louis County building permits show “not available.” Lookups are server-side and cached in `private.permit_activity_cache` (RLS forced, service_role only). No API keys are required.

Migration `20261130071301_permit_activity_cache` is additive.

---

### 2026-11-30: AI workflows inside the app (ElevenLabs + durable engine)

Branch `ai-workflows` (local, not pushed). Entry written 2026-11-30 00:50 America/Chicago. Details:
`docs/AI_WORKFLOWS.md`.

**What changed.** Migration `20261130064914_ai_workflows.sql`: pgvector, NOLOGIN service role
`workflow_engine` (no BYPASSRLS), 12 RLS-forced tables (`workflow_runs`, `workflow_steps`, `ai_runs`,
`human_review_queue`, `communications`, `contact_consents`, `automation_settings`, `screening_criteria`,
`prescreens`, `showings`, `asset_warranties`, `document_chunks`), `vendors.on_call`, private
`maintenance-photos` bucket, `match_document_chunks()` RPC, pg_cron `automation-tick` (*/5) and
`purge-automation-expired` (daily). `private.stamp_org_id` now also lets `workflow_engine` supply `org_id`.
App: `lib/ai/*` (provider-agnostic JSON calls, schema validation, life-safety override), `lib/workflows/*`
(engine + maintenance triage, rent reminders with landlord approval, payment handling, Fair Housing-safe
prescreen and tours, lease Q&A, post-call, SMS), new routes under `/api/automation/*` and
`/api/webhooks/{elevenlabs,twilio}`, Admin → Automation page, `/prescreen`, photo upload on work tickets,
contact preferences on My rent, `vercel.json` crons, `scripts/setup-elevenlabs-workflows.mjs`.
Dependency added: `unpdf` (PDF text extraction).

**Env vars added** (all optional; `lib/env.mjs`, `.env.example`): `AI_PROVIDER`, `AI_API_KEY`, `AI_BASE_URL`,
`AI_MODEL`, `AI_VISION_MODEL`, `AI_EMBEDDING_*`, `AI_PRICE_*_PER_MTOK`, `AI_TIMEOUT_MS`, `CRON_SECRET`,
`RESEND_API_KEY`, `EMAIL_FROM`, `EMAIL_REPLY_TO`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`,
`TWILIO_FROM_NUMBER`, `TWILIO_MESSAGING_SERVICE_SID`, `TWILIO_WEBHOOK_URL`, `TEAMS_WEBHOOK_URL`,
`ELEVENLABS_WEBHOOK_SECRET`, `ELEVENLABS_OUTBOUND_ENABLED`, `ELEVENLABS_PHONE_NUMBER_ID`,
`ELEVENLABS_ALERT_AGENT_ID`.

**Database.** Applied to the live project via the Supabase connector at 2026-11-30 00:49 America/Chicago
(recorded version `20261130064914 ai_workflows`), after a local replay of the full live migration set in live
order; security advisors show no new findings. pg_cron jobs are scheduled; the tick does nothing until the
Vault webhook secrets exist.

**Owner steps.** Set the env vars; Vault webhook secrets (`docs/WEBHOOKS.md`) also enable
the automation tick; point Twilio's messaging webhook at `/api/webhooks/twilio`; run the ElevenLabs setup
script after deploy and store the printed webhook secret; fill in Admin → Automation settings.

**Tests.** `npm run test:unit` (47 checks) and `supabase/tests/run.sh` (34 RLS, 10 escrow, 3 sample-data, 11
property-data and 20 AI workflow RLS / engine checks, after merging `production-readiness-dashboards`) pass locally; `npm run lint` and `npm run build` clean.
### 2026-11-29 (night, America/Chicago): "Database is not connected" fix, sample data, contractor escrow

**Root cause.** The Vercel deployment has no `DATABASE_URL` (and probably no `NEXT_PUBLIC_SUPABASE_*`). Server Actions returned "The database is not connected yet." and the dashboards showed an error. **Fix:** a production build without `DATABASE_URL` now falls back to the in-browser sample data set (`SAMPLE_FALLBACK` in `lib/dev.js`) with a banner saying so. `NEXT_PUBLIC_DEMO_DATA=false` turns the fallback off and shows a friendly "database not connected" notice. `lib/env.mjs` warns at build time when production has no `DATABASE_URL`. A gitignored `.env.local` holds the Supabase URL and publishable key for local runs.

**Sample data (live).** `supabase/migrations/20261129150000_sample_data.sql` adds `private.seed_sample_data(passwords jsonb)` and `private.purge_sample_data()` (service_role only; `supabase/seed.sql` calls the seed). The seed creates the organization "Timeless Carat Properties (Sample)": properties at 100 / 200 Sample St, St. Louis, MO; tenants named Sample Tenant A/B/C; leases, three months of rent, tickets, applications, a message, contractors; and three escrow projects. Demo logins are `sample.*@example.com`, flagged `app_metadata.demo`, and seeded with bcrypt hashes only. Plain passwords are kept outside git. The purge is the only path that can delete ledger rows, and only for `is_sample` organizations. `20261130104000_reconcile_sample_flags.sql` makes `is_sample` the one sample flag; property-data's `is_demo` is still honored.

**Contractor escrow.** See `docs/ESCROW.md`. Migration `20261129140000_contractor_escrow.sql` adds contractors, subcontractors and inspectors; projects and members; milestones with retainage, splits, submissions and evidence; change orders; conditional/unconditional lien waivers; disputes with message threads; and an append-only double-entry ledger. The flow is fund → submit → approve / send back / dispute (a dispute pauses release) → release with pass-through splits, then retainage at final completion. Stripe Connect Express uses separate charges and transfers with `transfer_group = escrow_project_<id>`. All amounts are computed on the server, and transfers and webhooks are idempotent. **Code only:** the connected Stripe account is live, so nothing was created in Stripe. Money movement stays off until `ESCROW_STRIPE_ENABLED=true`. UI: `/admin/escrow` (overview, project detail, contractors) and `/contractor` (portal). Demo database schema v13 seeds the same projects.

**Merges.** document-library: evidence and lien waivers are `documents` rows; FKs were added on `documents.project_id` / `milestone_id`; `private.my_project_ids()` was replaced with the real membership; contractor, subcontractor and inspector roles were reconciled. A missing `await` in `lib/core/documents.js` (unhandled RLS rejection) is fixed. property-data (2d2d5d0): demo schema step renumbered to v14; its sign-in demo profiles were dropped in favor of demo-mode's; nav has both Documents and Renewals; `private.stamp_org_id()` is not touched; the migrations end with the SECURITY INVOKER renewal protection (`20261130103000_property_data_protect_invoker_reapply.sql`).

**Security fix found by the new tests.** Escrow contract files (invoices, lien waivers, evidence photos) carry the project's `property_id`, so the library's tenant rule showed them to that property's tenants. `20261129150100_escrow_documents_tenant_scope.sql` hides project and milestone files from tenants unless they are explicitly shared (applied live).

demo-mode (1b73534): `/api/demo/login` persona cards (Morgan Hale, Jordan Reyes, Casey Nguyen) are the single demo sign-in. `vercel.json` has two crons: `/api/cron/demo-reset` at 09:00 UTC and `/api/cron/lease-renewals` at 15:00 UTC (both need `CRON_SECRET`). Its document-library patch keeps escrow's `my_project_ids()` (setof bigint) and the `inspector` role.

**Applied to bfcnupmdawndkbarqvhq:** `contractor_escrow`, `sample_data`, `escrow_documents_tenant_scope`, `reconcile_sample_flags`.

**Tests:** `supabase/tests/run.sh` runs 33 RLS, 10 escrow, 3 sample-data and 11 property-data checks, all passing. The demo-mode browser smoke test (`/workspace/pr-smoke/escrow.mjs`) also passes.

**Known issues / owner.**
- *Escrow licensing:* holding funds for later release can require escrow or money-transmitter licenses. Use a licensed partner, or Stripe-held funds after legal review, before enabling real money (footnote in the UI).
- *Vercel:* set `DATABASE_URL` (Supabase session pooler) and `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` on the `property-rental` project, then redeploy.
- *Stripe Connect:* enable Express, add the platform and Connect webhook endpoints, and set `STRIPE_CONNECT_WEBHOOK_SECRET`.
- *Leaked password protection* is off in Supabase Auth (advisor warning).

### 2026-11-30: Property market data, lease renewal alerts, and demo profiles

Branch `property-data`. Additive work; does not edit the main `production-readiness-dashboards` clone.

**Third-party property data (server-only, `lib/property-data/`).** When a landlord adds (or looks up) a unit, the app standardizes the address with the USPS Addresses API v3 and calls RentCast `/properties` and `/avm/rent/long-term`. Beds, baths, square footage and tax data are autofilled and a rent estimate with comps is shown. Full JSON payloads are cached in `public.property_data_cache` (org-scoped, forced RLS) and in `private.property_data_shared_cache` so the same property is never billed twice. An explicit refresh is used when the landlord requests it or when the lease-renewal job finds a cache row past its TTL. HUD User FMR and income limits (by ZIP, via the HUD USPS crosswalk, Small Area FMR when present) appear on property and rent-setting screens. Walk, Transit and Bike scores are cached and shown on public listing cards and pages with required Walk Score logo and help/ws_link attribution. Each client degrades to "not configured" when its key is missing; the app never invents live figures.

**Environment (server-only):** `RENTCAST_API_KEY`, `HUD_USER_TOKEN` (optional alias `HUD_API_TOKEN`), `WALKSCORE_API_KEY`, `USPS_CLIENT_ID`, `USPS_CLIENT_SECRET`, optional monthly caps (`RENTCAST_MONTHLY_LIMIT` default 40, `HUD_MONTHLY_LIMIT` default 500, `WALKSCORE_MONTHLY_LIMIT` and `USPS_MONTHLY_LIMIT` default 200), and `CRON_SECRET`. Listed in `.env.example` and `lib/env.mjs`.

**Lease renewals (in-app, no n8n).** Vercel cron `0 15 * * *` (9:00 AM America/Chicago) hits `/api/cron/lease-renewals`, finds leases ending within 90 days, compares current rent to the cached RentCast estimate and HUD FMR, and writes a `lease_renewal_alerts` row for the landlord to approve or dismiss at `/admin/renewals`. Approving records the decision; the current lease rent is left unchanged. The job lives in `lib/workflows/lease-renewal.js` so it can register with a later in-app workflow runner without a second scheduler.

**Demo mode.** (Merged: the sign-in dialog's Demo Landlord / Demo Tenant profiles from this branch were dropped in favor of demo-mode's server-minted `/api/demo/login` cards.) Lookups use clearly labeled sample payloads (`is_sample`); sample rows cannot be stored for a non-demo organization. No API keys are required to walk through the product.

**Database (applied on project `bfcnupmdawndkbarqvhq`).** Local files and apply names:
- `20261130100000_property_data.sql` → `property_data`
- `20261130101000_property_data_org_is_demo.sql` → `property_data_org_is_demo` (public listing policy uses `private.org_is_demo()` so anonymous visitors are not granted `SELECT` on `organizations`)
- `20261130102000_property_data_protect_invoker.sql` → `property_data_protect_invoker` (`protect_renewal_alert_fields` is `SECURITY INVOKER` so landlords cannot edit suggested-rent figures; a `SECURITY DEFINER` version never saw `current_user` as `authenticated`)
- `20261130103000_property_data_protect_invoker_reapply.sql` → `property_data_protect_invoker_reapply` (a concurrent `property_data_renewal_protect_role` migration was applied on the live project after `property_data_protect_invoker` and restored the DEFINER body; this reapplies the invoker function. That interim file is not in this branch.)

Tables: `property_data_cache`, `lease_renewal_alerts`, `private.property_data_shared_cache`, `private.property_data_usage`, `organizations.is_demo`. Forced RLS, `(select auth.uid())` / private helpers, dedicated org-stamp (does not replace `private.stamp_org_id()`, so it can merge with other in-flight branches), append-only audit triggers, monthly call caps.

**Tests (2026-11-30, America/Chicago).** `npm run lint` passed. `npm run build` passed (33 app routes, including `/admin/renewals` and `/api/cron/lease-renewals`). `PGHOST=/tmp PGPORT=54329 PGUSER=postgres supabase/tests/run.sh`: 29 RLS, 9 escrow, and 11 property-data checks passed.


### 2026-11-30 (early morning, America/Chicago): Live demo mode

Branch `demo-mode`, starting from `production-readiness-dashboards` (escrow checkpoint `1b8a8d5`) and merging `document-library` (`eee0e29`). Not pushed.

**Login.** When `NEXT_PUBLIC_DEMO_LOGIN_ENABLED=true` (alias: `NEXT_PUBLIC_DEMO_MODE=true`), the sign-in dialog shows **Try the demo** cards for Demo Landlord (Morgan Hale), Demo Tenant (Jordan Reyes) and Demo Contractor (Casey Nguyen). One click posts `{ persona }` to `/api/demo/login`. The server signs the visitor in as that real Supabase Auth user with a password held in Vault (`demo_user_password`, optional override `DEMO_LOGIN_PASSWORD` or `DEMO_USER_PASSWORD`). Credentials are never sent to the browser. The route is rate-limited (20 requests / 10 minutes).

**Banner.** A signed-in demo user sees a persistent **Demo mode** banner with a **Reset demo data** button. The older in-browser `NEXT_PUBLIC_DEMO_DATA` banner is unchanged.

**Isolation.** Demo users are members of the one sample organization only (`organizations.is_sample`). On a fresh database the seed uses slug `timeless-carat-demo`; on project `bfcnupmdawndkbarqvhq` it reused the existing sample org `timeless-carat-sample` ("Timeless Carat Properties (Sample)"). RLS helpers `private.is_demo_user()` / `private.can_access_org()` hide sample listings from real and anonymous visitors, and hide real listings from demo users. A trigger prevents memberships from crossing that boundary. Authorization uses `app_metadata.demo` (not user-editable metadata).

**Seed and reset.** `public.reset_demo_data()` (also `private.reset_demo_data()`) is security-definer, `service_role` only, pinned `search_path`. It rebuilds a coherent St. Louis sample portfolio: three listings, leases, rent charges and payments, tickets, an application, CRM lead, messages, notifications, documents and receipts. Feature hooks seed escrow (including a sample project, milestones and ledger), reviews / renter profiles, and AI workflow runs when those tables exist; applications-reviews and ai-workflows are not on this branch yet, so those hooks no-op until they land. `private.seed_demo_property_data()` writes a clearly labeled sample `property_data_cache` row when that table exists (it does on the live project). Destructive edits are allowed and are undone by a nightly Vercel cron (`GET`/`POST` `/api/cron/demo-reset`, `0 9 * * *` = 3:00 AM America/Chicago CST / 4:00 AM CDT) authorized by `CRON_SECRET` (>= 32 characters). An in-app reset button on the demo banner calls `POST /api/demo/reset`.

**Payments and messaging.** Demo users never use live Stripe keys: test-mode Checkout is allowed and clearly labeled; otherwise a simulated payment is recorded. Production Plaid is refused. The demo never sends email or SMS. ElevenLabs voice and tools run as the signed-in demo user under RLS.

**Migrations** (already applied to project `bfcnupmdawndkbarqvhq`; `list_migrations` confirmed `demo_mode` through `demo_mode_escrow_and_cache`, plus `document_library`, `contractor_escrow`, and `property_data*`. No further apply was needed). Demo auth users are provisioned there; the password stays in Vault as `demo_user_password`.
- `20261130120000_demo_mode.sql` (remote `demo_mode`)
- `20261130120100_demo_mode_identities.sql` — `auth.identities.email` is generated
- `20261130120200_demo_mode_seed_role.sql` — cannot `set_config('role')` inside SECURITY DEFINER
- `20261130120300_demo_mode_storage_delete.sql` — Storage forbids direct `storage.objects` deletes
- `20261130120400_demo_mode_reuse_sample_org.sql` — reuse the existing `is_sample` org created by the escrow seed
- `20261130120500_demo_mode_escrow_ledger.sql` — temporarily disable append-only ledger triggers while clearing sample rows
- `20261130120600_demo_mode_payment_attempts.sql` — hosted `payment_attempts.stripe_checkout_session_id` is required
- `20261130120700_demo_mode_escrow_and_cache.sql` — escrow seed respects lien-waiver guards; `property_data_cache` hook completed

**Tests.** `PGHOST=/tmp PGPORT=54329 PGUSER=postgres TEST_DB=tcp_demo_rls_test supabase/tests/run.sh`: 34 RLS checks (including demo-org isolation) and 9 escrow checks passed. `npm run lint` is clean. `npm run build` succeeded and includes `/api/demo/login`, `/api/demo/reset`, and `/api/cron/demo-reset`.

**Merge-order patches** in this worktree's `20261129130600_document_library.sql` (not re-applied remotely; hosted `document_library` already ran): do not replace escrow's `private.my_project_ids()` (`setof bigint`); compare `documents.project_id` via text; keep `inspector` in `memberships_role_check`.

**Operator notes.** Set `NEXT_PUBLIC_DEMO_LOGIN_ENABLED=true` (or `NEXT_PUBLIC_DEMO_MODE=true`) and `CRON_SECRET` (and `DATABASE_URL`) on the deployment. `DEMO_LOGIN_PASSWORD` / `DEMO_USER_PASSWORD` is optional if Vault is populated. The migration generates the demo password and stores it only in Vault (server-only; rotated 2026-11-30). Do not set `NEXT_PUBLIC_DEMO_DATA=true` on the live demo: that switches the app back to the in-browser database.

**Operator notes.** Set `NEXT_PUBLIC_DEMO_LOGIN_ENABLED=true` (or `NEXT_PUBLIC_DEMO_MODE=true`) and `CRON_SECRET` (and `DATABASE_URL`) on the deployment. `DEMO_LOGIN_PASSWORD` / `DEMO_USER_PASSWORD` is optional if Vault is populated. The Vault password is generated at provision time and is never committed. Do not set `NEXT_PUBLIC_DEMO_DATA=true` on the live demo: that switches the app back to the in-browser database.

**How to log in.** On a deployment with the flag on, open the sign-in dialog (or the home-page Try the demo cards) and pick Demo Landlord (`landlord@demo.timelesscarat.example` → `/admin`), Demo Tenant (`tenant@demo.timelesscarat.example` → `/renter`) or Demo Contractor (`contractor@demo.timelesscarat.example` → `/contractor`). Passwords are never shown in the browser.

---


### 2026-11-29 (evening, America/Chicago): Document library

Branch `document-library` (to be merged into `production-readiness-dashboards` / PR #6). Does not replace the escrow work on the other worktree.

**Library.** Tenants, landlords and contractors get a Documents section (management at `/admin/documents`, renters on the My Rent page, contractors at `/contractor/documents`) to upload, browse, search, preview, version, share, soft-delete and restore PDFs, Word files (.docx) and receipt photos (JPG, PNG, HEIC), up to 25 MB. Receipts have vendor, amount, date and tax category, monthly/category/property totals, and a CSV export. Insurance certificates and other dated files that expire in the next 60 days are flagged on the management overview.

**Templates tab.** Reads `/templates/manifest.json`. Users can download a branded DOCX or PDF, or start a new library document from it. Sixteen Timeless Carat templates (TCP-AP-01 and the rest: applications, lease addendum, receipts, lien waivers, notices, contractor forms, and others) ship under `public/templates/` (docx, pdf, previews). Source generators were not copied.

**Schema.** Migration `20261129130600_document_library.sql`: `documents`, `document_versions`, `document_shares`. Forced RLS, audit triggers, org stamping, same-org link checks, pinned `search_path`, no PUBLIC execute. Visibility: admins and landlords see their organization's (or managed) documents; tenants see their own and those linked to their lease or unit, or shared with them; contractors and subcontractors see documents for projects they belong to, or ones shared with them. `project_id` / `milestone_id` are nullable UUIDs without foreign keys until the escrow tables exist.

**Storage.** Private `documents` bucket, 25 MB limit, allowed MIME types only. Object paths are `{org_id}/{document_id}/{version}/filename`. `storage.objects` policies mirror table access. The server checks magic bytes (not just the extension), and downloads go through 60-second signed URLs. Uploads and downloads are written to `audit_log`.

**Demo.** The in-browser database (schema v12) seeds clearly labeled sample documents and a tiny public sample PDF (`/samples/sample-document.pdf`). A demo contractor account (`alex@propertyrental.example`) is included. Sample rows are flagged `is_sample`.

**Assistant.** Read-only tool `list_my_documents` runs as the signed-in user under RLS and returns titles, categories and expiry dates, not file contents.

**Dependencies.** `mammoth` is used only in the browser to preview DOCX files as HTML.

**Tests.** `supabase/tests/rls.test.mjs` adds checks that tenant A cannot see tenant B's documents, a contractor sees only project (or shared) documents, and storage paths are denied across organizations.

**Operator notes.** After deploy, register the new assistant tool with `scripts/setup-elevenlabs-tools.mjs`. The migration is in the repo as `20261129130600_document_library.sql` and was applied to project `bfcnupmdawndkbarqvhq` as `document_library` (remote version `20261130061827`). Escrow merger: add FKs on `project_id`/`milestone_id`, replace `private.my_project_ids()` with the real membership table, and store milestone evidence and lien waivers as `documents` rows.


### 2026-11-29/30: Rental applications, renter profiles and two-way reviews (branch `applications-reviews`)

Owner request (2026-11-29): renters apply in the app with KYC and bank info; landlords see a renter profile generated
from tenant data; landlords and tenants review each other, each side visible to the other role. Details:
`docs/APPLICATIONS_AND_REVIEWS.md`.

- **Migration** `20261130064648_applications_profiles_reviews.sql`: application drafts (9 steps, encrypted `details`,
  consent + e-signature, `submitted_at`, bank summary, decision reason, adverse-action flags, `is_sample`);
  `application_documents` (nullable `document_id` for the document library), `bank_accounts` (masked only; Plaid ids
  and `stripe_bank_ref` are server-only columns), `renter_profiles`, `platform_moderators`, `reviews`,
  `review_responses`, `review_disputes`, `private.review_terms`. RLS forced on all; row audit on all; 90-day draft purge
  (pg_cron `purge-stale-application-drafts`); webhooks skip drafts and cover new reviews/disputes. Grants are revoked
  and re-granted per function (no blanket revoke, so other migrations' grants are untouched).
- **Plaid Auth** bank verification: new `/api/plaid/applicant/bank` (link/exchange/refresh/remove). Exchange and
  `/auth/get` on the server; numbers never leave it; tokens sealed in Vault. IDV routes hardened: with an
  `applicationId` the name comes from the saved draft, sessions must match the caller's `client_user_id`, and results
  are written onto the draft by the server. No Stripe processor token (ACH autopay is not wired).
- **UI:** `/applications` (My applications), `/applications/[id]` (wizard), `/apply` now starts a draft,
  `/renter/profile` (settings, landlord-view preview, reviews about me with respond/dispute, review a landlord, my
  reviews), `/admin/reviews` (review tenants, mine, about me, moderation), Applicants dialog shows answers, documents,
  bank summary, shared profile + tenant reviews, reason category and the adverse-action notice stub. Nav links added.
- **Demo mode:** `lib/sqlite-apps.js` (SCHEMA_VERSION 12) with `is_sample` applicants, profiles, reviews, a dispute and
  a moderator; "Use sample verification" button in demo only.
- **Tests:** `supabase/tests/run.sh` now runs `rls.test.mjs` (29 checks; application step updated for drafts) and
  `apps-reviews.test.mjs` (11 checks: drafts private, server-only verification, masked bank data, cross-org profile
  denial, tenant can't read other tenants' reviews, landlord can't read landlord reviews, non-party can't review,
  screening, moderation, disputes, audit, no bank numbers in any response). `npm run lint` and `npm run build` pass.
- **Merge compatibility (2026-11-30):** renumbered to `20261130130000` (after every remote migration + 2 h and after
  the demo-mode files `20261130120x00`). `review_responses`, `review_disputes` and `bank_accounts` carry a derived
  `org_id` (trigger `private.stamp_derived_org`) so the demo-mode reset (`private.delete_sample_org_rows`, which deletes
  `where org_id = $1`) works; `prepare_review` trusts `is_sample` inserts (API users cannot write that column) so
  `private.seed_demo_reviews` seeds published sample reviews. Replayed the full remote migration order plus this file
  on a scratch database: all apply, `reset_demo_data()` runs twice cleanly and seeds 2 reviews + 1 renter profile.
- **Applied** to `bfcnupmdawndkbarqvhq` on 2026-11-30 00:46 CST (recorded remotely as version `20261130064648`,
  name `applications_profiles_reviews`). All 8 new tables have RLS enabled + forced; pg_cron job
  `purge-stale-application-drafts` runs daily at 02:27 CST. Advisors: no new security warnings (only INFO
  `rls_enabled_no_policy` on deny-all `private.review_terms`, like the other private tables; the existing leaked-password
  WARN remains); performance shows only INFO unused indexes on the new empty tables and the project-wide
  multiple-permissive-policies WARN pattern; no unindexed foreign keys from this migration.

### 2026-11-29 (later): Supabase, multi-tenancy, SRG hardening, payments, verification, assistant

**Data layer.** Live mode now runs on Supabase Postgres (project `timeless-carat-properties`, ref
`bfcnupmdawndkbarqvhq`, us-east-2, $0 plan). `lib/core/*` keeps one SQL dialect; `lib/db.js` sends it to the
in-browser SQLite database in demo mode or, through Server Actions (`lib/actions/*`), to Postgres in live mode.
Every request runs in one transaction as the signed-in user (`role authenticated` + verified JWT claims), so RLS
applies everywhere. Migrations: `supabase/migrations/` (7 files, all applied).

**Multi-tenant ABAC.** `organizations` + `memberships` (admin | landlord | tenant | auditor, `property_ids`
attribute). Every business table has `org_id`, stamped by trigger and immutable; RLS is forced and default-deny.
Landlords see only properties they own or are assigned; tenants only their own lease, charges and tickets.
Hosts who list without an organization get their own. Tests: `supabase/tests/run.sh` (29 checks incl. cross-tenant denial).

**SRG hardening (in the database).** No PUBLIC execute, pinned `search_path`, column-level grants, per-role
statement/idle timeouts, check constraints on all free text, append-only `audit_log` (row triggers, assistant
access, denied access, Supabase Auth events every minute, failed sign-ins), pgAudit, Vault-held keys, pgcrypto
field encryption (emergency contact, verification JSON, applicant checks), Plaid tokens sealed + in Vault, daily
retention job, read-only `auditor` role and `audit_reader` DB role. Mapping: `docs/DATABASE_SRG_COMPLIANCE.md`.

**Auth.** Supabase Auth (password, magic link, reset, email change) with `middleware.js` session refresh and
protected routes. `ADMIN_EMAILS` (server-only) bootstraps the first admin after email confirmation.

**Payments.** Stripe embedded Checkout, card + ACH (`us_bank_account`), amounts computed on the server from the
charge balance; `/api/stripe/webhook` (signature-verified, idempotent) records settlements and failures.

**Plaid.** Server routes for link tokens, token exchange, Identity / Identity Verification and income; results
are stored server-side and copied onto applications by the server (browser values are ignored).

**Assistant.** ElevenLabs agent `agent_0501m8nffy4pec6bfr2rwapgmchb`; API key server-only; signed-in users only;
voice over WebRTC with mic prompt, listening/speaking state, mute/end and text fallback; tools query as the user.

**Webhooks.** Database webhooks (pg_net, HMAC) to `/api/webhooks/supabase`; inert until the Vault secrets are set.

**Legal.** Draft `/terms` and `/privacy` (needs legal review; placeholders for entity, address, contact, governing law, dates).

### 2026-11-29: Production-readiness pass and dashboard update

Branch `production-readiness-dashboards`.

#### 1. Security: dependency upgrades (npm audit)
- **Change:** Next.js `~14.2.4` → `~15.5.29` (15.5 backport line). React/React DOM 18 → 19. `react-spinners` 0.14 → 0.17, because 0.14 does not support React 19. `react-toastify` 10 → 11. `@types/react` → 19. PostCSS forced to `^8.5.34` everywhere through `overrides`, because Next ships its own copy, 8.4.31, which is vulnerable.
- **Files:** `package.json`, `package-lock.json`. The lockfile is now committed: `.gitignore` used to exclude it.
- **Why:** `npm audit` reported **1 critical and 1 high** finding. The critical one was Next.js ≤15.5.27: unauthenticated RCE in the Image Optimization API, plus about 25 other advisories for DoS, SSRF, cache poisoning and XSS. The high one was PostCSS ≤8.5.22. The first fixed release is 15.5.29, and 14.2.x got no fixes.
- **Breaking changes handled:**
  - Route `params` and `searchParams` are now Promises and are awaited in `app/properties/page.jsx`, `app/properties/search-results/page.jsx`, `app/properties/[id]/page.jsx` and `app/properties/[id]/edit/page.jsx`.
  - React 19 renamed `useFormState` to `useActionState`, so `components/PropertyContactForm.jsx` was updated.
- **Verification:** `npm audit` reports **0 vulnerabilities**, and `npm run build` succeeds.

#### 2. Linting
- **Change:** `next lint` used to prompt interactively because no ESLint config existed. It is replaced by ESLint 9 with a flat config (`eslint.config.mjs`, extending `next/core-web-vitals`). `npm run lint` now runs `eslint .`, and the new `npm run check` runs lint and then the build.
- **Files:** `eslint.config.mjs`, `package.json`.
- **Fix found by lint:** `components/PropertyMap.jsx` had an effect with stale dependencies, no cancellation and no handling for missing keys. It was rewritten: it re-geocodes when the address changes, ignores results after unmount, and shows "map not available" when the Mapbox or Google key is missing instead of calling the APIs with `undefined`.
- **Verification:** `npm run lint` reports 0 errors and 0 warnings.

#### 3. Dashboards: real data only, onboarding, states, access and accessibility
- **Demo data is now opt-in.** Before this change, every browser was seeded with made-up tenants, leases, payments, maintenance tickets, CRM leads, messages and the upstream sample listings, and the dashboards showed those numbers as if they were real.
  - In production builds the browser database now starts **empty**.
  - Demo data loads only in `next dev`, or when `NEXT_PUBLIC_DEMO_DATA=true` is set.
  - Demo data and live data use separate IndexedDB databases (`property-rental-sql` and `timeless-carat-live`), so they never mix.
  - When demo data is on, a "Demo mode" banner shows on every page.
  - The "Download sample receipt" button, which used fixed fake data, appears only in demo mode.
  - Files: `lib/dev.js`, `lib/db.js` (`createLiveSchema`), `components/DemoBanner.jsx`, `app/layout.jsx`, `components/renter/RenterDashboard.jsx`.
- **Admin bootstrap and team access.**
  - On a live site no account was able to become an administrator. Emails listed in `NEXT_PUBLIC_ADMIN_EMAILS` are now promoted to admin at sign-in (`lib/data.js`).
  - The new **Landlords › Team access** table lets an admin grant or remove admin rights for any account. You cannot demote yourself or remove the last admin (`lib/admin.js` `getUsers` and `setUserRole`, `hooks/use-admin.js`, `components/admin/views/LandlordsView.jsx`).
  - The "Administrators only" screen now says how access is granted, and warns when no admin emails are configured (`components/admin/AdminShell.jsx`).
- **Overview onboarding.** A portfolio with no units used to show $0 everywhere. It now shows a four-step setup guide: property → units → tenants and leases → rent charges (`components/admin/views/OverviewView.jsx`).
- **Error and loading states.**
  - Every dashboard query error now shows a readable message and a **Try again** button that revalidates the data. The old message always blamed the "browser database", even for permission errors (`components/admin/primitives.jsx` `QueryState`, `components/RequireSession.jsx` `DatabaseError`).
  - Loading skeletons and spinners now use `role="status"` and include screen-reader text (`components/Spinner.jsx`).
- **Empty states.** User dashboards (Profile listings, Messages, Saved, Browse, Search results and the home page "Recent") show a friendly panel with a next-step link instead of bare "No … found" text (`components/EmptyState.jsx` and the matching views).
- **Accessibility:**
  - Removed a nested `<main>` landmark in the admin shell.
  - Added a "Skip to content" link and `id="main-content"`.
  - Made the map pin's alt text descriptive.
  - Removed a duplicate `partial` key in the status tones.
- **Compatibility:** replaced `Array.prototype.toSorted` in the renter dashboard, which breaks on Safari before 16.
- **Broken link:** the footer linked to `/terms`, which never existed and returned 404. It was replaced with "Apply to rent" (`components/Footer.jsx`). The owner still needs to supply Terms and Privacy pages; see Open items.
- **Share links:** these were built from `NEXT_PUBLIC_DOMAIN`, which was not documented, so they came out as `undefined/properties/…`. They now use `lib/site.js` (`components/ShareButtons.jsx`).
- **Verification:**
  - **Production build, live mode, headless Chrome:** all 16 dashboard routes rendered with empty states and no page errors after sign-in as an admin email. The routes were `/admin`, `/admin/{landlords,units,rent,leases,tenants,maintenance,applications,crm,properties,vacancies}`, `/renter`, `/profile`, `/messages`, `/properties/saved` and `/apply`. Granting and removing admin was checked.
  - **`next dev`, demo mode:** the overview, rent ledger, landlords, CRM, renter dashboard (as the demo renter) and the property detail page all populated with the banner showing and no errors.
  - Mobile width (390 px) checked on `/admin`.

#### 4. Production configuration
- **Security headers** (`next.config.mjs`) on every route:
  - `X-Frame-Options: DENY`
  - `X-Content-Type-Options: nosniff`
  - `Referrer-Policy: strict-origin-when-cross-origin`
  - HSTS with a 2-year max-age
  - `Permissions-Policy`: camera for the Plaid identity selfie, microphone for the voice concierge, payment for Stripe; everything else denied
  - A full **Content-Security-Policy in Report-Only mode** (see Open items)
  - `poweredByHeader: false` and `reactStrictMode: true`
- **Images:** no remote hosts are allowed (photos are local or `data:` URLs), WebP output, SVG optimization off.
- **Environment validation:** `lib/env.mjs` holds the single list of variables.
  - It runs during `next build` (from `next.config.mjs`) and when the server starts (`instrumentation.js`).
  - A missing key only warns, because every integration is optional.
  - These stop the build or server: malformed keys, Stripe test and live keys mixed together, and any `NEXT_PUBLIC_` variable holding something that looks like a secret.
  - The escape hatch is `SKIP_ENV_VALIDATION=1`.
- **`.env.example`** lists variable names only. `.gitignore` now ignores every `.env*` file except the example.
- **Metadata and SEO:**
  - `metadataBase` comes from `NEXT_PUBLIC_SITE_URL`, falling back to the Vercel URL.
  - Title template, canonical URL, Open Graph and Twitter card tags.
  - Per-page titles, with `noindex` on private pages.
  - New `app/robots.js`, which disallows `/admin`, `/api` and the account pages, and `app/sitemap.js`.
- **Error pages:** `app/error.jsx` now offers a retry and shows a reference digest instead of the raw error text. The new `app/global-error.jsx` covers root-layout crashes. `app/not-found.jsx` got a refresh and is set to `noindex`. `app/loading.jsx` uses the brand spinner.
- **Secrets audit:** scanned the full git history (every branch) for Stripe, Google, Mapbox and JWT tokens, Postgres URLs and private keys. **None were found.** `prod.env` was committed once on 2026-11-22 (commit `96b204b`), but it was empty (0 bytes) and was removed in that same commit. No rotation is needed because of the repository.
- **Verification:**
  - `curl -I` shows every header listed above.
  - `/robots.txt` and `/sitemap.xml` are served.
  - An unknown route returns 404 with the custom page.
  - The env validator was unit-checked with good and bad values.

---

## Required environment variables and services

All are optional at build time. A missing key turns its feature off and is logged. Set them in **Vercel › Project › Settings › Environment Variables**, separately for Production and Preview. **Anything starting with `NEXT_PUBLIC_` is visible to every visitor.**

| Variable | Service | Needed for | Notes |
|---|---|---|---|
| `NEXT_PUBLIC_SITE_URL` | Your domain | Canonical URLs, sitemap, share links | e.g. `https://www.yourdomain.com`. Falls back to the Vercel URL. `NEXT_PUBLIC_DOMAIN` is accepted as a legacy alias. |
| `NEXT_PUBLIC_ADMIN_EMAILS` | This app | Demo mode only (legacy) | Public. Live mode uses server-only `ADMIN_EMAILS`. |
| `NEXT_PUBLIC_DEMO_DATA` | This app | Sample data | Leave unset or `false` in Production. `true` is fine for a demo or preview deployment. |
| `NEXT_PUBLIC_DISABLE_DEV_BYPASS` | This app | Local development only | `true` turns off the automatic demo sign-in in `next dev`. |
| `STRIPE_SECRET_KEY` | Stripe | Card payments and ACH charges | Server-only. Use `sk_live_…` or a restricted `rk_live_…` key in Production. |
| `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | Stripe | Embedded card checkout | `pk_live_…`. Must be the same mode as the secret key. |
| `PLAID_CLIENT_ID` | Plaid | Applicant identity and income checks, lead verification | Server-only. |
| `PLAID_SECRET` | Plaid | Same as above | Server-only. Use the secret that matches `PLAID_ENV`. |
| `PLAID_ENV` | Plaid | Environment | `sandbox` (default) or `production`. Production needs Plaid approval for Auth, Identity Verification and Income. |
| `PLAID_IDV_TEMPLATE_ID` | Plaid | Identity Verification (selfie + ID) | Optional. `idvtmp_…` from the Plaid dashboard. Without it the app uses Plaid Identity (bank-data match). |
| `PLAID_LINK_CUSTOMIZATION` | Plaid | Branded Plaid Link | Optional. Name of a Link customization. |
| `PLAID_AUTH_IDENTITY_MATCH` | Plaid | Bank-account owner name match on applications | Optional. `true` adds the Identity product to the bank Link (extra Plaid cost); otherwise Auth `verification_insights` is used when present. |
| `ESIGN_IP_HASH_SALT` | This app | E-signature evidence | Server-only random string. Salts the hashed signer IP stored with application signatures. |
| `NEXT_PUBLIC_MAPBOX_TOKEN` | Mapbox | Property detail map | Public `pk.…` token. Restrict it to your domain in the Mapbox account. |
| `NEXT_PUBLIC_GOOGLE_GEOCODING_API_KEY` | Google Maps Platform (Geocoding API) | Turning addresses into map pins | Restrict it by HTTP referrer to your domain and to the Geocoding API only. |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase | Live mode (auth, data, photos) | `https://<ref>.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase | Browser auth + Storage uploads | Publishable (`sb_publishable_…`) or legacy anon key. Never the service-role key. |
| `DATABASE_URL` | Supabase | Server data access under RLS | Server-only. Transaction pooler URI (port 6543). |
| `DATABASE_SSL_CA` | Supabase | Verifying the database certificate | Server-only. Paste the CA certificate (Project Settings › Database › SSL). |
| `ADMIN_EMAILS` | This app | First administrator(s) of the primary organization | Server-only, comma-separated. Applied after the email is confirmed. |
| `PRIMARY_ORG_NAME` / `PRIMARY_ORG_SLUG` | This app | Primary organization | Defaults: Timeless Carat Properties / `timeless-carat-properties`. |
| `STRIPE_WEBHOOK_SECRET` | Stripe | Recording settlements (ACH) and failures | `whsec_…`; endpoint `https://<domain>/api/stripe/webhook`, events `checkout.session.*`. |
| `PLAID_TOKEN_ENCRYPTION_KEY` | This app | Keeping linked Plaid Items | 32 random bytes, base64. Without it Items are removed after each check. |
| `ELEVENLABS_API_KEY` / `ELEVENLABS_AGENT_ID` | ElevenLabs | Assistant | Server-only key; agent `agent_0501m8nffy4pec6bfr2rwapgmchb`. |
| `ASSISTANT_TOOL_SECRET` | This app | Assistant tools that read the user's data | ≥ 32 chars. |
| `SUPABASE_WEBHOOK_SECRET` | This app / Supabase | Database webhooks | ≥ 32 chars; same value as Vault `app_webhook_secret`. |
| `RENTCAST_API_KEY` | RentCast | Cached long-term rent estimates for the rent-versus-sell calculator | Server-only. When unset, the user enters rent. |

| `RENTCAST_API_KEY` / `RENTCAST_MONTHLY_LIMIT` | RentCast | Property facts and long-term rent estimates | Server-only. Cached responses are reused. Default monthly cap is 40. |
| `HUD_USER_TOKEN` / `HUD_API_TOKEN` / `HUD_MONTHLY_LIMIT` | HUD User | Fair Market Rents and income limits by ZIP | Server-only Bearer token from huduser.gov. Official name is `HUD_USER_TOKEN`; `HUD_API_TOKEN` is an optional alias. Default monthly cap is 500. |
| `WALKSCORE_API_KEY` / `WALKSCORE_MONTHLY_LIMIT` | Walk Score | Walk, transit and bike scores on listings | Server-only. Default monthly cap is 200. |
| `USPS_CLIENT_ID` / `USPS_CLIENT_SECRET` / `USPS_MONTHLY_LIMIT` | USPS | Address standardization (Addresses API v3) | Server-only OAuth client credentials. Default monthly cap is 200. |
| `CRON_SECRET` | This app / Vercel | Daily lease-renewal scan | ≥ 32 chars. Sent as `Authorization: Bearer` to `/api/cron/lease-renewals`. |
| `SKIP_ENV_VALIDATION` | — | Emergency only | `1` skips the build and startup checks. |

Not configured through env:
- **Vercel Analytics:** enable it in the Vercel dashboard.
- **Supabase dashboard (owner):** enforce MFA, password length + leaked-password check, JWT expiry, SSL enforcement, network restrictions, PITR; see `docs/DATABASE_SRG_COMPLIANCE.md` §7.

---

## Deploying to Vercel

1. **Import the repo.** In Vercel, go to **Add New › Project › Import** `dadsocstl/property-rental-app-nextjs-react`. The framework preset is Next.js, the root directory is `/`, and the build command (`next build`) and install command (`npm ci`, from the committed lockfile) are detected automatically.
2. **Node version.** Under **Settings › General**, choose 20.x or newer. `package.json` `engines` requires `>=20.9.0`.
3. **Environment variables.** Add them from the table above for Production and for Preview, each with its own keys. Use test or sandbox keys for Preview.
4. **First deploy.** Push to `main`, or click Deploy. Check the build log for `[env:build]` lines: warnings list the features that are off, and errors stop the build.
5. **Domain.** Under **Settings › Domains**, add your domain and set `NEXT_PUBLIC_SITE_URL` to match, then redeploy so metadata and the sitemap use it.
6. **Smoke test the production URL:**
   - `/` loads.
   - `/robots.txt` and `/sitemap.xml` are served.
   - Response headers include `X-Frame-Options` and `Content-Security-Policy-Report-Only`.
   - Sign in with an admin email, open `/admin`, and add a property and a unit.
   - Make a test payment in Stripe test mode on Preview before switching to live keys.
7. **Optional:** turn on Vercel Analytics and Speed Insights, and Deployment Protection for Preview.
8. **Rollback.** In Vercel › Deployments, open the previous good deployment and choose **Promote to Production**.

The repo's GitHub "Website" field still points at `property-rental-murex.vercel.app`, which is the upstream project's site, not yours. Update it once your own deployment exists.

---

## Recurring maintenance checklist

**Weekly**
- [ ] Check `npm audit` and fix anything rated high or critical. Log it here.
- [ ] Look over Vercel deployment and function logs for errors, Stripe/Plaid 4xx and 5xx responses, and `[env:server]` warnings.
- [ ] Watch the browser console on Preview for CSP report-only violations.

**Monthly**
- [ ] `npm outdated`. Apply patch and minor updates, then run `npm run check`, smoke test, and add a log entry.
- [ ] Review the Next.js security advisories at https://github.com/vercel/next.js/security. This project is on the **15.5 backport line**, so upgrade to the newest 15.5.x promptly.
- [ ] Review the Stripe and Plaid dashboards for API version deprecation notices.
- [ ] Back up data. Once a server database exists, verify that automated backups ran and test a restore every quarter. Until then, data lives only in each user's browser and cannot be backed up centrally (see Known issues).

**Quarterly**
- [ ] Rotate secrets: `STRIPE_SECRET_KEY` (roll it in the Stripe dashboard), `PLAID_SECRET` (rotate in the Plaid dashboard), and the Mapbox and Google keys if their restrictions changed. Update Vercel, redeploy, revoke the old keys, and log the date. Never paste keys into code, issues or chat.
- [ ] Review who is listed in `NEXT_PUBLIC_ADMIN_EMAILS`, and who holds Vercel, GitHub, Stripe and Plaid access.
- [ ] Plan any major upgrades: Next 16, ESLint 10, Tailwind 4.
- [ ] Re-run a full-history secret scan (for example `gitleaks detect`).

**On any suspected leak:** rotate the key immediately in its provider dashboard, update Vercel, redeploy, and record it here.

---

## Known issues and open items needing the owner

**Resolved in the Supabase pass (kept for history):** per-browser data (now Supabase Postgres), no real auth
(now Supabase Auth), browser-trusted payment amounts (now server-computed + Stripe webhook), unauthenticated
Plaid/Stripe routes (now auth + rate limits), missing Terms/Privacy (drafts added), ElevenLabs key in the browser
(now server-side, signed-in only), unused Supabase/pg dependencies (now used).

**Applications, renter profiles and reviews (owner / counsel, added 2026-11-30)**
- **FCRA / consumer reporting agency risk:** verification results, renter profiles and tenant reviews shared with
  landlords for housing decisions may make the platform a consumer reporting agency. Get legal review, or use a
  licensed tenant-screening provider for screening and keep this as applicant-directed sharing. The adverse action
  notice (`lib/adverse-action.js`) is a template stub with placeholders.
- **Plaid data use:** confirm the tenant-screening use case and required end-user disclosures with Plaid; request
  production access for Auth, Identity Verification and Income. Plaid Auth webhooks are not handled yet (renters
  re-check pending micro-deposits manually).
- **Fair housing:** counsel to review screening criteria, the protected-term list (`private.review_terms`),
  source-of-income rules, assistance-animal handling and the review policy. Tenant reviews are limited to landlords
  with a relationship to the renter (narrower than "any landlord"); widen only deliberately.
- **Document library merge:** add the FK `application_documents.document_id → documents(id)` and a documents policy
  that lets applicants (not org members) upload to their own application.

**Before a public launch (owner)**
1. **Legal review** of `/terms` and `/privacy`; fill in the placeholders (legal entity, address, contact, governing
   law, effective dates) and remove the draft banner.
2. **Deploy and wire the URLs:** set the env vars in Vercel, add the Stripe webhook endpoint, set the Vault webhook
   secrets (`docs/WEBHOOKS.md`), and run `scripts/setup-elevenlabs-tools.mjs` with the deploy URL.
3. **Supabase dashboard:** Auth URL configuration (Site URL + redirect `https://<domain>/auth/callback`), SMTP,
   MFA, password policy, JWT expiry, SSL enforcement, network restrictions, PITR + a restore test.
4. **Live voice check:** after deploy, open the assistant while signed in, allow the microphone, and confirm a
   spoken reply and a tool answer (e.g. "what's my balance").

**Should do**

6. **The CSP is report-only.** Test it on Preview with real Stripe, Plaid and Mapbox keys, fix any violations, then change `Content-Security-Policy-Report-Only` to `Content-Security-Policy` in `next.config.mjs`.
8. **Browser tests:** database policy tests exist (`supabase/tests/run.sh`); there are still no browser tests in CI. Add at least smoke tests (Playwright) for sign-in, the admin overview, adding a property and unit, and the renter dashboard, and run them in CI with `npm run check`.
9. **There is no type checking.** The project is JavaScript (`jsconfig.json`), so typecheck is not applicable. Consider `// @ts-check` or a gradual move to TypeScript.
10. **Demo seed content** (`properties.json` and `lib/db.js` seeds) comes from the upstream tutorial: sample listings and stock photos. It appears only in demo mode. Replace it with real listings or remove it before any public demo.
11. **Next.js 16** is the current major version. 15.5.x still receives security backports, but plan the upgrade: it renames middleware to proxy, makes Turbopack the default, and removes `next lint`, which this repo already stopped using. ESLint 9 is flagged as deprecated by npm, but `eslint-config-next@15` supports only up to 9, so upgrade both together.
13. **The `/renter` page is heavy** (about 474 kB of route JS, which was already the case before this pass). The PDF receipt renderer (`@react-pdf/renderer`) ends up in that page's bundle. Load `ReceiptDocument` only when a receipt is requested so the page gets smaller.
14. **Repository metadata:** the GitHub "Website" field points at the upstream deployment (`property-rental-murex.vercel.app`). The Vercel account has no project for this repo yet.
