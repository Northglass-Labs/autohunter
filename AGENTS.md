# AGENTS.md — AutoHunter

AutoHunter is a private, invite-only household vehicle-intelligence product at
`autohunter.northglass.io`, endorsed exactly as **a Northglass Product**. It combines licensed used
inventory, structured OEM lease programs, authorized lease notifications, package evidence, private
decision queues, and deterministic reports (on each person's cadence, daily or every few days, when
something new clears a search, otherwise a weekly check-in; ADR-021).

This file is the instruction source for every agent; `CLAUDE.md` imports it. Read `README.md`,
`docs/STATUS.md`, `docs/DELIVERY.md`, and ADR-012 before changing behavior. Keep `docs/STATUS.md`
current while work is in progress; record significant architecture changes in a new ADR
immediately.

## Product boundary

AutoHunter is an invite-only Northglass vehicle-intelligence product. `collector/` retrieves only
licensed feeds, expressly authorized notifications, or manual imports and emits explicit source
health. `catcht/` is the Next.js/Supabase Auth/private Postgres/reporting app. The normal runtime
does not depend on Hermes, OpenClaw, a browser daemon, or mailbox-wide access.

The `catcht` schema name is a migration compatibility detail. The original manual-car monitor was
retired on 2026-10-11 (ADR-024).
Public product copy, package names, sender copy, and deployment surfaces use **AutoHunter** and the
exact endorsement **a Northglass Product**.

## Runtime components

### `collector/`

Node 22 adapters sync opaque active searches, issue quota-bounded licensed requests, normalize
offers, recheck hard filters, preserve per-search matches, record source health, ingest batches, and
invoke due reports. Current adapters are MarketCheck inventory, Auto.dev inventory, MarketCheck OEM
incentives, bounded NHTSA model-year safety enrichment, and a read-only GOG importer for the
dedicated `AutoHunter/Lease Inputs` label.
Leasehackr scheduled crawling is prohibited; authorized notifications and manual imports are the
supported inputs. Camoufox is a disabled path left from the original manual-car monitor, which was
retired on 2026-10-11 (ADR-024); its removal is scheduled.

### `catcht/`

Next.js 16 and React 19 use Supabase email-link identity with server-authorized invited profiles;
only sessions an email link created are accepted (ADR-022).
The browser cannot access the private `catcht` schema. Canonical listings are shared; saved searches,
matches, decisions, digest/report runs, and resend state are owner-scoped. Resend delivers the same
typed report contract represented in `/reports`; email decision links require a confirmation POST.

### `workers/ebay-account-deletion/`

The Cloudflare Worker that answers eBay's Marketplace Account Deletion callback for AutoHunter's
eBay application (ADR-025). It stores nothing and is deployed by hand, never by a merge.

## Product truth rules

- `active_offer` means current and economically comparable.
- `benchmark` means a completed deal useful for negotiation, never available inventory.
- `market_signal` means relevant but economically incomplete research.
- Equipment is confirmed only from provider detail/window-sticker-like evidence. Provider summary
  text (headings, descriptions) and exact model-year rules may mark expected equipment; everything
  else stays unknown. The ingest contract rejects confirmed evidence from any other source.
- Audi adaptive cruise assist, Genesis HDA (any generation), Volvo Pilot Assist, Porsche InnoDrive,
  VW Travel Assist, bare Nissan ProPILOT Assist, and BMW Active Driving Assistant Pro are hands-on
  systems. Cadillac Super Cruise, BMW Highway Assistant, Ford/Lincoln BlueCruise, Nissan ProPILOT
  Assist 2.x, and supported Rivian Enhanced Highway Assist can be hands-free only when explicitly
  evidenced or precisely model-year expected.
- Source failure, entitlement limits, and radius/query caps are visible states—not empty success.
- NHTSA ratings are conservative model-group context. Model-year campaign counts never imply that a
  specific VIN has an unrepaired recall; only the linked official VIN check establishes that.

## Non-negotiable correctness

- Write or update a failing test before behavior fixes.
- Never mark a benchmark or market signal as a current lease offer.
- Never turn generic adaptive cruise or lane-departure warning text into lane centering or
  hands-free capability. Equipment is `confirmed`, `expected`, or `unknown` with evidence.
  Summary text (headings, descriptions) marks at most `expected`; only listing-detail evidence
  confirms, and `EXPECTED_EQUIPMENT_RULES` entries must be factory-standard fitment only.
- Recheck make/model/trim/year/price/mileage/radius and lease limits after provider normalization.
- Used-car value comes from comparable listings (ADR-023). Provider MSRP never scores a used car,
  and a price far below its comparables or under $1,000 is `price_suspect`, never a deal.
