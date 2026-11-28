# Security policy

## Supported version

AutoHunter is an actively maintained private product. Only the current `main` branch and canonical
production deployment are supported.

## Reporting a vulnerability

Please report suspected vulnerabilities privately to `hello@northglass.io`. Do not include active
credentials, personal mailbox content, household data, or production records in the report, and do
not open a public issue for an undisclosed vulnerability.

AutoHunter does not run a public bug-bounty program. Please avoid destructive testing, denial of
service, automated account creation, access-control bypass attempts against other users, or source
collection outside the documented licensed and authorized boundaries.

## Product boundary

The public source repository contains no production credentials or household identities. Hosted
configuration, invite records, mailbox authorization, and provider entitlements live in scoped
platform or credential stores. A cloned repository is not a production instance and receives no
access to Northglass infrastructure.

## Dependency gates

A merge to `main` deploys production, so CI is the release gate (`docs/DELIVERY.md`, ADR-028).

- **Known vulnerabilities.** CI fails on an npm advisory at any level, in every package. Production
  dependencies are audited with no exceptions (`npm audit --omit=dev`). The full audit runs through
  `.github/scripts/audit-gate.mjs`, which accepts only entries in `.github/audit-allowlist.json`.
  Each entry names one package directory, one advisory and one package, gives a reason, and
  expires at most 90 days ahead, after which it blocks again; an entry whose advisory is no longer
  reported fails until it is removed. An exception can cover only a lint or test tool with no
  patched release: the gate refuses one for any package the lockfile shows reachable from a
  production dependency or from a tool that runs in the production build or a deploy.
  `.github/workflows/audit.yml` runs the same audits daily on `main`.
- **Install scripts.** Each package's `.npmrc` sets `ignore-scripts=true`, and Vercel's install is
  pinned to `npm ci --ignore-scripts`, so no dependency's install script runs in Vercel's install,
  CI, the scheduled collector, or on a workstation. `.github/scripts/install-scripts.mjs` fails CI
  when a lockfile gains an install script that is not reviewed in `.github/install-scripts.json`,
  or when a dependency is not an npm registry release with an integrity hash.
- **Unreviewed updates.** Vercel never builds Dependabot's branches (`catcht/vercel.json`), so
  third-party code is not built with deployment secrets present before a person merges it.
  Dependabot waits three days after each release and never merges anything itself.
