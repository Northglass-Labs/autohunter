# AutoHunter

**AutoHunter** is a private vehicle-intelligence and decision product for households shopping used
cars and leases. It turns licensed inventory, authorized alerts, OEM programs, real listing photos,
package evidence, and normalized economics into one review queue and evidence-rich reports. Each
person gets a report on their own cadence, daily or every few days, when something new clears a
search, and otherwise a weekly check-in.

_a Northglass Product_

The canonical production origin is `https://autohunter.northglass.io`. The historical `catcht`
directory and database schema names are compatibility details retained to preserve listing IDs,
evidence, decisions, and report history through the rebrand.

## What it does

- Separate EV, gas/PHEV, and lease lanes with per-user saved searches.
- Real listing photos and direct links to the original dealer or authorized source.
- Hard model, trim, body-style, year, price, mileage, distance, payment, drive-off, and annual-mile filters.
- One-click 2018–2020 S560/S450 and 2021–2025 S580 sedan presets under $40,000, readable equipment
  checkboxes, and a protected [S-Class buying guide](https://autohunter.northglass.io/guides/w222)
  with Mercedes sources and separate W222/W223 checks.
- Equipment evidence that keeps **confirmed**, **expected**, and **unknown** claims distinct.
- Explicit recognition of manufacturer systems such as BMW Highway Assistant, Cadillac Super
  Cruise, Rivian Enhanced Highway Assist, Audi adaptive cruise assist, Genesis HDA II, Volvo Pilot
  Assist, Mercedes-Benz DISTRONIC/Active Steering Assist, and Porsche InnoDrive/Active Lane Keeping.
- Purchase and lease scoring that rewards economics, family fit, and verified desired equipment.
  Used-car value is measured against comparable listings, adjusted for year and mileage (ADR-023),
  and placeholder prices are rejected rather than ranked as deals.
- Active lease offers, signed benchmarks, and incomplete market signals shown as different roles.
- Durable, reversible Interested and Pass decisions for each household member.
- Saved searches edited in place, and a per-person report frequency (daily, every 3 days,
  weekly, or paused) on the Reports page.
- A signed-in guide, `/guides/how-it-works`, that explains sources, ranking, and reports.
- Invite-only Supabase email links. Sign-up is limited to invited addresses, and the app accepts
  only sessions created by an email link, never a password session (ADR-022).
- Email and in-app reports with a bottom line, new/changed finds, normalized lease sections,
  caveats, and a source-health snapshot. Quiet days send nothing; after a quiet week a check-in
  names the last report date.
- Complete plain-text email candidates, price-drop context and S-Class inspection checks. Each
  report lists only the sources behind that person's searches, judged against each source's own
  collection schedule. Stale sources, and providers that keep answering with nothing, are shown as
  needing attention rather than counted as healthy.
- Canonical VIN/source deduplication while preserving private per-user matches and decisions.
- Bounded NHTSA 5-Star and model-year recall context, with a direct official VIN-recall check and no
  bulk VIN lookup.

## Authorized source model

AutoHunter does not evade bot controls or turn a provider denial into fake coverage.

| Source | Use | Method | Default |
|---|---|---|---|
| MarketCheck active inventory | used, new, CPO | licensed API | enabled when credentialed |
| Auto.dev vehicle listings | used, new, CPO | licensed API | enabled when credentialed |
| MarketCheck OEM incentives | structured lease programs | licensed API/plan entitlement | enabled when credentialed |
| NHTSA safety data | model-year crash ratings and recall campaigns | bounded first-party API | enabled |
| AutoHunter lease-input label | dealer alerts and user-authorized notifications | read-only GOG Gmail import | optional |
| Normalized ingest | dealer/partner feeds and manual imports | authenticated server API | supported extension |
| Leasehackr-derived inputs | signed deals and editorial signals | authorized email or operator import only | no crawler |
| Legacy manual-car monitor | retired 2026-10-11 (ADR-024) | disabled Camoufox path | removal scheduled |

Direct scheduled crawling of Leasehackr, Cars.com, CarGurus, TrueCar, or other sources whose terms
disallow it is intentionally not included. Those sources can enter through a licensed upstream
provider, a user-owned notification, a written partner feed, or a bounded manual import. AutoHunter
has no CAPTCHA-solving integration.

## Architecture

```mermaid
flowchart LR
  SCH[Daily scheduler] --> C[Policy-aware collector]
  C --> MC[MarketCheck inventory]
  C --> AD[Auto.dev inventory]
  C --> OI[OEM incentives]
  G[Authorized Gmail label] --> GI[Read-only lease importer]
  MC --> N[Normalized offers]
  AD --> N
  OI --> N
  GI --> N
  N --> NH[NHTSA model-year safety enrichment]
  NH --> API
  API[Authenticated validation and ingest]
  API --> DB[(Private Postgres schema)]
  U[Invited user] --> A[Supabase magic link]
  A --> W[Server-authorized decision desk]
  DB --> W
  DB --> R[Per-user report or weekly check-in]
  R --> M[Email + report archive]
  M --> D[Confirmation-gated decisions]
  D --> DB
```

The browser gets only Supabase Auth identity. Application tables stay in the private `catcht`
schema, outside the Supabase Data API, and every protected page, route, and Server Action maps the
authenticated user to an active invited profile. The collector receives opaque search IDs and no
email addresses, roles, cookies, or Auth IDs.

## Repository map

| Path | Purpose |
|---|---|
| `catcht/` | Next.js app, Auth integration, private data access, ranking, reports, and email |
| `catcht/public/brand/` | tested AutoHunter symbol, wordmark, lockup, app-icon, and favicon exports |
| `catcht/supabase/` | additive migrations, Auth templates, local seed, and pgTAP contracts |
| `collector/` | licensed/authorized adapters, orchestration, source health, and bounded legacy code |
| `collector/platform.example.json` | portable source policy and example search definitions |
| `workers/ebay-account-deletion/` | source-controlled Cloudflare callback required by the production eBay application |
| `.github/workflows/collector.yml` | daily hosted collection with secret-store injection |
| `.github/workflows/ci.yml` | the release gate: tests, lint, build, database/E2E, Worker, install-script, and audit checks |
| `.github/workflows/audit.yml` | daily zero-vulnerability audit of all three packages on `main` |
| `.github/dependabot.yml` | grouped daily dependency updates with a three-day cooldown and dated holds; the merge job merges the web app's passing patch and minor ones, and labels the rest `daily-run` (`docs/DELIVERY.md`, "Dependabot", which also says the estate's daily run is not active yet) |
| `docs/DELIVERY.md` | how a merge deploys, how to roll back, the database backup prerequisite, held updates |
| `docs/adr/README.md` | index of the architecture decisions, with status |
| `docs/adr/012-autohunter-product-and-source-architecture.md` | current product/source decision |
| `docs/adr/013-nhtsa-safety-evidence.md` | bounded official safety-evidence decision |
| `docs/adr/014-production-cutover-and-scheduler-ownership.md` | production scheduler and compatibility ownership |
| `docs/standalone.md` | full deployment and operations runbook |
| `docs/deployment-checklist.md` | compact production checklist |
| `docs/STATUS.md` | current verified implementation and cutover boundary |