- Change a saved search's criteria only together with `updated_at = now()`. Queues and reports
  ignore matches the collector has not re-confirmed since that change (ADR-020).
- Keep provider queries bounded, cache shared detail requests, expire stale offers, and preserve
  one per-search match when one canonical vehicle fits multiple users.
- Never enable direct marketplace crawling to work around a 403, CAPTCHA, robots policy, or terms
  restriction. Report the source as unavailable/challenged.
- Mailbox import is read-only and label-bounded. Never persist raw email bodies or account identity.
- NHTSA enrichment is model-year bounded and rate controlled. Never bulk-query VINs, persist recall
  narratives, or describe model-year campaigns as open recalls on the listed VIN.

## Auth and data isolation

- Supabase Auth supplies identity only. Every protected page, route, and Server Action must call
  `currentUser()`/`requireUser()` and authorize against the private profile.
- Only sessions created by an email link reach the app (ADR-022). `currentUser()` refuses password,
  anonymous, and OAuth sessions, so they never claim an invitation. Pages use `requirePageUser()`
  to send signed-out visitors to `/login`.
- The `catcht` schema stays server-only and outside browser-facing Supabase roles/Data API.
- Canonical listings/evidence are global. Searches, listing matches, decisions, digest runs,
  reports, and resend state are scoped to `user_profiles.id`.
- The collector receives opaque search definitions only—never email, role, Auth ID, or cookie data.
- Report lookup must constrain both report ID and owning user ID; a missing or foreign report is a
  404 with no leaked content.

## Product identity

- Keep the AutoHunter `A`-road-destination mark as the product symbol; it is deliberately not the
  Northglass ensō.
- Keep the live lockup, install metadata, favicon set, and `catcht/public/brand/` exports aligned.
  The brand contract test is the drift gate.
- Keep `a Northglass Product` as quiet supporting provenance copy, separate from the primary
  wordmark in exported assets.

## Secrets and public identity

- Keep secrets in scoped platform stores, 1Password, or OS credential storage. Never place them in
  code, docs, JSON profiles, command arguments, logs, screenshots, HTML, or persisted URLs.
- Northglass/public material uses `hello@northglass.io` or the GitHub noreply author address. Do not
  commit personal email addresses or household account details.
- Primary collector variables are `AUTOHUNTER_*`; `CAR_HUNT_*` and `CATCHT_*` are temporary read
  fallbacks only.

## Compatibility

Preserve existing listing IDs, VIN correlation, decisions, and report history. The enthusiast
searches were deleted by owner decision on 2026-10-11 (ADR-024).
The `catcht` directory/schema names stay internal. Primary runtime variables and public surfaces use
AutoHunter; old environment names remain read-only fallbacks during cutover.

Where the canonical instance is hosted, monitored and recovered is owned by HomeLab
`hosting/autohunter.md` (a private repository); keep deployment placement there, not here.

Production uses Vercel for the web app, Supabase for Auth/Postgres, a Northglass-verified sender,
Cloudflare DNS, and one daily scheduler. Send one administrator test report before enabling any
additional recipient.

## Delivery and dependencies

`docs/DELIVERY.md` is the procedure; ADR-028 is the decision.

- A merge to `main` deploys production: Vercel builds `catcht/` from `main`. Merge only a pull
  request whose CI checks all passed on its latest commit: `supply-chain`, `collector`, `web`,
  `database-and-e2e`, `worker` and `action-tags`. Only the merge job merges by itself: a passing
  patch or minor Dependabot update of the web app that leaves its build toolchain alone
  (`docs/DELIVERY.md`, "Dependabot"); loosening one of its guards is a reviewed decision with an
  ADR, never a test edit to make CI pass.
- Every other pushed branch gets a Vercel preview built with the Preview variables, except
  Dependabot's (`catcht/vercel.json`).
- Roll back with Vercel's instant rollback, then fix forward on `main`. After an instant rollback,
  new deployments do not get the production domains until one is promoted.
- A database migration needs a backup first: an encrypted logical dump, a byte readback, and a
  disposable restore proof, then the reviewed migration, then the merge.
- Install scripts are off in every package (`.npmrc`, `npm ci --ignore-scripts`). A dependency
  that gains one fails CI until it is reviewed in `.github/install-scripts.json`, and every
  dependency must be an npm registry release with an integrity hash.
