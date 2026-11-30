# Maintenance Log: Timeless Carat Properties

Operational record for this repository (fork of `elvan/property-rental-app-nextjs-react`).
Dates are America/Chicago. Newest entries first. Add an entry for every dependency upgrade, config change,
secret rotation, incident or deploy-affecting change.

---

## Change log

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
| `NEXT_PUBLIC_ADMIN_EMAILS` | This app | First administrator(s) | Comma-separated. Sign in with one of these emails to get admin. This value is public. |
| `NEXT_PUBLIC_DEMO_DATA` | This app | Sample data | Leave unset or `false` in Production. `true` is fine for a demo or preview deployment. |
| `NEXT_PUBLIC_DISABLE_DEV_BYPASS` | This app | Local development only | `true` turns off the automatic demo sign-in in `next dev`. |
| `STRIPE_SECRET_KEY` | Stripe | Card payments and ACH charges | Server-only. Use `sk_live_…` or a restricted `rk_live_…` key in Production. |
| `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | Stripe | Embedded card checkout | `pk_live_…`. Must be the same mode as the secret key. |
| `PLAID_CLIENT_ID` | Plaid | Bank (ACH) payments, applicant identity and income checks | Server-only. |
| `PLAID_SECRET` | Plaid | Same as above | Server-only. Use the secret that matches `PLAID_ENV`. |
| `PLAID_ENV` | Plaid | Environment | `sandbox` (default) or `production`. Production needs Plaid approval for Auth, Identity Verification and Income. |
| `PLAID_IDV_TEMPLATE_ID` | Plaid | Identity Verification (selfie + ID) | Optional. `idvtmp_…` from the Plaid dashboard. Without it the app uses Plaid Identity (bank-data match). |
| `PLAID_LINK_CUSTOMIZATION` | Plaid | Branded Plaid Link | Optional. Name of a Link customization. |
| `NEXT_PUBLIC_MAPBOX_TOKEN` | Mapbox | Property detail map | Public `pk.…` token. Restrict it to your domain in the Mapbox account. |
| `NEXT_PUBLIC_GOOGLE_GEOCODING_API_KEY` | Google Maps Platform (Geocoding API) | Turning addresses into map pins | Restrict it by HTTP referrer to your domain and to the Geocoding API only. |
| `SKIP_ENV_VALIDATION` | — | Emergency only | `1` skips the build and startup checks. |

Not configured through env:
- **ElevenLabs concierge:** visitors paste their own API key into the chat widget, and it is kept in `sessionStorage`.
- **Vercel Analytics:** enable it in the Vercel dashboard.
- **Database:** there is none yet; data is in the visitor's browser. See Known issues.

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

**Blocking a real public launch**
1. **Data is stored per browser.** The app uses SQLite (`sql.js`) saved to IndexedDB in each visitor's browser. Listings, tenants, leases, payments, messages and applications are **not shared** between users or devices:
   - a renter cannot see a lease that a landlord created in another browser
   - nothing is backed up centrally
   - clearing site data erases it

   A shared server database is needed (Postgres or Supabase; `@supabase/supabase-js`, `@supabase/ssr` and `pg` are already installed but unused), along with moving `lib/*.js` queries to server routes. **Owner input:** pick the database provider and provide the project and credentials.
2. **There is no real authentication.** Sign-in is name + email with no password or email verification, checked only inside the browser. Anyone can type any email, including an admin email, into their own browser. That gives them admin over their *own* local copy only, not anyone else's data, but it is not access control. This needs a real auth provider (Supabase Auth, Auth.js or Clerk) together with item 1.
3. **Payment amounts are trusted from the browser.**
   - `/api/stripe/checkout` and `/api/plaid/pay` charge whatever amount and charge ID the client sends, because the server has no ledger to check against.
   - There is no Stripe webhook, so a payment is recorded only by the browser that made it.
   - This needs a server-side ledger and a `checkout.session.completed` / `payment_intent.succeeded` webhook with a `STRIPE_WEBHOOK_SECRET`.
4. **The Plaid and Stripe API routes are unauthenticated and not rate-limited.** Anyone can call `/api/plaid/*` and use up Plaid credits. Add auth after item 2, plus rate limiting (Vercel Firewall rules or middleware).
5. **Terms of Service and Privacy Policy are missing.** Plaid and Stripe require a privacy policy for production approval. **Owner input:** the legal text, after which add `/terms` and `/privacy` pages and footer links.

**Should do**

6. **The CSP is report-only.** Test it on Preview with real Stripe, Plaid and Mapbox keys, fix any violations, then change `Content-Security-Policy-Report-Only` to `Content-Security-Policy` in `next.config.mjs`.
7. **The ElevenLabs concierge asks visitors for an API key.** That isn't suitable for a public site. For production, use a public agent ID or a server-signed URL (`ELEVENLABS_API_KEY` server-side), or hide the widget.
8. **There are no automated tests.** Add at least smoke tests (Playwright) for sign-in, the admin overview, adding a property and unit, and the renter dashboard, and run them in CI with `npm run check`.
9. **There is no type checking.** The project is JavaScript (`jsconfig.json`), so typecheck is not applicable. Consider `// @ts-check` or a gradual move to TypeScript.
10. **Demo seed content** (`properties.json` and `lib/db.js` seeds) comes from the upstream tutorial: sample listings and stock photos. It appears only in demo mode. Replace it with real listings or remove it before any public demo.
11. **Next.js 16** is the current major version. 15.5.x still receives security backports, but plan the upgrade: it renames middleware to proxy, makes Turbopack the default, and removes `next lint`, which this repo already stopped using. ESLint 9 is flagged as deprecated by npm, but `eslint-config-next@15` supports only up to 9, so upgrade both together.
12. **Unused dependencies:** `@supabase/ssr`, `@supabase/supabase-js` and `pg`. Keep them for item 1 or remove them.
13. **The `/renter` page is heavy** (about 474 kB of route JS, which was already the case before this pass). The PDF receipt renderer (`@react-pdf/renderer`) ends up in that page's bundle. Load `ReceiptDocument` only when a receipt is requested so the page gets smaller.
14. **Repository metadata:** the GitHub "Website" field points at the upstream deployment (`property-rental-murex.vercel.app`). The Vercel account has no project for this repo yet.
