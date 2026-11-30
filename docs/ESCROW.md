# Contractor escrow: milestone payments for renovations, turnovers and repairs

Landlords fund a project, contractors get paid in stages as the work is proven, and nobody has to trust the other side's word about money. Everything is in the landlord dashboard (`/admin/escrow`); contractors, subs and inspectors use the contractor portal (`/contractor`).

> **Licensing.** Holding a third party's money for later release is regulated (escrow agent and money transmitter licensing, which differs by state). The app keeps the ledger and the approval workflow. Money movement must go through a licensed partner, or through Stripe Connect configured so that Stripe and its banks hold the funds, after legal review. Until then leave `ESCROW_STRIPE_ENABLED` unset: the flow then runs on the ledger only and **no money moves**. The UI shows this as a footnote (`components/escrow/EscrowDisclosure.jsx`).

## Who is involved

| Party | Membership role | Project role | Can |
|---|---|---|---|
| Owner / property manager | `admin`, `landlord` (managed properties only) | | Create projects, fund, approve or send back, dispute, release, approve change orders, release retainage |
| General contractor | `contractor` | `gc` | See the whole project, submit milestones with evidence, add lien waivers, propose change orders, set pass-through splits to its subs |
| Subcontractor | `subcontractor` | `sub` | See only the milestones it has a split on, submit evidence for them, add its own lien waivers |
| Inspector | `inspector` | `inspector` | See the project, sign off inspection milestones (evidence of kind `inspection`); never moves money |
| Tenant | `tenant` | | Nothing in escrow (contract files are hidden from tenants even when filed on their property) |

Contractors are invited by email (`contractors`), and get linked to their account when they sign in with that email (`private.link_contractor_accounts`). Compliance tracked per contractor: license number and state, insurance certificate expiry (COI), W-9 status, Stripe payouts.

## Money model

Amounts are integer cents. The browser never sends an amount that moves money: the server recomputes every amount from the database (`lib/core/escrow.js`: `fundingQuote`, `releasePlan`, `planRetainageRelease`).

Append-only double-entry ledger (`escrow_ledger`; UPDATE/DELETE/TRUNCATE are rejected by triggers, and a guard rejects overdrawing an account or paying more than a milestone is worth):

| Account | Meaning |
|---|---|
| `owner_funding` | Money the owner has put in |
| `escrow_clearing` | Received, not yet settled (ACH takes days) |
| `escrow_held` | Held for unreleased milestones |
| `retainage_held` | Withheld from each release until final completion (default 10 %, per project or per milestone) |
| `contractor_payout` | Paid to a contractor or sub |

## Flow

1. **Project.** Landlord picks a property (and unit), the GC, contract value, retainage, and funding mode: `per_milestone` (fund ahead of each stage) or `full` (fund the whole contract up front). The standard schedule is 10 / 30 / 20 / 30 / 10 % (mobilization, rough-in, inspection passed, substantial completion, punch list / final), with photo or inspection evidence required where it makes sense. Milestones must add up to the contract before the project can be activated.
2. **Fund.** Stripe Checkout (ACH bank debit; card allowed only up to `ESCROW_CARD_LIMIT_CENTS`, default $5,000) or a recorded manual deposit (wire / check, with reference). Entries: `owner_funding → escrow_clearing → escrow_held`.
3. **Submit.** The GC (or a sub, for its milestone) submits with a note and evidence: photos, inspection report, invoice. Evidence files are `documents` rows (document library), linked by `milestone_evidence.document_id`.
4. **Conditional lien waiver.** Before a release, each payee for that milestone needs a *conditional* waiver on file (it takes effect only when payment clears).
5. **Approve or send back.** The landlord approves, or rejects with a note (the contractor resubmits). An inspector's sign-off is required on inspection milestones.
6. **Dispute.** Either side can open a dispute on a milestone. A dispute puts the milestone on hold: no release until it is resolved (approve / send back / withdraw), with a message thread kept for the record.
7. **Release with splits.** The release pays the milestone amount less retainage. Pass-through splits go straight to the named subs, the rest to the GC. Entries: `escrow_held → contractor_payout` per payee, and `escrow_held → retainage_held` for the retained part.
8. **Unconditional lien waiver.** After payment, each payee files an *unconditional* waiver. Missing ones are flagged on the project and on the overview's compliance panel.
9. **Change orders.** The GC proposes scope plus amount (positive or negative); only the landlord can approve. An approved change order adds or changes a milestone and the contract value, and needs funding like any other.
10. **Retainage at final completion.** When every milestone is released, the landlord releases retainage (`retainage_held → contractor_payout`) after the final unconditional waivers; the project moves to `completed`.
11. **Refund.** Unreleased held funds can be returned to the owner (cancelled scope), never funds already paid out.

