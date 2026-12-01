# Rental applications, renter profiles and two-way reviews

Branch `applications-reviews` (2026-11-30, America/Chicago). Migration
`supabase/migrations/20261130064648_applications_profiles_reviews.sql`. Tests: `supabase/tests/apps-reviews.test.mjs`
(run by `supabase/tests/run.sh` after `rls.test.mjs`).

## 1. Applications

**Flow (renter):** listing → Apply → pick unit + name → draft → 9 steps → sign → submit (`/apply`, `/applications`,
`/applications/[id]`).

| Step | Stored in | Notes |
| --- | --- | --- |
| 1 About you | `first_name`, `last_name`, `email`, `phone`, `desired_move_in`, `notes`, `details.personal` | No SSN or date of birth is collected. |
| 2 Rental history | `details.rentalHistory[]` (≤5) | street, city, state, from/to (YYYY-MM), rent, landlord name/phone, reason |
| 3 Work & income | `employer`, `monthly_income_cents`, `details.employment` | other income source is free text ("any lawful source") |
| 4 Co-applicants & occupants | `details.coApplicants[]` (≤3), `details.occupants[]` (≤8, **names only**) | no ages/relationships (familial status) |
| 5 Pets & vehicles | `details.pets[]`, `details.vehicles[]` | assistance animals are explicitly not pets |
| 6 References | `details.references[]` (≤4) | relationship from a fixed list |
| 7 Documents | `application_documents` | `document_id uuid` (nullable, **no FK yet**) for the document library |
| 8 Identity & bank | `idv_*`, `income_*`, `bank_*`, `bank_accounts` | written **only by the server** |
| 9 Sign & submit | `consent_screening_at`, `esign_name`, `esign_at`, `esign_ip_hash`, `share_profile`, `submitted_at` | signature must contain first + last name |

`details` is encrypted at rest (`private.encrypt_pii_fields`, pgcrypto/Vault key) and decrypted by the app server only
for rows RLS returned. Drafts idle for 90 days are purged (`private.purge_stale_drafts`, pg_cron
`purge-stale-application-drafts`).

**Statuses.** Stored codes are unchanged for compatibility; labels: `draft` Draft · `new` Submitted · `screening` Under
review · `approved` Approved · `declined` Denied · `withdrawn` Withdrawn.

**Database rules** (`private.protect_application_fields`):
- Applicant inserts are always `draft`; verification/decision columns are blanked; the unit must be open and the
  applicant must not already have an open application for it.
- On a draft the applicant may change only their answer columns; `draft → new` requires `idv_status` verified/review,
  consent and e-signature, and an open unit; `submitted_at` is stamped by the database.
- After submission the applicant can only withdraw (from new/screening) or toggle `share_profile`.
- Management cannot see, create or edit drafts, and cannot change what an online applicant signed (answers, contact,
  income, unit). Declines with a screening reason set `adverse_action_required`.
- The CRM lead moves to "applied" on submission (not on draft creation); webhooks skip drafts.

**Decision reasons:** income · rental_history · identity · screening_report (these require an FCRA adverse action
notice) · incomplete · unit_unavailable · other (note required). Template stub: `lib/adverse-action.js` (placeholders
`[[…]]`; "Mark as sent" stays disabled until all are filled). **Legal review required before use.**

## 2. Plaid

| Check | Route | Plaid product | What is kept |
| --- | --- | --- | --- |
| Identity | `/api/plaid/applicant/link-token`, `/complete` (`step: identity`) | Identity Verification (or Identity fallback) | status, step results, name match, verification id, completed at |
| Income (optional) | same, `step: income` | Income (bank) | verified monthly total + sources |
| Bank | `/api/plaid/applicant/bank` (`link`, `exchange`, `refresh`, `remove`) | Auth (`products: ['auth']`, plus `identity` when `PLAID_AUTH_IDENTITY_MATCH=true`) | institution, account name/subtype, mask (last 2–4), status, method, name match |

- With `applicationId`, the name/email Plaid checks come from the **saved draft**, not the browser, and IDV sessions
  are accepted only for the caller's own `client_user_id` (and template).
- `public_token` exchange and `/auth/get` run on the server. Account/routing numbers are only checked for presence
  (`lib/bank-verification.js`) and are never returned, stored or logged. The access token is sealed
  (`PLAID_TOKEN_ENCRYPTION_KEY`) and kept in Vault via `keepOrRemoveItem`; without a key the Item is removed at Plaid.
- Status mapping: `null` (Instant Auth, numbers present) → verified; automatically/manually_verified, database_matched,
  database_insights_pass → verified; pending_automatic/manual_verification, unsent, database_insights_pass_with_caution
  → pending; verification_expired → expired; anything else → failed.
- `PLAID_ENV=sandbox` (default) uses Plaid Sandbox (e.g. First Platypus Bank, `user_good`/`pass_good`).
- **Stripe processor token: not created.** Rent ACH uses Stripe Checkout (`us_bank_account`) with no saved customers or
  autopay, so there is nothing to attach a processor token to. `bank_accounts.stripe_bank_ref` (server-only column) is
  reserved for when autopay exists (`/processor/stripe/bank_account_token/create`).