## Local verification

Prerequisites: Node.js 22, npm, Docker, Supabase CLI, and Chromium installed by Playwright.

```bash
git clone https://github.com/Northglass-Labs/autohunter.git
cd autohunter
nvm use

(cd catcht && npm ci && npm test && npm run test:db && npm run test:e2e && npm run lint && npm run build)
(cd collector && npm ci && npm test)
(cd workers/ebay-account-deletion && npm ci && npm run check)
```

Each package's `.npmrc` turns dependency install scripts off, so `npm ci` installs without running
any; named scripts such as `npm test` still run.

`npm run test:e2e` resets only this repository's local Supabase project, captures real magic-link
emails in Mailpit, and runs the household-isolation stories in desktop Chromium and a Pixel-sized
mobile viewport. It does not touch a linked hosted database.

GitHub CI runs the unit, lint, build, clean-database pgTAP, full desktop/mobile E2E, eBay Worker,
install-script, and zero-vulnerability gates on every `main` push and pull request, and audits all
three packages again every day. A merge to `main` deploys production, so CI is the release gate:
see [`docs/DELIVERY.md`](docs/DELIVERY.md). Every third-party action is pinned to an immutable
commit and checkout credentials are not persisted.

## Production setup

1. Create a Supabase project and apply the checked-in migrations after a dry run.
2. Configure the invite-only before-user-created hook and the checked-in AutoHunter email templates,
   then require email confirmation (ADR-022).
3. Deploy `catcht/` to Vercel with the variables in [`catcht/.env.example`](catcht/.env.example).
   The canonical instance is connected to this repository, so every merge to `main` deploys it
   ([`docs/DELIVERY.md`](docs/DELIVERY.md)).
