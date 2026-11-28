---
title: Keep unreviewed dependency code away from deployment secrets, and gate merges on zero known vulnerabilities
status: accepted
date: 2026-11-28
---

# ADR-028: Keep unreviewed dependency code away from deployment secrets, and gate merges on zero known vulnerabilities

## Context

A merge to `main` deploys the web app to production through Vercel's Git integration, and Vercel
builds every other pushed branch as a preview with the project's Preview environment variables. On
2026-11-27 three gaps were found:

- Vercel built Dependabot's pull requests 41 and 42 as previews: third-party code nobody had
  reviewed yet, built with deployment secrets present.
- Vercel's install ran dependency install scripts with the deployment's variables present, while
  CI's database job and the scheduled collector already installed with scripts off.
- The README requires both packages to audit at zero known vulnerabilities before a deployment,
  but CI blocked only high and critical advisories. Three moderate advisories (Dependabot alerts
  34, 38 and 39) reached production behind green checks, and a withdrawn advisory's exception
  stayed in the allowlist.

## Decision

1. `catcht/vercel.json` turns Vercel deployments off for Dependabot's branches, including names
   with a dot segment, which minimatch's `**` skips. Every other branch keeps its preview and
   `main` keeps deploying. A test applies Vercel's documented matching rules to real branch names.
2. Each package directory's `.npmrc` sets `ignore-scripts=true`, and `catcht/vercel.json` pins
   Vercel's install to `npm ci --ignore-scripts`. Every package that declares an install script is
   listed in `.github/install-scripts.json` with the reason it works without it, and CI fails when
   the lockfiles and that list disagree, or when a dependency does not come from the npm registry
   with an integrity hash.
3. CI fails on a known vulnerability at any level. An exception is dated, directory-scoped and at
   most 90 days long, stale or malformed exceptions fail, and none may cover a package that runs
   where production secrets are: anything reachable from a production dependency, the web app's
   build tools, or the Worker's build and deploy tools. A daily workflow runs the same audits on
   `main`.
4. Dependabot proposes grouped updates weekly after a three-day cooldown, never merges anything,
   and lists each held major with its date and reason. There is no automatic merge job, because
   a merge deploys.
5. A database migration is applied only after an encrypted logical dump, a byte readback and a
   disposable restore proof exist (`docs/DELIVERY.md`).

## Consequences

- A Dependabot update is checked only by CI before it merges; its first Vercel build is the
  production build of the merge, and a failed build leaves the previous deployment serving.
- A dependency that starts to need its install script fails CI until someone reviews it, instead
  of breaking silently or running with secrets present.
- A newly published advisory, even a moderate one in a development tool, blocks every pull
  request until it is fixed or, for a lint or test tool only, given a dated exception, and the
  daily audit reports it within a day.
- Updates held for compatibility are visible in `.github/dependabot.yml` and `docs/DELIVERY.md`
  and must be revisited by their stated condition.