Everything above is in `audit_log` (row triggers on every escrow table), and the landlord sees the ledger on the project page.

## Stripe Connect pattern (code only; nothing was created in Stripe)

* Contractors onboard as **Express** connected accounts with only the `transfers` capability. The platform pays Stripe fees and carries negative-balance liability.
* **Separate charges and transfers.** The owner pays the platform (Checkout → PaymentIntent with `transfer_group = escrow_project_<id>`). On release the server creates one **Transfer** per payee to its connected account, in the same transfer group. Releases are only allowed against settled (`escrow_held`) funds, so a transfer never outruns an ACH debit. Destination charges cannot hold funds for a later release, which is why this pattern is used.
* **Idempotency.** Each transfer uses the key `release-<milestone>-<contractor>` (and `retainage-<project>-<contractor>`), so a retried release reuses the same transfer. The webhook (`/api/stripe/webhook`, `lib/server/escrow-stripe.js`) dedupes events in `private.stripe_events`, posts funding from `payment_intent.processing` (clearing) and `payment_intent.succeeded` (held), reverses it on `payment_intent.payment_failed`, reversals from `transfer.reversed`, and payout readiness from `account.updated`. It posts the amounts Stripe reports, never ones from the client.
* Webhook secrets: `STRIPE_WEBHOOK_SECRET` (platform endpoint) and `STRIPE_CONNECT_WEBHOOK_SECRET` (Connect endpoint for `account.updated`).
* The connected Stripe account (`acct_1RIjRtBN8QvKp5A8`) is in **live mode**, so no Connect accounts, products, webhooks or test objects were created. To try it: use a Stripe **test** key, enable Connect (Express) in the Dashboard, add both webhook endpoints, then set `ESCROW_STRIPE_ENABLED=true`.

## Access control (ABAC / SRG)

Same patterns as the rest of the schema (`docs/DATABASE_SRG_COMPLIANCE.md`): forced RLS on every table; `security definer` helpers with a pinned `search_path` called as `(select …)`; org stamping triggers; `audit_row` on every table; and invoker "protect" triggers so a client statement cannot approve, release or change payouts (only the server's elevated path can, after its own checks). Contractor scope is computed from `project_members` and `milestone_splits` (`my_gc_project_ids`, `my_milestone_ids`). The contractor directory and other people's profiles are hidden from contractor roles.

Tests: `supabase/tests/escrow.test.mjs` (10 checks: ABAC, flows, ledger invariants, audit, document library) and `supabase/tests/sample-data.test.mjs`, run by `supabase/tests/run.sh`.

## Sample data

Live: `supabase/seed.sql` calls `private.seed_sample_data()`. This creates the organization "Timeless Carat Properties (Sample)" with two properties at 100 / 200 Sample St, St. Louis, MO, and three escrow projects: a kitchen turnover with M1 released and M2 awaiting review; a roof replacement fully funded with a disputed milestone and a change order; and a draft paint job. The demo logins are `sample.*@example.com`, flagged `app_metadata.demo`. `select private.purge_sample_data();` removes all of it, including the sample ledger rows (the only exception to the append-only rule, and limited to `is_sample` organizations). Demo mode (in-browser SQLite, schema v13) ships the same three projects.
