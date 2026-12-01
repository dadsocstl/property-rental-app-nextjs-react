# Site assistant (ElevenLabs Agents)

Agent: **Timeless Carat Properties Assistant**, `agent_0501m8nffy4pec6bfr2rwapgmchb` (created 2026-11-29 in
the connected ElevenLabs workspace; "require authentication" is on, so it only accepts server-issued signed
URLs / conversation tokens).

## How it works
- The chat button appears on every page. Signed-out visitors (and previews without an ElevenLabs API key) get a public FAQ assistant and a sign-in prompt. Signed-in users, including the Demo Landlord and Demo Tenant, get the live ElevenLabs agent when `ELEVENLABS_API_KEY` is set. The API key never leaves the server. If `ELEVENLABS_AGENT_ID` is unset, the public fallback `agent_0501m8nffy4pec6bfr2rwapgmchb` is used.
- `POST /api/elevenlabs/session` verifies the Supabase session, rate-limits per user, and returns either a
  signed URL (text, WebSocket) or a conversation token (voice, WebRTC) plus dynamic variables:
  `user_name`, `org_name`, `user_role`, `tool_token`.
- Voice: `@elevenlabs/react` over WebRTC. The panel asks for the microphone (with a hint before the browser
  prompt), shows "Listening… / Assistant is speaking… / Microphone muted", and has Mute and End controls.
  If the mic is blocked or missing it falls back to text.
- Tools: webhooks to `/api/assistant/tools/<name>` with header `Authorization: {{tool_token}}`. The token is a
  1-hour HMAC (ASSISTANT_TOOL_SECRET) bound to the user and organization; the route runs the tool as that user
  under RLS and logs every call (`audit_log`, action ACCESS, table `assistant:<name>`).
  Tools: whoami, my_lease, my_balance, my_tickets, report_maintenance, portfolio_overview, open_work_orders,
  vacancies, list_my_documents, my_project_milestones, explain_my_lease_flags, compare_move_in_costs, explain_all_in_cost,
  estimate_my_net_proceeds, show_my_matches, plus the AI-workflow tools. Re-run `scripts/setup-elevenlabs-tools.mjs` after deploy.

## Setup
1. Vercel env: `ELEVENLABS_API_KEY` (server-only, Agents access), `ELEVENLABS_AGENT_ID=agent_0501m8nffy4pec6bfr2rwapgmchb`,
   `ASSISTANT_TOOL_SECRET` (`openssl rand -base64 32`).
2. After the first deploy, register the tools:
   `ELEVENLABS_API_KEY=... ELEVENLABS_AGENT_ID=agent_0501m8nffy4pec6bfr2rwapgmchb APP_URL=https://<domain> node scripts/setup-elevenlabs-tools.mjs`
3. Optional, in the ElevenLabs dashboard: add your domain to the agent's allowlist, pick a voice, and set
   conversation retention (privacy) to match the Privacy Policy.

CSP: `connect-src` allows `https://*.elevenlabs.io` and `wss://*.elevenlabs.io` (LiveKit at
`livekit.rtc.elevenlabs.io`), `script-src` allows `blob:` for the SDK's audio worklets, `media-src` allows
`blob:`/`data:`; `Permissions-Policy: microphone=(self)`.

## AI workflows (tools, knowledge base, post-call)
See `docs/AI_WORKFLOWS.md`. After the first deploy, also run
`ELEVENLABS_API_KEY=... ELEVENLABS_AGENT_ID=agent_0501m8nffy4pec6bfr2rwapgmchb APP_URL=https://<domain> node scripts/setup-elevenlabs-workflows.mjs`.
It adds the workflow tools (`triage_maintenance`, `still_broken`, `lease_question`, `prescreen`, `tour_slots`,
`book_tour`), uploads the general FAQ (`docs/assistant-kb/general-faq.md`) to the knowledge base, adds data
collection and the `issue_resolved` evaluation, appends workflow rules to the prompt, and creates the HMAC
post-call webhook (`/api/webhooks/elevenlabs`) as this agent's override. Store the printed secret as
`ELEVENLABS_WEBHOOK_SECRET`. Per-tenant lease content is never put in the shared knowledge base.