- A package that installs a command named like `node`, a shell, a package manager, `env`, `git`,
  Python or a toolchain command fails CI unless `.github/command-owners.json` lists every name it
  goes by (its recorded name and its folder) as an owner (`docs/DELIVERY.md`, "Commands packages
  install").
- Every package audits at zero known vulnerabilities at any level. The only exceptions are dated
  entries in `.github/audit-allowlist.json` for lint and test tools; none may cover a package the
  production build, a deploy or the runtime reaches.
- Updates the merge job holds are labelled `daily-run` for the estate's daily maintenance run. That
  run is not active yet (it waits on the owner's alert tokens), so held updates accumulate until it
  runs; `docs/DELIVERY.md`, "Dependabot", is the canonical statement.
- Dependabot proposes grouped daily updates after a three-day cooldown. A held update is an
  `ignore` rule in `.github/dependabot.yml` and a row in `docs/DELIVERY.md`, with its date and
  reason.

## Required checks

```bash
(cd catcht && npm ci && npm test && npm run test:db && npm run test:e2e && npm run lint && npm run build && npm audit --omit=dev && node ../.github/scripts/audit-gate.mjs)
(cd collector && npm ci && npm test && npm audit --omit=dev && node ../.github/scripts/audit-gate.mjs)
(cd workers/ebay-account-deletion && npm ci && npm run check && npm audit --omit=dev && node ../../.github/scripts/audit-gate.mjs)
node --test .github/scripts/audit-gate.test.mjs .github/scripts/install-scripts.test.mjs .github/scripts/commands.test.mjs && node .github/scripts/install-scripts.mjs
```

Use `npm run platform:health -- --config platform.example.json` only for a deliberate live no-write
check. Database changes require a new Supabase migration and pgTAP coverage. Auth, ownership,
reports, or protected routes require real Mailpit-backed Playwright coverage on desktop and mobile.
`test:db` and `test:e2e` need a local Supabase stack whose ports the loopback guard accepts; where
it refuses them (`docs/STATUS.md`, 2026-11-02), CI's `database-and-e2e` job is the verification.

## Key files

| File | Purpose |
|---|---|
| `collector/src/platform.mjs` | adapter orchestration, deduplication, health, ingest |
| `collector/src/vehicle-intelligence.mjs` | family targets and evidence-backed feature mapping |
| `collector/src/enrichers/nhtsa.mjs` | bounded official crash-rating and recall context |
| `catcht/src/lib/ranking.ts` | purchase, lease, family, and manual-proof evaluation |
| `catcht/src/lib/dal.ts` | private persistence, ownership, digest/report history |
| `catcht/src/lib/email-template.ts` | deterministic AutoHunter report and weekly check-in email |
| `catcht/src/lib/auth.ts` | Supabase identity to invited-profile authorization |
| `catcht/src/components/autohunter-brand.tsx` | canonical live mark, wordmark, and endorsement lockup |
| `catcht/public/brand/` | editable symbol, wordmark, lockup, app-icon, and favicon exports |
| `catcht/e2e/auth-and-isolation.spec.ts` | desktop/mobile Auth and isolation stories |
| `catcht/vercel.json` | keeps Dependabot's branches off Vercel |
| `.github/workflows/ci.yml` | the release gate every pull request and `main` push must pass |
| `.github/scripts/audit-gate.mjs` | zero-known-vulnerability gate and its dated exceptions |
| `.github/scripts/install-scripts.mjs` | fails on an unreviewed install script |
| `.github/scripts/commands.mjs`, `.github/command-owners.json` | the commands a package may install, and each toolchain command's owners |
| `.github/dependabot.yml` | grouped daily updates, cooldown, and held majors |
| `.github/workflow-pins.json` | each action's minimum version, and the jobs pinned whole (the collector's `collect`) |
| `docs/DELIVERY.md` | how a merge deploys, rollback, the backup prerequisite, held updates |
| `docs/standalone.md` | full deployment and operations runbook for a separate installation |
| `docs/adr/README.md` | index of every ADR with its status |
| `docs/adr/012-autohunter-product-and-source-architecture.md` | current architecture decision |
| `docs/adr/013-nhtsa-safety-evidence.md` | official safety-data boundary |
| `docs/adr/014-production-cutover-and-scheduler-ownership.md` | production scheduler ownership |
| `docs/adr/028-dependency-supply-chain-and-delivery-gates.md` | dependency and delivery gates |
| `docs/STATUS.md` | verified state and next operation |

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This repository uses Next.js 16. Read the relevant guide under `catcht/node_modules/next/dist/docs/`
before writing framework code, and follow its current async params/searchParams, Proxy, caching,
navigation, and error-handling contracts.

<!-- END:nextjs-agent-rules -->
