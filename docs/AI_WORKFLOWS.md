# AI workflows (in-app engine + ElevenLabs)

Everything runs inside this Next.js app and the Supabase database. There is no n8n, LiteLLM or separate worker.
ElevenLabs is the conversational layer (voice/chat agent, server tools, post-call analysis, optional outbound
calls). A small provider-agnostic module (`lib/ai`) does the structured model calls the workflows need.
Without any AI key the workflows still run on rules and templates.

## Pieces

| Layer | Where | What it does |
| --- | --- | --- |
| Durable engine | `lib/workflows/engine.js`, tables `workflow_runs` / `workflow_steps` | `enqueue` (unique `(workflow, idempotency_key)`), `claim` (`FOR UPDATE SKIP LOCKED`, recovers runs stuck > 10 min), per-step results (a retry resumes after the last finished step), exponential backoff 30 s → 1 h, max 5 attempts, `PermanentError` for no-retry failures. |
| Service account | role `workflow_engine` (`lib/server/pg.js` `withEngine`) | NOLOGIN, **no BYPASSRLS**, statement timeout 15–20 s. Own RLS policy on the 12 AI tables; read-only policies on the business tables it needs; column-limited `UPDATE` on `work_orders` (priority, status, vendor, schedule); inserts on events / notifications / CRM. No `DELETE` anywhere. |
| Triggers | `app/api/webhooks/supabase` (DB webhooks), `app/api/automation/cron` (pg_cron every 5 min + Vercel cron), ElevenLabs tools and post-call webhook, Twilio inbound SMS, app routes | All converge on idempotency keys (`wo:<id>`, `charge:<id>:day:<n>`, `payment:<id>`, `review:<id>`...), so a retry or a second trigger is a no-op. |
| Model calls | `lib/ai/provider.js`, `lib/ai/schema.js` | `generateJson` with strict JSON-schema validation; invalid output is retried with the validation errors (2 retries), then the workflow falls back to rules/templates. `AI_PROVIDER=openai` (any OpenAI-compatible API) \| `anthropic` \| `none`. Every call is logged to `ai_runs` with a SHA-256 of the input (prompts are never stored), model, attempts, latency, tokens, cost estimate and validated output. |
| Safety override | `lib/ai/safety.js` | Deterministic patterns for gas, carbon monoxide, fire/smoke, sparking/burning electrical, flooding/burst pipes. A hit always wins over the model: urgency `emergency`, no DIY, and the first instruction is "get to safety, call 911 (or the gas utility)". Checked on the request text **and** the model's own summary. |

## Workflows

| Workflow | Trigger | Steps |
| --- | --- | --- |
| `maintenance_triage` | `work_orders` INSERT webhook; photo intake (`/api/automation/maintenance`); agent tool `triage_maintenance`; SMS; post-call | context (parameterized SQL) → safety → classify (vision model when photos are attached, warranties included) → route: **emergency** = priority urgent, tenant told to call 911 first (in-app + SMS), managers alerted (in-app, alert email/SMS, Teams, optional ElevenLabs voice call), first on-call contractor (`contractors.on_call` when present, else `vendors.on_call`) texted; **DIY** (confidence ≥ 0.7) = safe steps + "still broken?" (`still_broken` tool → technician); **routine** = acknowledgment with response window; confidence < 0.6 → review queue. |
| `rent_collection` | daily at 9:00 AM in each org's time zone (`automation_settings.timezone`, default America/Chicago) | Ledger query (excludes charges with a pending payment) → one `rent_reminder` per charge per stage day. |
| `rent_reminder` | from `rent_collection` | Re-check balance → draft (model, checked by `checkDraft`; template fallback) → deliver. Days 1/3 friendly; days 5/10 formal notice. **Formal notices wait in the review queue for landlord approval** unless `automation_settings.formal_notice_auto_send` is on. The late fee is taken only from `leases.late_fee_cents`; drafts that mention any other amount, threats, credit reporting or eviction are rejected. |
| `payment_received` | `payments` INSERT webhook | Supersedes pending notices, cancels held messages and queued reminders for that charge. |
| `applicant_prescreen` | `/prescreen` page, agent tool `prescreen` | Five allowed answers only (move-in date, income, housing assistance, pets, occupants; any other key is refused) → published criteria (`screening_criteria`) → result + reasons logged in `prescreens` → CRM lead/activity → tour slots (`showings`) or alternative homes. |
| `document_ingest` | `/api/automation/ingest` (managers) | PDF/DOCX/TXT text extraction in memory → section-aware chunks → embeddings → `document_chunks` (lease-scoped or property/org-wide). Files are not stored by this route. |
| `post_call` | ElevenLabs post-call webhook | Resolves the tenant from the conversation's `tool_token`; files a ticket if the call was about maintenance and none was filed; frustrated or unresolved calls go to the review queue. |
| `sms_inbound` | Twilio webhook | STOP/START/HELP handled first (consent table); other texts from a known tenant open a ticket via triage. |
| `review_send` | Approve in the Automation page | Sends the landlord-approved (optionally edited) text, logs it, marks the item `sent`. |

