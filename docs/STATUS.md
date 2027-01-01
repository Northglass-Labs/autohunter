# AutoHunter status

## Where things stand (2026-12-05)

Verified on 2026-12-05 against `main`, GitHub and the live origin.

**Live.** `https://autohunter.northglass.io` serves `main` at `f5cd384` (#56): `GET /api/health`
answers `{"ok":true,"commit":"f5cd384d8103"}` and `/api/health/sources` answers 200. A merge to
`main` deploys the web app (`docs/DELIVERY.md`). The scheduled collector (`collector.yml`) is
green on its latest runs, and the daily Audit workflow is green.

**Recently merged.** #56 the public `/api/health` revision probe; #55 `minimatch` 11.0.10 for the
2026-12-04 advisory; #53 the check that refuses packages installing commands that shadow `node` or a
toolchain; #47 the merge job, checked action pins and daily Dependabot; #46 the collector
environment; #43 the full dependency update. The `main` ruleset is active with the six required
checks (`docs/DELIVERY.md`, "The `main` ruleset"). No open Dependabot alert.

**2026-12-23.** The listing reader (`source-parser.ts`) uses `parse5` directly, and `cheerio` and both
of the web app's overrides are gone (`docs/DELIVERY.md`, "Overrides"). On 60,000 generated pages it
returned exactly what the old one did; with SVG or MathML drawings added, the two differ only on
broken scripts inside a drawing. A page nested 200,000 tags deep takes under a second instead of nine.

**2027-01-01: January's security update.**
- The collector's disabled browser path is gone (ADR-024, amended): 9 packages are left of 70, and none of
  them has a known advisory. `adm-zip` 0.6.1 had come with that path: five high-severity ones, which only
  its own repository lists so far, not GitHub's database. `fast-xml-parser` is at 5.12.2.
- The web app's and the Worker's tools are on fixed releases: `minimatch`, `flatted`, `brace-expansion`,
  Wrangler 4.173.1, `ws` 8.23.4 and `undici` 8.14.1 (an override until Miniflare asks for it).
- npm's majors have no Dependabot group any more: its open request had held back every other new update
  (`docs/DELIVERY.md`, "Majors").
- Left: `postal-mime` 2.7.6, which `resend` brings, has two medium advisories about reading email
  (GHSA-jh3p-792r-98gm, GHSA-q8wm-54mj-r36p, listed only in its own repository). The app only sends. They
  go with the `resend` release that takes `postal-mime` 4.

**Open, and whose it is.**
- Owner: put the five collector secrets into the `collector` environment and delete the five
  repository-level copies. The environment exists (only `main` may deploy to it) and holds no
  secrets, so the protection is not yet in effect (`docs/DELIVERY.md`, "The collector's secrets").
- Owner or coordinator: the estate's daily maintenance run is not active yet; it waits on the
  owner's alert tokens. Updates the merge job holds are labelled `daily-run` and accumulate until it
  runs.
- Owner or coordinator: pull requests #39 (security hardening) and #40 (portable backup candidate)
  are old (November), open, and both conflict with `main`. Decide whether to rebase or close each one.
- Open follow-ups from the 2026-12-03 sweep (`docs/STATUS.md`, history below): a tracked lockfile
  whose name differs from `package-lock.json` only in letter case, and a job- or workflow-level
  `env` or `defaults` that would change how a check step runs. Each needs a reviewed pull request.
- Not re-verified since August: rotating the Auto.dev starter key, and confirming the Gmail
  importer's `gog-authorized-email-v1` run in `catcht.source_runs`. Both are owner or operator
  items; check before relying on them.
- Held dependency updates, with dates and reasons, are in `docs/DELIVERY.md` ("Held updates").

Hosting, monitoring and recovery placement is recorded in HomeLab `hosting/autohunter.md`.

## History

Everything below is the dated log. Entries describe their own date, not today. Sections marked "historical"
no longer describe the current state.

## 2026-12-03: commands packages install (merged as #53, `9e67ac5`)

The bypass review's sweep across the npm repositories: npm links each package's `bin` into
`node_modules/.bin`, first on `PATH` for every npm script, so a dependency whose only feature is
`bin: { node: "shim.sh" }` runs in Node's place in a build, a deploy or the collector's run, with
no install script; the merge job's hold step let such a vitest patch through.

- `.github/scripts/commands.mjs` and its test: every tracked lockfile's entries, at any depth; `node`,
  the package managers, shells, `env`, `git` and Python fail, and the toolchains' commands fail from
  any package but their owner in `.github/command-owners.json`. Names are read as npm links them
  (`path.basename`) and as macOS finds them (Unicode case folding), without a Windows launcher's
  extension; every name an entry goes by, its recorded name and its folder, must be an owner.
- The merge job holds a web app update that adds or changes a `bin`, "(a new or changed command)".
- Tests first: red 3 failed, 119 passed, then green 127; the folding round red 3 failed, 6 passed,
  then green 130; the every-name round red 1 failed, 8 passed, then green 130; the last round (a
  tracked `npm-shrinkwrap.json` refused, the script-tests step pinned exactly) red 1 failed, 39
  passed, then green 132.
- Open, for one later sweep pull request per repository (neither can land
  without a reviewed pull request):
  - a tracked lockfile named like `package-lock.json` in another letter case,
    which npm on macOS would read and the check does not;
  - a job- or workflow-level `env` (such as `NODE_OPTIONS`) or `defaults`
    that would change how the check step runs without touching the step
    itself.

## 2026-12-03: the merge job and checked action pins (branch `chore/merge-job-and-pins`, merged as `47dcb4c`)

**Objective:** the estate's automation baseline (wave 3), after the owner's approval of 2026-12-03:
an autonomous updating and patching pipeline. Nothing is merged or deployed by the branch itself.

**Done on the branch** (tests first: red, the two new test files failed to load; green, 120 script
tests and the collector's 134):
- `merge-dependabot` merges Dependabot's passing patch and minor web app updates that leave its
  build toolchain, what it runs and every indirect package alone, and labels the rest `daily-run`;
  the collector's, the Worker's and the Actions' updates always wait for a person (ADR-029).
- `action-tags` and `.github/workflow-pins.json`: every action checked online; the collector's
  `collect` job pinned whole. The workflows' checks live in `.github/scripts` with a package of their
  own (the YAML reader), listed with the other packages for install scripts and the daily audit.
- Dependabot daily for every package and the Actions; the web app in small groups.
- Fixed: cross-spawn 7.1.2 in the web app (critical, development), and ws 8.23.1 under the Worker's
  miniflare (high); the daily audit had been red on both.
- A `main` ruleset requiring the six checks was proposed in `docs/DELIVERY.md`; it is now active.

**Next (historical, done):** review and merge, apply the ruleset, rebase the open web app update.

## 2026-11-28: full dependency update and delivery hardening (pull request 43, merged 2026-11-28 as `a2b27d2`)

**Objective (owner, 2026-11-27):** "merge and improve overall and get it to prod, needs full
update." Pull request 43 (`chore/full-update`) is that update. It has no database migration.
Nothing was merged, deployed, or run against the production database; the coordinator merges it
and verifies production.

**Done on the branch:**
- Every dependency updated in all three packages, each release at least three days old (lockfiles
  rebuilt with `npm --before`). Web app: Next.js 16.4.6, React 19.3.1, Supabase clients, Resend
  6.39, ESLint 10, TypeScript 6.0.3, Vitest 5.1.1, Playwright 1.65.1; its `postcss` and `sharp`
  overrides are gone, and the unused `jsdom` is removed. Collector: camoufox-js 0.13.0,
  playwright-core 1.62.1, a `glob` `^14.0.6` override (camoufox-js declares glob but never imports
  it). Worker: wrangler 4.168.0, Vitest 5 and its Workers plugin.
- `npm audit` reports 0 vulnerabilities, full and production, in all three packages (before:
  web app 7 moderate, collector 3 moderate). This clears Dependabot alerts 34, 38 and 39.
- Sign-out: supabase-js 2.119 keeps the session cookie when Supabase Auth's logout call fails, so
  Sign out, and the confirm route's sign-out of an unclaimed session, now fall back to a local
  sign-out that clears it (`catcht/src/lib/supabase/sign-out.ts`).
- Vercel: `catcht/vercel.json` stops builds of Dependabot's branches, including names with a dot
  segment, and pins the install to `npm ci --ignore-scripts`; each package's `.npmrc` turns install
  scripts off. Vercel had built pull requests 41 and 42 as previews. A live check on 2026-11-28
  pushed two throwaway commits on top of the branch, each adding a file under `catcht/`: the one on
  a neutral branch got a preview within seconds, the one on `dependabot/npm_and_yarn/catcht/…` got
  none, and both branches were then deleted. The same commit pushed again under a new branch name
  gets no new deployment at all, so the check needs distinct commits.
- CI: install scripts off and reviewed (`.github/install-scripts.json`), every dependency from the
  npm registry with an integrity hash, a zero-known-vulnerability gate at every level whose dated
  exceptions can cover lint and test tools only (never a package the production build, a deploy
  or the runtime reaches), the eBay Worker's checks, a daily audit workflow, push runs grouped per
  commit so none is replaced, no npm cache in the job that holds the collector's secrets, every
  workflow's actions pinned to full commits, and Dependabot (weekly, grouped, three-day cooldown,
  no automatic merge).
- Docs: `AGENTS.md` is the instruction source and `CLAUDE.md` imports it; `docs/DELIVERY.md`
  (a merge deploys, instant rollback and its caveat, the verified backup every migration needs
  first, held updates); ADR-028.

**Held, with dates and reasons in `docs/DELIVERY.md`:** postgres 4, `@types/node` 23 and later,
TypeScript 7, collector `playwright-core` 1.63 and later, and the Supabase CLI 2.113.0 in CI.

**Known test gaps (follow-ups):** the browser stories run against the Next.js development server,
not the production build. The collector's tests did not load the legacy browser libraries; a test
now loads camoufox-js and playwright-core, but nothing launches a browser.

**Verified locally (Node 22.23.3, clean `npm ci`):** web app 214 unit tests, lint, `tsc`, and the
production build; collector 134 tests; Worker `npm run check`; the gate tests (18); both gates in
every package. CI's database and browser stories run in pull request 43.

**Next (historical, done; pull request 43 merged):** merge pull request 43 only with every check green, then confirm the
production deployment of the merge commit, `/login` 200, unauthenticated `/api/collector/config`
401, `/api/health/sources` 200, and that Dependabot closes alerts 34, 38 and 39. Run the new Audit
workflow once by hand (GitHub can dispatch it only once it is on `main`) and check that Dependabot
reports no error for the new `.github/dependabot.yml`. Rollback is Vercel's instant rollback to the
deployment that served before the merge; promote again afterwards (`docs/DELIVERY.md`).

**Other open pull requests (as of 2026-11-28; 39 and 40 are still open on 2026-12-05):** this update changes neither 39 nor 40. Pull request 39 needs a rebase
onto it (thirteen files conflict: keep this branch's dependency versions, gates, Dependabot policy
and pin test, then re-add its own additions), and its ADR numbers clash with pull request 40's.
Their other prerequisites are kept in the operator's record.

## 2026-11-02: eBay callback source recovery and secret migration (complete)

- Live Cloudflare readback recovered the provider-only
  `ebay-account-deletion` Worker and confirmed its current verification token
  was a source-code literal with no binding. The token value was not printed or
  written locally.
- Canonical source, Wrangler configuration, generated binding/runtime types,
  and Workers-runtime contract tests now live at
  `workers/ebay-account-deletion/` (ADR-025).
- The recovered implementation preserves eBay's challenge and acknowledgement
  behavior, requires the verification token as a Cloudflare secret, redacts
  query strings from observability, and no longer logs notification bodies or
  signatures.
- Production version `431c960c-2c6b-4319-be40-42fc6ea4d7f5` is 100% deployed.
  Provider readback shows the binding as `secret_text`, the bundled source
  references the binding and contains no copy of the vault token, and the live
  GET challenge matches the vault value. A harmless live POST also returned
  200. The preceding secret-add version remains the immediate rollback target.
- The existing value was moved out of source without changing eBay's configured
  token. A later value rotation still needs authenticated access to eBay
  Developer settings so both sides change together.

## Local Supabase LAN exposure closed (2026-11-02)

- The Mac mini's disposable local stack had published Kong, Postgres, Studio, Mailpit and Analytics
  on every IPv4/IPv6 interface (`55421`, `55422`, `55423`, `55424`, `55427`). Ubuntu Dev could
  reach all five ports.
- `catcht/scripts/local-supabase.mjs` now starts through a dedicated Docker network, inspects the
  effective addresses returned by `docker port`, and immediately runs the data-preserving
  `supabase stop` if any binding is not loopback. `npm run supabase:start` and the E2E runner share
  that path; ten focused tests cover creation, migration, reset, pgTAP, access failures and
  fail-closed cleanup. The E2E database reset and pgTAP helper carry the same network ID so
  recreated and one-shot containers retain internal DNS while the host-side loopback binding
  remains in force.
- Network and database-container discovery use exact-name, non-erroring Docker lists before their
  detailed inspections. This keeps genuinely absent resources distinguishable from Docker access
  failures even when a caller inherits rather than captures Docker stderr, as the GitHub E2E
  runner does.
- Docker Desktop currently ignores the network's loopback default because Supabase CLI 2.117.0
  supplies empty/wildcard host addresses explicitly. The guarded startup therefore rejects and
  stops the stack by design. The local schema, data and roles were dumped before migration.
- Fresh Ubuntu Dev probes confirm all five ports are now blocked and `docker ps` shows no running
  `car-hunt` containers. Local database/E2E checks remain unavailable on this host until the CLI
  can produce effective loopback bindings; CI remains the safe database/E2E verification path.

## Completed — private-schema privilege contract (2026-11-02)

- Supabase's hosted advisor reports the eleven `catcht` tables as lacking RLS, but a live
  privilege audit found zero schema usage, zero table privileges, and zero default privileges for
  `PUBLIC`, `anon`, `authenticated`, and `service_role`. `catcht` is intentionally outside the Data
  API and is reached only by the server's least-privileged direct-Postgres role.
- A new 13-assertion pgTAP contract discovers every private base table, proves that boundary, and
  verifies either runtime login when present. A static unit test also prevents `catcht` from being
  added to the Data API configuration without an explicit code change.
- The audit found and removed one historical privilege drift: production `mookmobile_app` retained
  `UPDATE` on append-only `digest_items` and `source_runs`. Migration
  `20261102030000_restrict_append_only_runtime_access.sql` revoked those grants after source review
  proved the app only selects and inserts them. The production login now has the exact expected
  eight-table update set and no delete privilege; login and source-health checks both return 200.
- RLS was not enabled. Doing so would change the direct application role's behavior and is neither
  needed for the current private-schema boundary nor safe without a separately designed policy
  migration.
- Local Supabase remains intentionally stopped by its fail-closed LAN-binding wrapper, so the
  database test is left for CI and for a future isolated loopback-safe local stack. The full 193-test
  unit suite and lint pass in the isolated worktree.
- The same verification pass upgraded Vitest `4.1.11` to `4.1.12`, closing its two moderate
  development-server/mock advisories. `npm audit --omit=dev` is clean. The complete audit still
  reports 16 moderate development-only package nodes in the ESLint/minimatch chain; npm offers only
  incompatible ESLint/Next-config downgrades, so that toolchain debt is recorded rather than
  applying a destructive automated fix.

## Overhaul (started 2026-10-10): Sprints 1 and 2 released, Sprint 3 decisions made

### Sprint 3: owner decisions (2026-10-11)

**The manual-car hunt is retired (ADR-024, PR #32).**
- Removed: the photo check, the Photo pending view, the Enthusiast lane and the Manual search
  option.
- Production data deleted after a private export: 6 searches, 15 listings, 12 matches, 9 photo
  results, 6 watch-list rows, 4 reports, and 1 unused invite.

**Lease caps raised** for the five models where the household lease recipient had no programs
under the old caps ($750 all-in, $4,000 due at signing):
- Lexus TX, Lincoln Aviator and Volvo XC90: $900 and $6,000.
- Mazda CX-90 and Toyota Grand Highlander: $800 and $5,500.
- Palisade and Telluride: unchanged.
- Applied with SQL that moved `updated_at` (ADR-020).
- The next OEM-program run (Mondays, and the 1st and 2nd of the month) uses the new caps.
- Whether MarketCheck carries those programs for this metro area is not yet known.

**MarketCheck stays on the free plan.**
- Only the $749-a-month Standard plan lifts the 100-mile radius. Basic, at $299 a month, adds calls
  but not radius.
- Auto.dev covers 100 to 250 miles.
- October was on pace for about 400 of 500 calls under the every-other-day cadence (PR #21).

**Still with the owner:**
- turn on "Confirm email" after checking the confirmation template;
- the three importer steps: Gmail filter import, ingest secret, and launchd job.

### Sprint 2: an app people can run themselves (released 2026-10-11)

**Edit searches and report frequency (PR #28, `7b1d9ad`).**
- Each saved search has Edit. Saving replaces its criteria for the owner and moves `updated_at`, so
  matches return after the next collection (ADR-020).
- The Reports page offers Daily, Every 3 days, Weekly, or Paused for the signed-in person. This
  amends ADR-021 decision 5.
- Verified in production: the Reports page shows the owner's current choice (Every 3 days), and all
  31 saved searches show Edit.

**Lighter overview, clean titles, photo fallback, short lease terms (PR #29, `682cf2b`).**
- Each lane in the overview shows its best twelve plus "See all N".
- The production home page dropped from 294 cards, 573 forms and about 77,500 characters of text to
  24 cards, 121 forms and about 19,400 characters.
- Dealer condition labels, odometer, colour and package tails are gone from titles, and a failed
  photo shows the placeholder.
- An active lease term under 12 months is `lease_terms_incomplete`.
- `main` CI on the combined #28 + #29 code passed.

**How AutoHunter works (PR #30, `5c08ce6`).** A signed-in guide at `/guides/how-it-works` covers
sources and their limits, how picks are chosen, report rules, deciding and editing, what to verify
before a deposit, and privacy. It is linked from the header and the report settings.

### Sprint 1 item 6: scheduled collection health (PR #27, `77a9b1a`): released 2026-10-11

- `/api/health/sources` answers `200 {"status":"ok"}` in production. It answers 503 "degraded" when
  MarketCheck, Auto.dev, OEM programs or NHTSA goes stale, fails, or stops finding anything.
- An uptime monitor polls it. Its placement is recorded in HomeLab `hosting/autohunter.md`.

### Sprint 4 item 2: collector resilience (PR #31, `109c958`)

- NHTSA requests retry once after a network error, a 5xx, or throttling.
- A collection whose sources all fail still writes its result and requests the digest, then exits
  non-zero, so GitHub marks the scheduled run failed.


Plan: [`docs/plans/2026-10-overhaul.md`](plans/2026-10-overhaul.md), from the 2026-10-10
requirements and quality audit.

### Items 2–4 and 7: market value, implausible prices, spread report picks (ADR-023): released 2026-10-10

**Deployed:**
- PR #26 merged as `bcea951`, and its Vercel production deployment succeeded.
- CI passed: collector, web, and database-and-e2e.

**Rescoring rollout (production, 2026-10-11 00:06 UTC):**
- `updated_at` was set on the 24 active used searches (ADR-020), so queues and reports trust only
  matches scored under ADR-023.
- Collection-only run `38097291092` (`ignore_cadence=true`) succeeded:
  - MarketCheck: 317 discovered, 181 accepted;
  - Auto.dev: 162 discovered, 45 accepted;
  - OEM programs: 22 discovered, 18 accepted;
  - NHTSA: 5 model groups.
- **Result:**
  - 226 matches were re-confirmed, 225 of them eligible.
  - All 225 have an estimate: 214 from same-trim comparables, 4 from the trim family, 7 from the
    whole model.
  - No eligible match carries an implausible price.
  - The score's correlation with price fell from +0.23 to +0.04. Its correlation with "percent below
    the estimate" is +0.90.
- **Top picks under the three-per-search rule:**
  - 2025 R1S Adventure, $57,294 against $67,650 (25 comparables, 15% below);
  - 2023 MDX Type S, $44,474 against $49,450 (10% below, 23 miles away);
  - 2022 SQ7 Prestige, $51,998 against $59,150 (12% below, 13 miles away);
  - a LYRIQ, a Q8 e-tron, a Taycan and an e-tron GT, each 13–18% below;
  - an Auto.dev Escalade at 24% below, flagged unusually low.
  - The high-mileage S560s that bogus MSRPs had promoted are gone from the top.


**Problem (audit):**
- No listing had a market estimate, so used-car value fell back to provider MSRP. That is often not
  the original sticker.
- Price changed the score for 72 of the owner's 537 eligible matches.
- One provider held 43 of the top 50 picks.
- Placeholder prices from $190 were eligible.
- One search could fill a report: 7 of the top 12 were R1S.

**Code:**
- At ingest, each used listing gets a market estimate from comparable listings already collected.
  The estimate is stored with its comparable count, basis and spread.
- A price below $1,000, or below 45% of its estimate, is ineligible as `price_suspect`.
- **Used score:**
  - 25 value points at market, plus or minus 2 per percent, from 0 to 50 (20 without an estimate);
  - mileage up to 15, distance up to 10;
  - provider MSRP scores new cars only.
- Cards and reports say "$X below similar cars (N compared)", and flag a price 20% or more below as
  unusual.
- A report takes at most three picks from one search while other searches have candidates.
- Migration `market_value_evidence` adds `market_comparables`, `market_basis`,
  `market_spread_percent` and a comparable-lookup index. It was applied to production before the
  merge as version `20261010235813`, and the file carries that version.

**Simulated on production data (read-only, 2026-10-10):**
- 534 of 537 eligible matches get an estimate, 525 of them from same-trim comparables.
- The new top picks sit 8–25% below comparable cars.
- Feature and family-fit scores are about equal across sources, so MarketCheck's remaining lead
  comes from distance: Auto.dev's median is 107 miles against MarketCheck's 67.

**Tests:**
- Unit cases: the estimator (trim keys, year and mileage adjustment, fallbacks, outliers, fitted
  rate), implausible prices, the market sentence, used and new scoring, the card and email lines,
  and pick spreading.
- pgTAP: the new columns, constraints and index.
- E2E: comparables plus a target and a placeholder go through the ingest API. The card shows the
  market line, and the placeholder never reaches the queue.

### Item 1: email-link sessions only (ADR-022): released 2026-10-10

**Deployed:**
- PR #25 merged as `54a944c`.
- Vercel production deployment `dpl_b3zthjCViAyWjrBrVa4EqfexS5JG` succeeded.
- Signed-out `/reports` and `/reports/<id>` now redirect (307) to `/login`; before, they returned 500.
- The owner's existing session still loads the dashboard: magic-link sessions keep their
  authentication methods through token refresh.

**CI:** collector, web, and database-and-e2e all passed, including both new stories on desktop and
mobile.

**Problem:**
- Hosted sign-up is open behind the invite hook, and it confirms new accounts automatically.
- A password sign-up with an invited, unclaimed address therefore received a confirmed session, and
  the app claimed the matching profile.
- An E2E story reproduced this against the local Auth stack before the fix: it landed in the app as
  the invitee.
- Production had one Auth user, the administrator, created by a magic link. No member invitation
  had been claimed.
- Separately, a signed-out visit to `/reports` or `/reports/<id>` returned a 500.

**Code:**
- `currentUser()` reads verified claims through `getClaims()`. It trusts a session only when every
  sign-in method is an email link or code.
- `requirePageUser()` sends signed-out report visits to `/login`.

**Tests:**
- Unit cases for the method rule and for `currentUser()`: refused password sessions, no claim, and
  the signed-out redirect.
- E2E: the anonymous story now covers both report routes. A new story registers an invited address
  with a password, presents that session, and confirms the invitation stays pending.

**Test tooling:**
- `E2E_PORT` lets local E2E use a free port; another project holds 3100 on the owner's Mac.
- The sign-in helper asks again from a fresh form when local Auth's one-link-per-second window
  refuses a back-to-back request, as a fast local run can.

**Owner step:** in Supabase Auth, open "Sign In / Providers", then "Email", and turn on "Confirm
email". First check that the "Confirm signup" template links to `/auth/confirm?…&type=signup`.

## Completed — reports every third day (2026-10-10)

**Request:** the owner asked for both report recipients to get a report every three days instead of
daily.

**Problem:** cadences longer than a day still used an elapsed-hours gate (ADR-018). Report runs
started between 09:55 and 15:24 Eastern from 2026-09-19 to 2026-10-10, so a 72-hour gate would have
pushed about half of all reports to a fourth day.

**Code (ADR-021):**
- Every cadence counts Eastern calendar days: `round(hours / 24)`, at least one. A recipient on a
  longer cadence is due once that many days have passed since their last delivered report.
- Daily recipients are unchanged. Quiet days still send nothing, with a check-in after seven.
- The email header reads "Your shortlist" and the archive "Reports", since neither is daily any more.
- `digestIsDue` is removed.

**Tests:** unit cases for a 72-hour and a 168-hour cadence on either side of the due date (the two
due cases failed before the fix), an email-copy case, and the report-archive E2E heading.

**Verified:**
- Locally: catcht 156 unit tests, lint, type check and production build all pass. pgTAP 39/39.
- Local E2E could not run. Another project's container holds port 3100, and outside CI Playwright
  reuses whatever server is already listening there.
- CI run `38082957666`: collector, web, pgTAP 39/39 and E2E 22/22.

**Deployed:**
- PR #24 merged as `f89ace3`.
- Vercel production deployment `dpl_89tVW98Ki47BC4dLXkZQfZFW9Crq` was READY and aliased to
  `autohunter.northglass.io` at 20:20 UTC.
- Login returns 200, and the digest endpoint refuses an unauthenticated request with 401.

**Data (production, 2026-10-10 20:21 UTC):**
- Both report recipients' `digest_cadence_hours` went from 23 to 72.
- Both last received a report on 2026-10-10, so the next can go out on 2026-10-13.

## Completed — a narrowed search stops trusting its old matches (2026-10-10)

**Problem:** the 2026-10-09 SQ7 Prestige edit (below) kept Premium Plus cars out of new collections,
but 40 Premium Plus matches judged before it stayed eligible. The review queue and reports trust
the verdict stored at ingest, and a listing stays current until it expires: three days for
Auto.dev, 14 days after the last sighting otherwise. One 2023 SQ7 Premium Plus was in the owner's
2026-10-10 report. Separately, re-ingest never refreshed a listing's stored trim or title.

**Data correction (production, 2026-10-10):** a one-off update scoped to that search set the 40
matches to `search_mismatch` with a score of 0. One 2024 SQ7 stays eligible: Auto.dev labelled it
"4.0T Premium Plus" on 2026-10-08 and "Prestige" on 2026-10-10. Confirm its trim with the dealer
before acting on it.

**Code (PR #23, ADR-020):**
- The review queue, the photo-verification queue and report candidates trust a match only if the
  collector re-confirmed it since the search's `updated_at`. Interested and ignored lists, and
  direct listing links, keep every decision.
- Every ingest refreshes trim and title. In production, 15 Auto.dev trims and 88 MarketCheck
  titles disagreed with their latest payload.
- Pausing and resuming a search, or reassigning its owner, hides its matches from the review
  queue and reports until the next collection that covers it.
- Criteria edits in SQL must set `updated_at = now()`.

**Tests:** three desktop/mobile E2E stories: a stale match stays out of the queue, an interested
decision survives the change, and a relabelled listing shows the trim and title it was last judged
on. The report query uses the same condition but has no automated test: reports send through
Resend, which E2E cannot capture. The local E2E ingest secret now meets the route's 32-character
minimum; before, no story could reach ingest.

**Verified locally:** catcht 152 unit tests, lint, type check and production build; pgTAP 39/39
with the new seed. E2E runs in CI.

**Deployed:** PR #23 merged as `30dccbc`.
- The test-only commit failed CI (run `38066566686`) on exactly the four new story runs.
- The merged branch passed (run `38067035777`): collector, web, E2E 22/22 and pgTAP 39/39.
- Vercel production deployment `dpl_Ei8ZGmbp6erHaMmptkNfAgBmfSCL` was READY at 16:23 UTC. Login
  returns 200 and the digest endpoint refuses an unauthenticated request with 401.

**After deploy:** 48 of the SQ7 Prestige search's 58 eligible matches were last confirmed before
its 2026-10-09 edit. They return as the collector re-confirms them: Auto.dev daily, MarketCheck
inventory every other day.

## Completed — lease feeds, provider pacing and quiet-day reports (2026-10-10)

**Problem:** the household's lease-only recipient got 53 reports from 2026-08-10 to 2026-10-09;
52 said "no new matches". ADR-018 records the four causes:
- The OEM lease query used an exact-ZIP filter. All 70 runs returned no programs, shown as healthy.
- The authorized lease-alert importer has not run since 2026-08-10.
- The 23-hour report gate skipped 3 of 16 days for every recipient, because the scheduled
  workflow starts four to nine hours late by a varying amount.
- Daily MarketCheck inventory exhausted the monthly allowance on 2026-08-17 and 2026-09-18.

**Changes (PR #21, after the dependency fix in PR #22):**
- **Collector:** OEM programs use the make-and-ZIP (metro area) endpoint. Per-source cadence:
  MarketCheck inventory every other day with four detail calls; OEM programs on Mondays and the
  1st and 2nd. The workflow has an `ignore_cadence` input for verification runs.
- **Reports:** no email on quiet days, and a weekly check-in after seven quiet days. Daily
  recipients get one report per Eastern date with no elapsed-hours gate. Each report lists only
  the recipient's sources, with per-source freshness and a "No provider results" state.
- **Dashboard:** the lease note no longer calls a stale or silent feed healthy. Members see their
  own sources.

**Verified locally:** collector 128 tests; catcht 152 unit tests, lint, type check and production
build. The new source-health and recipient queries ran read-only against production. Database and
E2E checks run in CI.

**Verified against the provider:** a collection-only run with `ignore_cadence` on this branch
(Actions run `38019842898`, 2026-10-10) found 22 OEM programs and accepted 18, the feed's first
results ever. All 18 are eligible active offers for the household's 2026 Palisade and 2027
Telluride lease searches. The other five searched models had no program within those searches'
monthly and due-at-signing caps.

**Deployed:** PR #21 merged as `1c7f6a3`. GitHub production deployment `6975501722` succeeded at
2026-10-10 03:24 UTC; the login route returns 200 and the digest endpoint refuses unauthenticated
requests. The next scheduled cycle is the first to use quiet-day reports.

**Still open (owner):** the lease-alert importer has not run since 2026-08-10.
- No Gmail filter labels new Leasehackr mail.
- A manual run of its trusted profile could not authenticate to the app. The likely cause is a
  legacy origin in the profile's environment: its cross-origin redirect drops the bearer token.
- It has no supported scheduler since Hermes retired (ADR-014 §4).

ADR-019 replaces the Hermes job with a launchd job and an `agent_fields` profile that pins the
canonical origin. A local probe against a mock app showed the importer, its Keychain lookup and
GOG's Gmail access all work. The profile and launchd job are staged for owner review; the owner
supplies the ingest secret to a dedicated Agent-vault item.

## 2026-10-10 dependency/security maintenance

CI's `npm audit` gate had failed on `main` since new advisories were published. Fixed:
- Next.js and eslint-config-next 16.3.6 to 16.4.0 (six Next.js high advisories).
- Sharp override 0.35.4 to 0.35.5.
- Transitive undici, source-map-js and brace-expansion through `npm audit fix`; the collector's
  brace-expansion likewise.

Production-only audits now report 0 vulnerabilities in both packages. `braces`
(GHSA-vfj7-8cjw-p6xm) has no patched release and is reached only through eslint-config-next's lint
plugin. It is the single exception in `.github/audit-allowlist.json`, expiring 2026-12-31.
SECURITY.md describes the gate. Verified: catcht 136 unit tests, lint and build on Next 16.4.0;
collector 120 tests; audit-gate tests 4/4.


## Completed — owner's SQ7 search narrowed to Prestige (2026-10-09)

**Owner request:** SQ7s within 250 miles, specifically the Prestige trim.

**Starting point:** the owner's existing active "Audi SQ7" saved search already covered a
250-mile radius, 2021–2025, up to $70,000 and 80,000 miles, with **any trim**.

**Change:** the search is now **"Audi SQ7 Prestige"**, with trim `Prestige`. Its area,
radius, years, limits, target price and priority are unchanged.

**How the trim is applied:**
- Both providers group this search with the owner's other Audi used searches, so the trim
  is applied after the fetch by `matchesTrim`, never as a provider query filter.
- Against today's provider labels, "Prestige" and "4.0T Quattro Prestige AWD 4dr SUV"
  match; "Premium Plus" and "4.0T Premium Plus" are excluded.

**Applied:** in production as a single-row update. A before/after hash of the other 37
saved searches is identical. No code, schema, provider budget or digest change.

**Matches before the change (today's collection):**
- **Prestige:** Auto.dev 38 (2021–2024, $41,000–$69,586, out to 223 mi); MarketCheck 19
  (2021–2023, $42,899–$65,977, within its 100-mile plan cap).
- **Premium Plus:** 41. New collections exclude them, but this edit did not: their matches kept
  the eligible verdict judged before it. See the 2026-10-10 correction above.
- Some cars appear from both providers.

**Same-day follow-up (owner):**
- The SQ7 Prestige year range is now **2021–2026**; MY2020 stays excluded.
- The owner's "Mercedes GLS 450" search is **deactivated** (`active = false`, not
  deleted). Queue and digest queries require an active search, so its matches drop out
  immediately.

Both rows changed in one statement. The other 36 saved searches hash identical before
and after. The owner now has 24 active searches.

## 2026-09-25 dependency/security maintenance

Next.js and matching ESLint configuration are now 16.3.6, Vitest 4.1.11,
Sharp 0.35.4 and collector adm-zip 0.6.1. Fresh npm audits: catcht 5 to 0,
collector 3 to 0 vulnerable dependency entries. Unit tests, lint and production
build passed; collector tests passed with its native SQLite binding rebuilt.
Database/E2E release checks remain unrun: their script resets local Supabase and
restarts its gateway, so they require a disposable test environment. No deploy.

## Completed — $40k S-Class searches including S580 (2026-09-08)

The owner's S560 and S450 searches now allow up to $40,000 asking price, retaining their
2018–2020 model years and lower preferred target prices. A new active S580 sedan search covers
2021–2025: the S580 starts with model year 2021, despite the requested 2020 lower bound.
All three use the existing area, 250-mile radius and provisional 120,000-mile discovery ceiling.
S580 targets $35,000 and prioritizes evidence for rear steering, assistance, cameras and seats.
Its gasoline/mild-hybrid feed descriptions are accepted, while S580e and wrong body/year/price/
mileage values are rejected. W222-only package assumptions are not copied to the S580.

The presets, queue shortcut and protected buying guide show the expanded hunt. S580 cards and
emails carry inspection checks for the 48-volt system, MBUX and suspension. ADR-017 records
separate bounded year-band queries for body-restricted searches, preserving one shared S560/S450
request and giving S580 its own. MarketCheck single-search queries include explicit trim aliases.
Provider request/detail budgets, authentication, schema and daily digest cadence are unchanged.

Release: [PR #14](https://github.com/Northglass-Labs/autohunter/pull/14) merged as `8be5df8`.
Vercel production `dpl_5x8JMGkYy3zxJM8G46AjtZkcNsYS` is READY at the canonical origin. Fresh
HTTP checks return 200 for login and redirect anonymous queue/guide requests to login. The initial
10-minute production error/fatal log query returned no entries. A before/after row hash confirms
all 35 unrelated saved searches unchanged; browser roles still have no private-schema access.

Fresh verification: 136 web tests, 120 collector tests, 39 pgTAP checks and all 18 real
Mailpit-backed desktop/mobile Playwright stories pass. Lint, production build and production/full
CI dependency audits pass with zero vulnerabilities. CI run
[34200601832](https://github.com/Northglass-Labs/autohunter/actions/runs/34200601832) passed every job.
Failing tests first reproduced the old ceiling, missing S580 preset/email checks and lost provider
query aliases. The mobile preset and guide were visually checked; local Supabase was stopped
with its data preserved in Docker volumes after verification.

Collection-only run [34201247661](https://github.com/Northglass-Labs/autohunter/actions/runs/34201247661)
succeeded; the digest step was skipped and no emails were sent. Both inventory providers queried
11 groups: MarketCheck accepted 163 candidates and Auto.dev 99. Fresh eligible S-Class matches:

| Search | Matches | Asking-price range |
|---|---:|---:|
| S560, 2018–2020 | 22 | $23,995–$37,995 |
| S450, 2018–2020 | 13 | $23,490–$38,995 |
| S580, 2021–2025 | 0 | No eligible match in this refresh |

Zero S580 matches is a result of this bounded inventory refresh, not a claim about the whole
market. MarketCheck's 100-mile plan cap remains visible despite the saved 250-mile radius;
Auto.dev completed successfully and authorized email inputs remain stale since August 10.
The new search remains active for future scheduled collections. Buyers should verify option
build sheets, current availability, condition and an itemized total price before pursuing a lead.

The earlier W222 checkpoint below is historical; this section supersedes its $25,000 limits and
initial four-lead count.

## Completed — W222 value hunt and product polish (2026-09-08)

Production: PR #12 (`ed630bf`) and the dealer-title follow-up PR #13 (`7496c0e`) are merged.
Vercel deployment `dpl_FY4aSwsHsUs4iXqUD9Z7Qoi3BFGG` is READY at
<https://autohunter.northglass.io>. Fresh HTTP checks return 200 for login and redirect anonymous
queue/guide requests to login. The post-deploy 10-minute production error/fatal log query returned
no entries; this is a bounded observation, not a claim of exhaustive production coverage.

Two owner-specific searches are active: 2018–2020 S560 and S450 used gasoline sedans, up to
$25,000 asking price, with a provisional discovery ceiling of 120,000 miles. They inherit the
owner's existing search area and 250-mile radius. AWD and RWD are eligible; coupes and S560e
hybrids are excluded. Ten desired features favor equipment worth investigating; no optional
package is required while descriptions remain incomplete. Other users' searches are unchanged.

Mercedes US brochures for 2018–2020 establish standard wired CarPlay/Android Auto and optional
Premium, Driver Assistance, Warmth & Comfort, AMG Line Exterior and High-End 3D audio. MAGIC BODY
CONTROL is unavailable with 4MATIC, and restricted to the S560 sedan in the 2019/2020 brochures.
The supplied blanket powertrain reliability ranking is not established by these sources. The
protected [buying guide](https://autohunter.northglass.io/guides/w222) records sources and inspection
steps. ADR-016 records body-style filtering and conservative equipment evidence. Generic adaptive
cruise plus lane-keeping text cannot establish lane centering; listing summaries only establish
expected equipment, and optional packages are never treated as factory-standard fitment.

The interface now has readable equipment controls, one-click presets, visible evidence and
S-Class inspection checks. HTML and plain-text emails include complete candidate details,
price changes, mobile-friendly actions and source freshness. Sources older than 48 hours cannot
appear healthy. URL-shaped dealer titles fall back to year/make/model/trim both during future
normalization and when existing queue/email records are read; original stored source titles are
preserved. Manual workflow dispatch defaults to collection only; the daily digest schedule is
unchanged and its next run will use the revised renderer.

The additive live migration is `20260908064749_w222_body_style`. Browser-facing anon and
authenticated roles still have no `catcht` schema access, and all 35 pre-existing searches remain.
Collection-only run [34197218704](https://github.com/Northglass-Labs/autohunter/actions/runs/34197218704)
passed with the digest step skipped: 10 groups per inventory provider, MarketCheck 132 accepted
and Auto.dev 94 accepted. Four eligible W222 leads were persisted:

| Lead | Asking price | Mileage |
|---|---:|---:|
| 2019 S560 | $23,995 | 106,778 |
| 2018 S560 | $24,600 | 100,234 |
| 2020 S450 | $23,490 | 106,442 |
| 2018 S450 | $23,790 | 84,053 |

The 2019 S560 dealer page independently corroborates its price, mileage and 4MATIC configuration.
Desired option packages remain unknown on these leads; phone integration has explicit detail
evidence. A build sheet, current availability, itemized total price, service history and independent
Mercedes inspection are the next buying steps. MarketCheck reports a 100-mile plan cap despite
the saved 250-mile radius; the UI exposes this coverage limit. Authorized email imports remain
stale since August 10. Today's inventory providers succeeded, superseding the old quota incident.

Fresh release verification: 133 web tests, 117 collector tests, 39 pgTAP checks and all 16 real
Mailpit-backed desktop/mobile Playwright stories pass. Lint and production build pass; both
production and full CI dependency audits report zero vulnerabilities. PR #13 CI run
[34197776587](https://github.com/Northglass-Labs/autohunter/actions/runs/34197776587) passed all jobs.
Desktop/mobile preset, guide and synthetic email layouts were inspected. This refresh sent no
email; email delivery was exercised only in local Mailpit tests.

The private dashboard entry for the app is recorded in HomeLab `hosting/autohunter.md`.

Historical checkpoints below preserve earlier diagnoses. Use the completed checkpoint above for
the current release state.

## Historical incident — MarketCheck quota exhaustion (2026-08-17; healthy again 2026-09-08)

- Evidence: the 2026-08-17 cycle ran dry mid-flight (inventory succeeded with 157 accepted, then
  the incentives adapter hit `rate_limited` two calls in); every scheduled cycle since Aug 18
  dies `rate_limited` on its first request. No MarketCheck ingest since Aug 17 10:48 UTC; the
  remaining 146 MarketCheck listings expire ~Aug 21 10:48 UTC. Auto.dev (154 listings) and NHTSA
  remain green, so the queue degrades to single-source rather than going dark. Listing expiry is
  deliberate truth-keeping and is not being extended.
- Probable cause: the 2026-08-15 `detailFetchLimit` raise (3→20; ~40 provider calls/day) plus
  five same-day verification cycles (~200 calls) overran the plan's monthly window.
- Mitigation shipped: `detailFetchLimit` lowered to 8 (≈28 calls/day ≈ 870/month), which still
  converges the remaining unenriched queue in ~2–3 weeks via the enriched-skip list. Service
  resumes automatically when the provider window resets; do not dispatch manual cycles while the
  source is `rate_limited` (each attempt burns ~2 calls and cannot succeed).
- Operator actions: read the actual plan tier, usage, and reset date off the MarketCheck
  dashboard (agents cannot see it) and adjust `detailFetchLimit` to the plan's real headroom or
  upgrade the plan if 20-detail velocity is wanted. Still outstanding alongside: the 1P
  Environment `APP_URL` fix (email imports stuck since Aug 10) and the Auto.dev key rotation
  (due Aug 16).

## Follow-up checkpoint (2026-08-16)

- This checkpoint records a diagnostic pass performed against `6fdc59b`, when `main` was clean and
  no application behavior had changed. It then merged as part of PR #9 (`0e0ae12`), which does
  change behavior: failed email import cycles now post a visible `email_alert` source run with a
  stage-coded reason instead of exiting silently.
- The Auto.dev starter key has not been rotated yet. Current provider documentation requires the
  developer dashboard, and no controllable browser session was available. Agent-vault health is
  ready and no credential value was read, copied, or changed.
- The authorized Gmail boundary is healthy: GOG v0.34.0 opened its file keyring, exchanged the
  stored OAuth refresh token successfully, and found four messages under the bounded
  `AutoHunter/Lease Inputs` query without exposing or persisting their bodies.
- A timestamped `autohunter-production-email-importer` run at 2026-08-16 04:07:38 UTC produced a
  production `308` followed by `401` on `/api/collector/config`. The canonical route does not
  redirect, so this is positive evidence that the trusted Environment's non-secret `APP_URL` still
  targets a predecessor hostname; the redirect drops the authorization header before the canonical
  request. The profile's integrity pins and Environment health check both pass.
- No new `gog-authorized-email-v1` source-run row was written; the latest production row remains
  2026-08-10 08:24:01 UTC. Resume by unlocking 1Password, confirming and replacing only `APP_URL`
  with `https://autohunter.northglass.io`, then rerun the importer and verify a fresh source-run row.
  Separately connect an authenticated Auto.dev dashboard session to rotate the exposed key and
  replace it in GitHub Actions and the scoped Agent-vault item without moving it through chat.

## Session checkpoint (closed 2026-08-15)

- Queue controls, swipe decisions, Auto.dev enablement, and Taycan coverage shipped through PR #6
  (`c14f7c6`); the wording-only follow-up PR #7 left `main` at `8cced4c`. Final main CI run
  `31876685707` passed collector, web, database, and desktop/mobile browser jobs.
- Vercel reports the canonical production deployment ready. Anonymous `/` redirects to `/login`,
  `/login` returns HTTP 200, and the post-deploy production error scan found zero errors.
- Hosted Supabase has exactly one active Porsche Taycan target. Collector run `31875578317`
  completed 29 searches and ingested 232 candidates; Auto.dev remained healthy and the run sent no
  email.
- Resume with credential hygiene: rotate the Auto.dev starter key exposed in the interrupted chat,
  then update both GitHub Actions and the scoped Agent-vault item. No macOS reminder was created
  because Reminders access remained `Not determined`; the rotation deadline is 2026-08-16.
- After rotation, obtain positive Gmail-import evidence. The 1Password Environment health check is
  healthy, but production still has no `gog-authorized-email-v1` source run newer than 2026-08-10.
- Session cleanup moved regenerated Next.js and Playwright output to Trash, pruned stale remote refs,
  and removed four local branches whose PRs were already merged. Dependency caches and unrelated
  running services were preserved.

## Queue controls and source coverage (2026-08-15, third pass)

- Added shareable queue price caps with separate purchase-price and effective-monthly lease
  boundaries. Malformed URL values are rejected, missing prices do not slip through an active cap,
  and unlike economics are never compared.
- Added touch and pointer review gestures in the Finds and Pending queues: right records
  Interested and left records Pass through the existing authenticated disposition action. Vertical
  scrolling, links, forms, and already-decided queues remain unaffected; the visible buttons stay
  available as the accessible fallback.
- Stored the Auto.dev starter credential in the scoped Agent vault and GitHub Actions secret store
  without entering repository files or command arguments. Hosted cycle `31875249120` then proved
  the adapter live: 9 searches, 163 discovered rows, and 74 accepted rows.
- Added an active Porsche Taycan target matching the existing Audi e-tron GT boundary (used,
  2022-2025, $70,000 cap, $50,000 target) through an additive production migration. Hosted cycle
  `31875578317` completed all 29 searches, discovered and ingested 232 accepted candidates across
  licensed sources, and sent no email; no in-boundary Taycan match was available in that snapshot.
- The previously failing 1Password Environment health check is healthy again. The fixed email
  profile was invoked, but its contract intentionally returns no child status and production still
  has no newer `gog-authorized-email-v1` row than 2026-08-10, so the importer remains unverified.
- Fresh verification: collector 103/103; web 126/126 unit tests, ESLint, TypeScript and optimized
  build; 31/31 pgTAP assertions; 14/14 Playwright desktop/mobile stories; both production
  dependency audits report zero vulnerabilities. Desktop and mobile price-filter layouts were
  also reviewed from fresh screenshots.

## Deal-browser UI and evidence persistence (2026-08-15, second pass)

Owner feedback after first phone login: the dashboard buried the deals and feature evidence still
read as failed. Root causes and fixes (ADR-015 addendum):

- The ingest upsert overwrote stored feature evidence every cycle, so detail-confirmed equipment
  reverted to `unknown` the next day. Ingest now merges per feature key: persisted higher-ranked
  evidence survives unless the fresh inference is itself detail-enriched.
- The collector re-spent its detail budget on the same cheapest listings. The collector config now
  serves `enrichedListingIds`, the MarketCheck adapter skips them, and production
  `detailFetchLimit` rose from 3 to 20 (the adapter's long-standing clamp ceiling), so the whole
  active queue converges to detail-grade evidence within days.
- The dashboard was rebuilt as a deal browser: slim header, tap-through filter chips (queue, lane,
  offer kind, per-model chips derived from the owner's saved searches, sort — no form submits),
  compact cards with named confirmed/expected feature chips and a collapsed "Evidence & checks"
  drawer, and an explanatory note when the lease lane has no active offers instead of a blank gap.
- Verification: collector 103/103; web 122/122 unit, ESLint, TypeScript + build, 30/30 pgTAP,
  12/12 Playwright desktop/mobile stories; desktop and mobile screenshots reviewed.

## Feature-evidence coverage sprint (2026-08-15)

- Repaired the local `car-hunt` → `autohunt` folder-rename fallout: 1pass-agent-plugin profile
  working directories and stale integrity pins were re-pointed and re-pinned to reviewed `main`
  content, the superseded `dev.car-hunt.email-alert-importer` and `dev.catcht.collector`
  LaunchAgents were booted out and archived, and the local Supabase kong/edge containers were
  recreated so their bind mounts leave the dead path. Repo, remotes, Vercel, DNS, and the daily
  GitHub Actions cycle were unaffected.
- Added the `provider_summary` evidence tier per ADR-015: feature patterns now run over provider
  search-response text (dealer headings, summary option arrays, Auto.dev retail descriptions) and
  can mark equipment `expected` on every accepted listing in the first pass. `confirmed` remains
  detail-evidence-only and the ingest contract now rejects confirmed evidence from any other
  source.
- Fixed dropped MarketCheck search-response fields: `std_seating`, root-level `carfax_1_owner`,
  `carfax_clean_title`, `exterior_color`, `interior_color`, and `dom` now populate seating, owner,
  title, color, and days-on-market intelligence without a detail fetch.
- Replaced the expected-equipment rule ladder with the exported declarative
  `EXPECTED_EQUIPMENT_RULES` table and extended precise factory-standard coverage to the lease
  targets (Lexus TX, Grand Highlander, CX-90, Telluride, Palisade, Aviator), SQ7, GV80, XC90
  Pilot Assist, MDX Type S, TX 500h Dynamic Rear Steering, and 2021+ GLS surround view.
- Broadened ADAS recognition: BlueCruise and ProPILOT Assist 2.x are hands-free when explicitly
  evidenced; bare ProPILOT Assist, Travel Assist, InnoDrive, and Active Driving Assistant Pro are
  hands-on lane centering; verified BMW package codes ZDH/ZDY/5AU decode alongside 2VH.
- `required_features` is now a real eligibility gate with the visible reason
  `required_feature_missing` (satisfied by confirmed or expected evidence; benchmarks and market
  signals stay visible). All stored searches currently have empty required features, so behavior
  changes only when an owner opts in.
- The MarketCheck detail budget now targets upgrade value (summary-expected features first) instead
  of cheapest-first, so the three daily detail fetches land where they can newly confirm equipment.
- Verification for this sprint: collector 102/102 tests; web 116/116 unit tests, ESLint,
  TypeScript + production build, 30/30 pgTAP assertions, 12/12 desktop/mobile Playwright stories;
  both production dependency audits report zero vulnerabilities.

## Active objective (historical, from August 2026; the product has been live since the cutover)

Publish the private vehicle-intelligence product as **AutoHunter**, a Northglass Product, at
`https://autohunter.northglass.io`. It must provide invited users independent magic-link sessions,
owned searches, review queues, dispositions, report archives, and email reports over shared
canonical inventory. Scheduled inputs must be licensed or user-authorized and must report coverage
truthfully.

## Completed

- Recovered the paused predecessor lease watcher and extracted its useful report structure:
  bottom line, new or changed offers, normalized effective monthly cost, caveats, signed benchmarks,
  watch items, and source health. Its generative browsing runtime remains disabled.
- Recorded the accepted private multi-user design in ADR-011 and the AutoHunter/source architecture
  in ADR-012.
- Added invite-only Supabase magic links, active-profile claiming, per-user searches and matches,
  independent decisions, per-user digest history, administrator invitations, and ownership
  reassignment while keeping the `catcht` application schema server-only.
- Rebuilt the responsive application and email surfaces with the AutoHunter identity and exact
  endorsement `a Northglass Product`.
- Promoted the in-app `A`-road-destination mark into a tested, editable identity kit with a
  standalone adaptive symbol, wordmark, horizontal lockup, square app icon, explicit 16/32 favicon
  variants, and separate endorsement guidance. Install metadata now uses the canonical app icon.
- Added report history and report detail pages. Report reads constrain both profile and report ID;
  cross-user IDs return 404.
- Separated lease intelligence into active offers, signed benchmarks, and market signals. Effective
  monthly math models first payment, acquisition fees, nonrefundable drive-off, refundable deposits,
  term, mileage, and tax treatment explicitly.
- Added licensed MarketCheck inventory, Auto.dev inventory, and MarketCheck OEM-incentives adapters,
  plus a dedicated-label GOG importer. A canonical vehicle can attach to several users' searches
  without duplicating their decisions.
- Verified the GOG importer against the real labeled Gmail format. It separates multiple reference-
  style links into distinct offers, keeps economics local to each offer, unwraps approved mail
  redirects, strips tracking parameters, and rejects mailbox, asset, homepage, and category links.
- Retired the tracked eight-row predecessor SQLite cache after recording its useful lease/finance
  field model in ADR-012. AutoHunter Postgres is the only live product data store.
- Audited production role provisioning and added the missing least-privilege grants for profiles,
  per-search matches, and per-user decisions, with a regression test.
- Hardened feature evidence so generic adaptive cruise is not mistaken for lane centering or
  hands-free driving. Manufacturer/package evidence remains confirmed, expected, or unknown.
- Added bounded first-party NHTSA crash-rating and model-year recall context. It shares results by
  model group, stores only minimal campaign facts, preserves unrated status, and leaves specific
  open-recall determination to the linked official VIN check.
- Replaced primary runtime, package, scheduler, template, and public documentation names with
  AutoHunter. Historical database identifiers remain only where migration compatibility requires
  them.
- Applied every additive production migration, including lease roles, NHTSA context, private
  multi-user ownership, legacy least-privilege role compatibility, and the jitter-tolerant daily
  digest cadence.
- Configured three active private profiles. Two profiles have reports enabled; the third remains
  disabled until its owner opts in. A household member's seven lease searches and recovered
  authorized market signal are in that member's own queue.
- Configured hosted Supabase Auth, branded templates, the invite hook, canonical redirect origin,
  custom SMTP, and the verified `carhunt@northglass.io` sender.
- Deployed the Vercel application as `autohunter`, attached Cloudflare DNS, and verified
  `https://autohunter.northglass.io` as the canonical HTTPS origin.
- Consumed a real administrator magic link and verified the authenticated production dashboard.
  Sent and rendered one administrator-only production report from the Northglass sender; its run is
  durably recorded as sent with 12 fresh finds.
- Installed the pinned read-only GOG bridge, created the dedicated Gmail label, and replaced the old
  mailbox runtime with an integrity-pinned fixed profile. A successful 45-day import found five
  authorized messages and accepted one correctly classified market signal without persisting raw
  mailbox content.
- Added a narrow Hermes schedule for the fixed mailbox-import profile. The predecessor Leasehackr
  and former-name jobs remain paused and are explicitly named `SUPERSEDED`.
- Made scheduled digest responses aggregate-only. Per-profile identifiers and mail-provider message
  IDs remain in the private report store and can no longer flow into public scheduler logs.
- Renamed the predecessor Camoufox commands as `legacy:*` migration utilities and made them exit
  before config access or browser launch unless the operator records the exact written-permission
  attestation. The licensed and authorized `platform:*` path is unaffected.
- Verified the prompt-free Agent-vault service-account paths for Codex, Claude, and Hermes. The
  separately scoped project-Environment health check passes, although its mapped-profile launcher
  still fails closed; AutoHunter production no longer depends on that launcher. Claude's Cloudflare
  API and documentation bindings are connected read-only, while optional write-capable bindings
  remain denied.
- Published the reviewed tree to the public `Northglass-Labs/autohunter` repository with a clean
  root history, Northglass-only commit identity, secret scanning, push protection, Dependabot,
  private vulnerability reporting, and hardened merge settings. The predecessor's private history
  remains only in its private repository and local archive refs.
- Installed all four required GitHub Actions secrets. The non-exportable Vercel capabilities were
  rotated and synchronized in memory; the licensed MarketCheck key crossed from the predecessor
  repository only as one-time RSA-OAEP ciphertext, and the temporary migration workflow was then
  removed.
- Connected Vercel to `Northglass-Labs/autohunter` on `main` and set the Git production root to
  `catcht`.
- Tightened the database/collector contract so every saved search has a five-digit ZIP. The
  regression first failed against the legacy lease rows, the private production lease location was
  populated without entering the public repository, the additive migration was applied, and all 30
  pgTAP assertions now pass.
- Ran two consecutive canonical hosted cycles (`31376071369`, `31376216288`). Each completed 34
  searches, normalized 168 MarketCheck matches, and completed NHTSA enrichment. The immediate
  retry kept the store at 165 canonical rows and created no second digest run; both enabled profiles
  were correctly `not_due`.
- Added permanent canonical-origin redirects for the three predecessor hostnames so historical links
  move to `autohunter.northglass.io` without preserving the predecessor's identity.
- Added a supersession notice to the private predecessor repository, disabled its scheduled
  collector, and archived it. HomeLab now records AutoHunter and ADR-055 as the current production
  boundary.

## Fresh complete local verification

- Web unit/integration: 126 tests across 33 files pass, including the queue-cap and swipe-decision
  contracts, exported identity contract, and aggregate-only digest response contract.
- Local database: every migration applies from empty state; 31 pgTAP assertions pass, including the
  Taycan target, search-ZIP contract, 23-hour cadence, and hosted-advisor foreign-key index.
- Browser E2E: 14 desktop/mobile stories pass, including a real swipe disposition, shareable price
  caps, real Mailpit magic links, anonymous
  redirects, sign-out, queue actions, search creation, invitation, ownership transfer, real HTTPS
  images/links, report archive, and cross-user isolation.
- GitHub CI requires those database and browser stories in addition to unit, lint, build, and
  dependency gates. Actions are commit-pinned and checkout credentials are not persisted. Final
  main run `31383917236` passed all three web, collector, and database/browser jobs on production
  commit `cb8805f5040a4b8dfbfecf51383e4dddba5c630c`.
- Next.js lint, TypeScript, and optimized production build pass.
- Collector: 103 tests pass, including the Taycan catalog target, fixed 45-day authorized-mail
  lookback, feature-evidence enrichment, and both sides of the fail-closed legacy-browser
  permission gate.
- Production dependency audits for both packages report zero known vulnerabilities.
- A sealed standard repository security review found one low-severity privacy issue in the digest
  completion payload: per-profile and mail-provider identifiers could reach public Actions logs.
  The response is now aggregate-only, a regression test proves the private values stay absent, and
  provider state still persists privately for idempotency and report history.
- Fresh scans of the exact 209-file publishable working tree report zero Gitleaks findings. Semgrep's
  JavaScript, TypeScript, and OWASP Top Ten rules scanned 189 applicable files with zero findings and
  zero scan errors.
- Hosted Supabase advisors report zero security errors. The actionable missing foreign-key index is
  fixed in production; remaining performance notices are expected unused-index information for a
  young low-volume database. Password-leak and multiple-MFA warnings do not apply to the deliberate
  passwordless one-time email-link surface.

## Verified production state

- The additive migrations are applied to the existing Supabase project. The private application
  role is least-privilege; deletion and Auth-token mutation attempts are denied. Its historical
  internal identifier remains only because the encrypted production URL cannot be reconstructed.
- At the final 2026-08-10 cutover audit, the dashboard retained 182 canonical licensed listings,
  all with source links and 181 with a primary listing photograph, plus per-user matches and
  source-health evidence. Treat these as a dated snapshot and query production before quoting a
  current inventory count.
- The canonical origin is monitored against the production revision; see HomeLab `hosting/autohunter.md`.
- Anonymous `/` redirects to `/login`; the login page returns 200; collector, ingest, and digest
  routes reject missing machine credentials; security headers are present.
- A browser accessibility audit found no WCAG A/AA violations. One automated contrast check remains
  inconclusive because the branded background is a gradient and is covered by visual review.
- The Gmail bridge and report trigger are independently idempotent. Product data remains in the
  private Postgres schema; mailbox message bodies and identities are not copied into AutoHunter.

## Operational follow-ups as of August 2026 (historical; not re-verified)

Each item below is dated to August 2026. Re-verify before acting on one. The ones still known to be
open are in "Where things stand (2026-12-05)" at the top.

1. GitHub Actions now owns the daily 10:17 UTC collection cycle. Treat a missing or stale source run
   as an incident; do not re-enable the archived predecessor schedule.
2. Auto.dev is live alongside MarketCheck. The starter key was exposed in the interrupted chat and
   its 2026-08-16 rotation is still pending because the provider dashboard was not available to the
   agent. Replace it in both GitHub Actions and the scoped Agent-vault item after the interactive
   provider rotation. The attempted macOS reminder was not created because Reminders access
   remained `Not determined`. OEM incentives currently return healthy empty results.
3. One photo-verification item still reports `customer_verification_required`. Inventory, queues,
   and reports correctly continue without treating it as verified equipment evidence.
4. The recurring 1Password desktop prompt is isolated to the optional legacy desktop CLI
   integration. Disabling that setting requires a fresh explicit user confirmation; unattended
   Codex, Claude, and Hermes paths no longer rely on it.
5. The 1Password Environment and GOG OAuth checks are healthy, but a timestamped fixed-profile run
   produced `308` then `401` at the collector-config boundary. Confirm that the Environment's
   non-secret `APP_URL` is canonical, correct it if it still names a predecessor host, then keep the
   Gmail importer on the follow-up list until an operator-observed run records a new
   `gog-authorized-email-v1` row in `catcht.source_runs`.

## Operating boundaries (still current)

- No direct Leasehackr, Cars.com, CarGurus, TrueCar, AutoTempest, or Autotrader extraction without
  current written permission or a licensed feed.
- Missing credentials, plan limits, policy refusals, parser drift, and stale data remain visible in
  source health.
- The first external email goes only to the administrator. Scheduler retries and report delivery
  must prove idempotent before broader delivery.
- No personal email, private location, mailbox content, credential, or secret-shaped value may enter
  the public repository, logs, browser bundle, persisted listing URLs, or documentation.
