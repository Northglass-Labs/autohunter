# Changelog

## Unreleased — AutoHunter

- removes the collector's disabled browser code with `camoufox-js` and `playwright-core` (ADR-024,
  amended): 9 packages are left of 70, and with the others went every known vulnerability it had;
  `fast-xml-parser`, which reads the lease feeds, moves to 5.12.2
- updates the tools that build and test the web app and the eBay Worker to fixed releases
- Dependabot no longer proposes npm's majors in a group of their own, which held back every other
  new update (`docs/DELIVERY.md`, "Majors")
- Sign out ends the session even when Supabase Auth's logout call fails (a 5xx, a 429 or a
  network error); with the updated Supabase client the session cookie would otherwise survive
- updates every dependency: Next.js 16.4.6, React 19.3.1, the Supabase clients, Resend 6.39,
  ESLint 10, TypeScript 6 and Vitest 5 in the web app; camoufox-js 0.13 with a glob 14 override in
  the collector; the eBay Worker's tooling. All three packages audit at zero known
  vulnerabilities; postgres 4, TypeScript 7 and Node types past 22 are held with dated reasons
- Vercel no longer builds Dependabot's branches, and no dependency install script runs in Vercel's
  install, CI, the collector or on a workstation (ADR-028)
- CI fails on a known vulnerability at any level, on an unreviewed install script, and on the eBay
  Worker's own checks; a daily audit runs on `main`; Dependabot proposes grouped daily updates
  after a three-day cooldown; a guarded CI job merges only the web app's passing patch and minor
  ones (ADR-029)
- documents delivery: a merge to `main` deploys, instant rollback and its caveat, and the verified
  backup every database migration needs first (`docs/DELIVERY.md`)
- retires the manual-car hunt (ADR-024):
  - the photo check, the Photo pending view, the Enthusiast lane and profile, and the Manual
    transmission option are gone;
  - report emails no longer use manual-verified wording;
  - the report job no longer scans listings for photo work.
- adds a public `GET /api/health` revision probe that answers `{"ok":true,"commit":"<12 characters>"}`
  and reads no database or source
- reports scheduled collection health at `/api/health/sources`, which answers only "ok" or
  "degraded", for an uptime monitor
- saved searches can be edited in place; their matches return once the next collection confirms
  them under the new criteria
- each person chooses how often reports arrive (daily, every 3 days, weekly, or paused) on the
  Reports page
- the overview shows each lane's best twelve with a link to the rest; card titles drop dealer
  condition labels, odometer and colour tails, and package lists; a photo that fails to load shows
  a placeholder
- an active lease term shorter than a year is treated as a parse error
- a signed-in guide explains how AutoHunter works
- NHTSA requests retry once after a transient failure, and a collection whose sources all fail marks
  the scheduled run failed
- prices each used car against comparable listings AutoHunter has already collected, adjusted for
  model year and mileage; cards and reports say how far a car is below or above similar cars, and
  provider MSRP no longer scores used cars
- treats placeholder prices, such as a down payment in the price field, as data errors instead of
  deals
- takes at most three report picks from any one search while other searches have candidates
- accepts only sessions created by an email link, so a password sign-up for an invited address can
  no longer claim that invitation; a signed-out visit to report history goes to the login page
  instead of a server error
- queries OEM lease programs by metro area through MarketCheck's make-and-ZIP endpoint; the
  exact-ZIP search had returned no programs in any production run
- paces metered providers with a stateless per-source cadence and adds an `ignore_cadence`
  verification input to the collector workflow
- sends no email on quiet days and a weekly check-in instead; daily reports are limited by calendar
  date rather than a 23-hour interval that skipped days when the scheduler started early
- reports only the sources behind each recipient's searches, with per-source freshness and an
  explicit "no provider results" state; the retired automated Leasehackr feed is no longer listed
- the review queue and reports trust a match only after the collector re-confirms it under the
  search's current definition, so a narrowed search stops showing cars that met its old criteria
- every ingest refreshes a listing's trim and title, so cards show the label the match was judged on
- a report cadence longer than a day, such as every third day, counts Eastern calendar days, so a
  report no longer slips a day when the scheduled run starts earlier than the last one; report
  copy no longer says "daily"

- rebrands the private vehicle platform as AutoHunter, a Northglass Product
- adds invite-only Supabase magic links, profile-owned searches, independent review decisions,
  profile-scoped reports, and administrator invitations
- adds responsive EV, gas/hybrid, lease, and enthusiast queues with real listing images and source
  links
- separates active lease offers, signed benchmarks, and incomplete market signals
- normalizes effective monthly lease cost with explicit first-payment, fee, deposit, mileage, tax,
  and term semantics
- adds licensed Auto.dev inventory and MarketCheck OEM-incentive adapters alongside MarketCheck
  inventory
- adds a read-only, dedicated-label GOG importer for user-authorized lease notifications without
  persisting mailbox content or identities
- adds deterministic web/email report sections and a private report archive
- adds a 23-hour daily-report eligibility window with calendar-date idempotency and a bounded
  report-trigger CLI for scheduler retries
- installs the authorized Gmail importer as a separate, fixed-profile read-only operation with a
  45-day editorial lookback and no raw-message persistence
- hardens model-year/package intelligence so generic adaptive cruise is never presented as lane
  centering or hands-free driving
- adds desktop/mobile E2E coverage for Auth, profile isolation, actions, invitations, ownership
  transfer, images, source links, and report IDOR boundaries
- replaces predecessor deployment, package, scheduler, and public documentation identities while
  retaining only the internal schema identifiers required for additive migration compatibility
- enforces the same five-digit ZIP contract in the database, web form, and hosted collector
- permanently redirects predecessor product origins to `autohunter.northglass.io` and retires the
  private predecessor repository and scheduler after consecutive idempotent production cycles

## Pre-AutoHunter history

Earlier private releases established the reusable foundations: normalized vehicle offers,
source-health recording, licensed MarketCheck collection, exact-VIN correlation, bounded photo
verification, reversible decisions, idempotent reports, Vercel/Supabase deployment, and portable
daily scheduling. AutoHunter supersedes those product identities and operational profiles.