Lease Q&A (`lease_question` tool) runs **as the signed-in tenant**: embed → `match_document_chunks()` (SECURITY
INVOKER, so RLS limits it to the tenant's own lease plus their property/org rules) → cited answer, or escalation
to the review queue (`faq_escalation`) when nothing relevant is found, confidence is low, or the caller is upset.

## Messaging rules (`lib/workflows/notify.js`)

- Every message is logged in `communications` (address masked, decision recorded).
- SMS and automated voice to tenants/applicants/leads need recorded consent (`contact_consents`, set on the
  "My rent" page with the consent text in `lib/workflows/consent-text.js`). `STOP` always wins, even for
  emergencies; `START` / `HELP` are handled. Staff alert numbers and on-call contractors are business contacts.
- Quiet hours (default 9 PM–8 AM local): non-urgent SMS/voice are held and released by the 5-minute tick.
  Safety messages bypass quiet hours.
- Tone: factual, respectful, no threats (FDCPA-style even though a landlord collecting its own rent is usually
  not a "debt collector"); always a pay link and an offer to talk.
- Email: Resend (`RESEND_API_KEY`, `EMAIL_FROM` on a verified domain). SMTP is not wired in (it would need a
  `nodemailer` transport in `sendEmail`). SMS: Twilio (register A2P 10DLC before sending to US numbers).
  Teams: a channel Workflows webhook. Without credentials the message is logged as `not_configured`.

## Fair Housing and screening

The prescreen never asks about race, color, religion, sex, national origin, familial status, disability, age,
source of income or any other protected class; the API rejects extra fields and the agent tool description
forbids the questions. All lawful income counts, including vouchers: with `count_all_lawful_income` (default on)
the income test uses the tenant's portion of the rent after housing assistance, which is what
source-of-income laws in many states and cities expect. Check whether each property's state, city or county
prohibits source-of-income discrimination (and how it treats income minimums) with counsel before turning the
flag off. Occupancy is `bedrooms × per-bedroom + extra`
(HUD "two per bedroom plus" guidance). Assistance animals are not pets. Every decision and reason is stored in
`prescreens`. The prescreen is not a consumer report; a full application (Plaid identity/income) still follows,
and any adverse action based on a consumer report needs the FCRA notice.

## ElevenLabs

- Agent `agent_0501m8nffy4pec6bfr2rwapgmchb` gets six more server tools (`triage_maintenance`, `still_broken`,
  `lease_question`, `prescreen`, `tour_slots`, `book_tour`). They go through the existing
  `/api/assistant/tools/<name>` route, so they run as the signed-in user under RLS and are audited.
- Knowledge base: only `docs/assistant-kb/general-faq.md` (organization-neutral). Lease answers come from
  pgvector through `lease_question`, never from the shared KB.
- Post-call analysis: data collection `intent, category, urgency, diy_fixable, summary, frustrated,
  ticket_created` and evaluation `issue_resolved`; the HMAC-signed webhook (`ElevenLabs-Signature: t=..,v0=..`,
  30-minute window) is verified in `/api/webhooks/elevenlabs`. Only the caller's own lines are kept.
- Optional outbound emergency call to the manager: `ELEVENLABS_OUTBOUND_ENABLED=true`,
  `ELEVENLABS_PHONE_NUMBER_ID`, `ELEVENLABS_ALERT_AGENT_ID`, plus `voice_alerts_enabled` in the org settings.
- Setup after deploy: `ELEVENLABS_API_KEY=... ELEVENLABS_AGENT_ID=agent_... APP_URL=https://<domain> node scripts/setup-elevenlabs-workflows.mjs`
  (add `--dry-run` first). It prints the post-call webhook secret once; store it as `ELEVENLABS_WEBHOOK_SECRET`.

## Screens

- **Admin → Automation** (`/admin/automation`): status and channel readiness, review queue (edit, approve and
  send, reject), recent runs, AI runs, messages, tours (add slots), knowledge ingest, settings (admins).
- **My rent** (`/renter`): work tickets accept up to three photos; contact preferences (SMS/voice consent,
  reminder emails).
- **Check availability & book a tour** (`/prescreen?property=<id>&unit=<id>`).

## Configuration checklist

1. `supabase/migrations/20261130064914_ai_workflows.sql` (pgvector, role, tables, cron jobs) is applied to the
   live project (version `20261130064914`); apply it on any other environment.
2. Database webhooks (`docs/WEBHOOKS.md`): the same Vault secrets drive the 5-minute automation tick
   (`/api/automation/cron`).
3. Vercel env (see `.env.example`): `AI_*`, `CRON_SECRET`, `RESEND_API_KEY` + `EMAIL_FROM`, `TWILIO_*`,
   `TEAMS_WEBHOOK_URL`, `ELEVENLABS_WEBHOOK_SECRET`, optional `ELEVENLABS_OUTBOUND_*`.
4. Twilio: Messaging webhook → `https://<domain>/api/webhooks/twilio` (POST); set `TWILIO_WEBHOOK_URL` to the
   exact same URL.
5. Run `scripts/setup-elevenlabs-workflows.mjs`.
6. In the Automation page: alert email/phone, gas utility number, quiet hours, formal-notice approval.
7. Mark on-call vendors/contractors (`on_call`, `on_call_rank`) and publish `screening_criteria` per property.

Optional: a CRM such as Twenty can be fed from `crm_leads` / `communications` later; it is not required.

## Tests

- `npm run test:unit`: schema validation, Supabase/ElevenLabs/Twilio signatures, safety override examples,
  consent/quiet hours, rent draft checks, prescreen rules, chunking.
- `supabase/tests/run.sh`: the existing RLS suite plus `ai-workflows-rls.test.mjs` (RLS on all 12 tables,
  workflow_engine limits, tenant retrieval scope, review-field protection, consent, cross-org refusals, and
  end-to-end gas-ticket, rent-notice and approval runs).
