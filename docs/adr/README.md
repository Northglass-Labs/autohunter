# Architecture decision records

Status is read from each record's front matter. A superseded record names the one that replaces it.
Numbers 001 to 004, 026 and 027 have no file in this repository.

| ADR | Title | Status |
|---|---|---|
| [005](005-catcht-standalone-architecture.md) | Catcht is standalone and scheduler-neutral | superseded by ADR-007 |
| [006](006-1password-environments-runtime-boundary.md) | Mookmobile keeps project secrets in 1Password Environments | superseded by ADR-012 |
| [007](007-car-hunt-offer-platform.md) | Car Hunt uses a unified offer model and policy-aware source adapters | superseded by ADR-012 |
| [008](008-marketcheck-credential-and-photo-boundary.md) | Keep MarketCheck credentials out of persisted URLs | accepted |
| [009](009-vin-correlation-and-keyless-vision.md) | Correlate exact VINs and keep photo verification optional and keyless on Vercel | accepted (photo verification superseded by ADR-024 on 2026-10-11) |
| [010](010-family-vehicle-intelligence-and-source-compliance.md) | Family vehicle recommendations use evidence-backed features and authorized sources | superseded by ADR-012 |
| [011](011-private-multi-user-auth-and-data-ownership.md) | AutoHunter uses invite-only Supabase Auth with normalized per-user ownership | accepted |
| [012](012-autohunter-product-and-source-architecture.md) | AutoHunter is an invite-only Northglass vehicle intelligence product with evidence-first collection | accepted (open production validation and predecessor scheduler ownership superseded by ADR-014) |
| [013](013-nhtsa-safety-evidence.md) | AutoHunter adds bounded first-party NHTSA safety evidence without bulk VIN lookup | accepted |
| [014](014-production-cutover-and-scheduler-ownership.md) | AutoHunter production separates licensed collection from authorized mailbox import | accepted |
| [015](015-feature-evidence-coverage.md) | Feature evidence gains a summary tier, a required-feature gate, and upgrade-targeted enrichment | accepted |
| [016](016-w222-search-and-equipment-boundaries.md) | W222 value searches use explicit body restrictions and model-specific package evidence | accepted (the $25,000 preset ceiling superseded by ADR-017) |
| [017](017-s580-generation-and-query-boundaries.md) | S580 searches keep generation and provider result boundaries explicit | accepted |
| [018](018-lease-feed-pacing-and-quiet-day-reports.md) | OEM lease programs are queried by metro area, metered providers are paced, and quiet days send no report | accepted |
| [019](019-lease-importer-host-schedule.md) | The lease-alert importer runs from a launchd job through an operator-installed agent_fields profile | accepted (installation pending owner review) |
| [020](020-matches-reconfirmed-after-search-changes.md) | Review queues and reports trust a match only after the collector re-confirms it under the search's current definition | accepted |
| [021](021-report-cadence-counts-calendar-days.md) | A recipient's report cadence counts Eastern calendar days, however long it is | accepted |
| [022](022-email-link-sessions-only.md) | The app trusts only sessions that an email link created | accepted |
| [023](023-market-value-from-comparable-listings.md) | A used car's value is measured against comparable listings AutoHunter has collected | accepted |
| [024](024-retire-the-manual-car-hunt.md) | Retire the manual-car hunt and its photo check | accepted |
| [025](025-source-control-ebay-deletion-worker-and-bind-its-secret.md) | Source-control the eBay deletion callback and bind its verification token as a secret | accepted |
| [028](028-dependency-supply-chain-and-delivery-gates.md) | Keep unreviewed dependency code away from deployment secrets, and gate merges on zero known vulnerabilities | accepted |
| [029](029-dependabot-web-app-updates-merged-by-a-guarded-job.md) | Merge Dependabot's passing patch and minor web app updates by a guarded CI job, and check every action pin | accepted |