- Follow-ups: Plaid webhooks (`AUTOMATICALLY_VERIFIED`, `VERIFICATION_EXPIRED`) are not handled; the renter re-checks
  with `step: refresh`.

## 3. Renter profiles

Computed by `private.renter_profile(renter, application)` (SECURITY DEFINER, audited as `ACCESS renter_profile`) in live
mode and by `lib/core/renter-profile.js` in demo mode.

Fields: display name (first name + last initial), headline/about (renter-written, screened), member since, identity
verified/in review (last 12 months), bank verified, income-to-rent (verified income preferred, one decimal), income
verified, rental history (**city, state, from, to only**), tenancy on the platform (leases, months), payments
(charges due, paid in full within due date + 5 days), reference relationship types, review summary.

Never included: SSN, DOB, bank numbers, ID documents, contact details, street addresses, landlord names/phones,
occupants, pets, or anything about protected characteristics.

**Who can view (`private.can_view_renter`)**: the renter; an admin/landlord who manages (owner, assigned, or org admin)
a property the renter **submitted** an application to **with `share_profile` on** and visibility `applications`; an
admin/landlord who manages a property the renter **rents or rented**. No search, no listing of renters. Non-self views
use only applications shared with that viewer's properties.

Renter controls (`renter_profiles`): visibility (`applications` | `landlords_only`), show income ratio / rental
history / references, per-application share toggle, and "What landlords see" preview (the same function).

## 4. Reviews

- **Eligibility** (`private.reviewable_leases`): a lease linked to the tenant's account that is `ended`, or `active`
  for ≥ `private.review_min_lease_days()` (60). Landlord side: caller manages the property; tenant side: caller is the
  tenant and the subject is the property owner. One review per reviewer, lease and direction.
- **Ratings:** tenant reviews: payment timeliness, property care, lease compliance, communication. Landlord reviews:
  responsiveness, maintenance, fairness, communication. Optional text ≤ 2000.
- **Screening:** `private.check_text` (DB) and `lib/review-screen.js` (UI) reject profanity/slurs and protected-class
  terms (race, color, religion, national origin, sex, familial status, disability, source of income, age, sexual
  orientation, gender identity…); ambiguous terms (e.g. "kids") are flagged for the moderator.
- **Moderation:** all new/edited reviews and responses are `pending` until a platform moderator
  (`platform_moderators`; live: added on first use for confirmed `ADMIN_EMAILS`) publishes, rejects or removes them.
  Moderators can change only status and note, never content.
- **Responses and disputes:** the subject may post one public response and open one dispute at a time (reasons:
  inaccurate, not my tenancy, identity mix-up, discriminatory, retaliatory, other; decide-by date = +30 days). A
  moderator who is a party cannot decide it. Upheld → review `removed`.
- **Audit:** row triggers on reviews, responses, disputes, profiles, bank accounts and documents; webhooks notify
  moderators of new reviews/disputes and the reviewer of disputes.

| Who | Tenant reviews (about renters) | Landlord reviews (about owners) |
| --- | --- | --- |
| Author | own, any status | own, any status |
| Subject | published, about them | published, about them |
| Landlord/admin role | published, **only** for renters they may view (`can_view_renter`) | none (except about themselves) |
| Renter role (tenant membership or a submitted application) | none (except about themselves) | published |
| Moderator | all | all |
| Anyone else | none | none |

Note: the brief said tenant reviews are viewable by "other landlords"; this build narrows that to landlords with a
relationship to the renter (applicant who shared their profile, or current/past tenant) so landlords cannot browse
renters. Widen the `reviews: landlords read tenant reviews` policy if the owner wants any landlord to read them.

## 5. Demo mode

`lib/sqlite-apps.js` (SCHEMA_VERSION 12) adds the tables and `is_sample` data: three sample applicants (Avery, Jordan,
Casey) with drafts-free submitted applications, sample bank rows (mask 0000), profiles, a past sample tenancy with a
published tenant review and response, a landlord review by the demo renter (Riley), a disputed review about Riley and
`seed-host-1` as moderator. Step 8 offers "Use sample verification" in demo mode only.

## 6. Compliance flags (owner / counsel)

1. **FCRA / consumer reporting agency risk.** Sharing verification results, renter profiles and tenant reviews with
   landlords for housing decisions may make the platform a CRA (or its output "consumer reports"). Get legal review
   before launch, or route screening through a licensed tenant-screening provider and keep this data as
   applicant-directed sharing. Adverse action template is a stub.
2. **Plaid data use.** Confirm the use case with Plaid (Auth + IDV + Income for tenant screening), the end-user
   disclosures required by the Plaid agreement, and production access for each product.
3. **Fair housing.** No protected-class fields are collected (occupants are names only; no age/DOB); text is screened;
   decisions record a reason category; income bar copy accepts any lawful source. Still needs counsel review of
   screening criteria, source-of-income laws (state/city), reasonable-accommodation handling (assistance animals) and
   the review policy.
4. **State tenant-screening and review laws** (fees, notice, disclosure, retaliation) are not handled.
