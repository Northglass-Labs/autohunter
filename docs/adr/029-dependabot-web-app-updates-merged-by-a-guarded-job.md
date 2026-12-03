---
title: Merge Dependabot's passing patch and minor web app updates by a guarded CI job, and check every action pin
status: accepted
date: 2026-12-03
---

# ADR-029: Merge Dependabot's passing patch and minor web app updates by a guarded CI job, and check every action pin

## Context

ADR-028 made every merge pass a zero-vulnerability gate and kept unreviewed dependency code away
from deployment secrets; a person merged every update, Dependabot's included. The estate's
automation baseline (HomeLab's estate plan, wave 3; HomeLab ADR-112), approved by the owner on
2026-12-03 as an autonomous updating and patching pipeline for every app, asks for daily grouped
updates with a three-day cooldown and for passing patch and minor updates to merge without a
person, with every action pin checked.

A merge deploys the web app (`catcht/`) through Vercel's Git integration. The collector is not
deployed but runs daily from `main` with five secrets in the `collector` environment, so a merged
collector dependency runs with them at its next run. The Worker is deployed by hand with Wrangler.

## Decision

- The app template's merge job (through Pitterpat's and Can We Eat That's ports) admits
  Dependabot's web app branches alone. It merges a passing patch or minor update after every other
  job, with no version below 1.0, unchanged maintainers and a complete description, changing no file
  but `catcht/package.json` and `catcht/package-lock.json`, tested on the current `main`. It holds
  for the estate's daily run the build toolchain (Next.js, React, TypeScript, Tailwind and PostCSS),
  everything it runs, and any indirect update, read from the lockfile as data.
- The collector's, the Worker's, the workflows' checks' and the Actions' updates are never admitted:
  the collector's code runs with its secrets, and the Worker's toolchain deploys with Wrangler.
- Every action is listed with a minimum version and checked online (`action-tags`): its tag is its
  commit, and GitHub's advisory database has nothing for its version. The collector's `collect` job,
  the one job that can see secrets, is pinned whole by its digest.
- Dependabot runs daily for every package, the workflows' own checks and the Actions.
- A `main` ruleset requiring the six CI checks is proposed in `docs/DELIVERY.md` for the coordinator
  to apply.

## Consequences

- A passing patch or minor update of a web app library reaches production with nobody acting, a few
  minutes after its CI; it still passes the zero-vulnerability gate, the unit tests, the build and
  the real-database and browser stories first.
- Next.js, React, TypeScript, Tailwind and PostCSS, and their security updates, wait for the daily
  run or a person, labelled and with CI's result on them; so does every collector and Worker update.
- A change to the collector's job fails CI until a person reviews it and re-pins it.
- The checks are held by `.github/scripts/workflows.test.mjs` and
  `.github/scripts/workflow-pins.test.mjs`.