4. Verify `carhunt@northglass.io` (or another Northglass sender) with the configured mail provider.
5. Map `autohunter.northglass.io`, set the exact Auth site/redirect URLs, and test one administrator
   magic link before enabling any additional digest recipient.
6. Add licensed provider and application credentials to a scheduler secret store, then run the
   collector health command before the first write cycle.

```bash
cd collector
cp platform.example.json platform.local.json
npm run platform:health -- --config platform.local.json
npm run platform:cycle -- --config platform.local.json
```

Primary collector variables are `AUTOHUNTER_APP_URL`, `AUTOHUNTER_INGEST_SECRET`,
`AUTOHUNTER_CRON_SECRET`, `MARKETCHECK_API_KEY`, optional `AUTODEV_API_KEY`, and optional
`AUTOHUNTER_CONFIG`. Historical `CAR_HUNT_*`/`CATCHT_*` names are read only as migration fallbacks.

The web app answers two public, unauthenticated probes. `GET /api/health` returns
`{"ok":true,"commit":"<12 characters>"}`, the commit the deployment was built from, and reads no
database or source. `GET /api/health/sources` returns `200 {"status":"ok"}` or
`503 {"status":"degraded"}` for the scheduled sources ([`docs/standalone.md`](docs/standalone.md)).

Where the canonical instance is hosted and monitored is recorded in HomeLab `hosting/autohunter.md`
(a private repository). This repository describes the product, not that placement.

The hosted scheduler invokes the licensed inventory cycle at 10:17 UTC; GitHub often starts it hours
late. Metered providers declare a per-source cadence (MarketCheck inventory every other day, OEM lease
programs weekly plus the 1st and 2nd of the month). Daily reports are limited to one per Eastern
calendar date by the profile-scoped run key, which also keeps retries idempotent. See ADR-018.
A longer per-person cadence (`user_profiles.digest_cadence_hours`, such as 72 for every third day)
also counts Eastern calendar days, so a late or early scheduler start never shifts it (ADR-021).
The optional Gmail bridge is a separate read-only, fixed-profile operation and is not required by
the web product.
Manual GitHub workflow dispatch defaults to `collection_only=true`, which runs `platform:collect`
and never invokes the digest endpoint. `ignore_cadence=true` queries every enabled source for a
verification run. Daily scheduled cycles retain the existing digest cadence.
Use collection-only mode for deliberate live verification after changing searches; provider request
and detail limits still apply. A criteria change must set the search's `updated_at`: the review queue
and reports then wait for the collector to re-confirm each match under the new definition (ADR-020).

## Security and privacy

- No secrets in repository files, scheduler arguments, listing URLs, email HTML, or browser bundles.
- Provider credentials are sent only in the mechanism required by that provider and stripped from
  persisted URLs.
- Mailbox imports are read-only, label-bounded, and persist normalized offer facts—not message
  bodies, recipient addresses, or arbitrary mailbox content.
- Listing facts are canonical; searches, matches, decisions, digest history, and resend state are
  profile-scoped.
- Scheduler completion payloads contain aggregate counts only; profile and mail-provider identifiers
  stay in private report state and out of public automation logs.
- Signed email actions open a confirmation page before mutation so link scanners cannot change a
  queue.
- Provider states are recorded as `success`, `empty`, `unavailable`, `challenged`, or `failed`.
- Both npm packages, and the eBay Worker, must audit at zero known vulnerabilities at any level
  before deployment. A merge deploys, so CI enforces this on every pull request; the only
  exceptions are dated entries for lint and test tools ([`SECURITY.md`](SECURITY.md)).
- Dependency install scripts never run, on Vercel or anywhere else, and Vercel never builds
  Dependabot's branches with deployment secrets present ([`docs/DELIVERY.md`](docs/DELIVERY.md)).

Report suspected vulnerabilities privately according to [`SECURITY.md`](SECURITY.md).

## Operational boundaries

AutoHunter is a private, invite-only decision tool—not a public marketplace, broker, dealer, or
financing service. It does not contact sellers, negotiate, submit credit applications, or guarantee
equipment. Window stickers, VIN build sheets, recalls, title/history reports, subscription status,
and physical vehicle condition still require buyer verification before purchase or lease.

See [`docs/standalone.md`](docs/standalone.md) for the complete runbook.
