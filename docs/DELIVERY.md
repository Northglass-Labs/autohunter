# Delivery

How a change reaches the canonical AutoHunter instance at `https://autohunter.northglass.io`, what
checks it on the way, and how to undo it. [`standalone.md`](standalone.md) covers setting up a
separate installation; ADR-028 records why delivery works this way. Where the canonical instance is
hosted, monitored and recovered is recorded in HomeLab `hosting/autohunter.md`; this file holds only
what a change to this repository needs.

## What deploys what

| Part | How it reaches production | How to undo it |
|---|---|---|
| Web app, `catcht/` | Vercel's Git integration: a push to `main` builds `catcht/` (the project's Root Directory) and deploys it to production. | Vercel instant rollback, then a revert on `main` ([Rolling back](#rolling-back)) |
| Collector, `collector/` | Nothing is deployed: the scheduled workflow (`.github/workflows/collector.yml`) checks out `main` every day at 10:17 UTC and runs it, in the `collector` environment ([The collector's secrets](#the-collectors-secrets)). | A revert on `main`; the next run uses it |
| Database, `catcht/supabase/migrations/` | Never by a merge. A reviewed migration is applied to the hosted project by hand, after the [backup prerequisite](#database-changes-need-a-backup-first). | A roll-forward migration, or a restore of the verified backup |
| eBay deletion Worker, `workers/ebay-account-deletion/` | Never by a merge: `wrangler deploy` from a workstation after `npm run check` ([its README](../workers/ebay-account-deletion/README.md)). | `wrangler rollback` |

## The collector's secrets

The scheduled collector needs five secrets: `AUTOHUNTER_APP_URL`,
`AUTOHUNTER_INGEST_SECRET`, `AUTOHUNTER_CRON_SECRET`, `MARKETCHECK_API_KEY`
and `AUTODEV_API_KEY`.

**Why an environment.** A repository-level secret reaches any workflow run on
any branch. Anyone who can push a branch could add a workflow that reads them
before a review or a check could stop it. That includes an agent working with
the owner's credentials. An environment whose deployment branches are limited
to `main` hands its secrets only to jobs that run from `main`'s own workflow
files (HomeLab ADR-114). The collect job names the `collector` environment.

**State on 2026-12-05 (open, and the owner's).** The `collector` environment
exists and only `main` may deploy to it. It holds no secrets yet, and the five
repository-level secrets still exist, so the collect job still reads the
repository copies: a job in an environment sees both, and an environment
secret wins when the names match. The protection is therefore not in effect
until the owner completes the steps below. Check the current state, names only,
with `gh api repos/Northglass-Labs/autohunter/environments/collector/secrets`
and `gh secret list -R Northglass-Labs/autohunter`.

**The owner's remaining steps.** In Terminal:

1. Set each of the five secrets in the environment, pasting the value when
   asked:

   ```sh
   gh secret set AUTOHUNTER_APP_URL --env collector -R Northglass-Labs/autohunter
   ```

   Repeat for the other four. Then check that all five names are listed:
   `gh secret list --env collector -R Northglass-Labs/autohunter`.
   While the repository copies still exist, a missing environment secret
   would be filled from them silently, so a passing run alone proves nothing.
2. Delete the five repository-level secrets:

   ```sh
   gh secret delete AUTOHUNTER_APP_URL -R Northglass-Labs/autohunter
   ```

   Repeat for the other four.
3. Run the collector once on `main`:
   `gh workflow run collector.yml --ref main -R Northglass-Labs/autohunter`.
   By default it collects without sending email. Check that it passes. It now
   reads only the environment's copies. If it fails on a missing value, set
   that one with step 1's command and run it again.

A run on any other branch is then refused before a runner starts. To see it
refused once, run `gh workflow run collector.yml --ref <any other branch>`;
the job fails with "not allowed to deploy to collector" and exposes nothing.

If the environment is ever lost, recreate it with a rule that only `main` may use it:

```sh
gh api -X PUT repos/Northglass-Labs/autohunter/environments/collector -F 'deployment_branch_policy[protected_branches]=false' -F 'deployment_branch_policy[custom_branch_policies]=true'
gh api -X POST repos/Northglass-Labs/autohunter/environments/collector/deployment-branch-policies -f name=main -f type=branch
```

## Merging to main deploys

Every merge to `main` reaches production within minutes; the web app has no separate release step.
So:

- Merge only a pull request whose checks all passed on its latest commit: `supply-chain`,
  `collector`, `web`, `database-and-e2e`, `worker` and `action-tags` (`.github/workflows/ci.yml`).
- Only the merge job merges by itself: a passing patch or minor Dependabot update of the web app
  that leaves its build toolchain alone ([Dependabot](#dependabot)). Its merge deploys like any
  other.
- Code that needs a database change merges only after its migration has been applied, or when it
  works with and without the migration ([below](#database-changes-need-a-backup-first)).
- A build that fails on Vercel leaves the last good deployment serving production.

After the merge, wait until the production deployment of the merge commit is ready, then check:

- `/login` answers 200;
- `/api/collector/config` without credentials answers 401;
- `/api/health` answers 200 `{"ok":true,"commit":"<12 characters>"}`, and `commit` is the first 12
  characters of the merge commit: that is the estate's revision probe (`data.commit`), and a
  different or `null` value means the deployment is not the merge. It reads no database or source;
- `/api/health/sources` answers 200. A 503 "degraded" means a source is stale or failing; read
  source health before blaming the deployment;
- Vercel shows no new runtime errors for the deployment.

Every other pushed branch gets a preview deployment, built with the project's Preview environment
variables and behind Vercel's login. Dependabot's branches are the exception: `catcht/vercel.json`
turns `git.deploymentEnabled` off for `dependabot/**`, and for `dependabot/**/.*` and
`dependabot/**/.*/**` because minimatch's `**` skips a segment that starts with a dot (an action
repository named `.github`). `catcht/src/lib/vercel-config.test.ts` checks the rules against real
branch names. A Dependabot branch carries third-party code nobody has reviewed yet, so it is never
built with deployment secrets present; CI checks it instead. Vercel reads `vercel.json` from the
pushed commit, so a Dependabot branch made from a `main` without the rule is still built until
Dependabot rebases it. `vercel.json` also pins Vercel's install to `npm ci --ignore-scripts`
(`installCommand`), so neither a dashboard setting nor an environment variable can turn it into an
install that runs scripts.
To check the rule live, push two new throwaway commits, each changing a file under `catcht/`, one
to a branch under `dependabot/` and one to a neutral branch: only the second gets a deployment.
Then delete both branches. Vercel makes no new deployment for a commit it has already deployed, so
pushing an existing commit under a new name proves nothing.

## Rolling back

The web app:

1. **Instant rollback.** Roll production back to the previous production deployment (Vercel's
   Instant Rollback, or `vercel rollback <deployment>`). It re-points the production domains
   without rebuilding and takes effect in seconds. On Vercel's Hobby plan it reaches only the
   production deployment immediately before the current one.
2. **Mind the caveat.** After an instant rollback, Vercel stops assigning the production domains to
   new production deployments. Later merges to `main` still build, but they do not go live until a
   deployment is promoted (`vercel promote <deployment>` or the dashboard), which also turns
   automatic assignment back on.
3. **Fix forward.** Revert the change on `main` through a pull request and CI, wait for its
   production deployment, then promote it and run the checks above.

An instant rollback changes only which build serves the web app. It does not undo a database
migration or a data change, and it does not change the collector, which runs whatever `main` holds
at its next run. Revert on `main` for those.

## Database changes need a backup first

A verified backup is required before any migration or other risky database change. In order:

1. Take a logical dump of the production database: roles, schema and data, including the private
   `catcht` schema. Encrypt it before it leaves the machine that took it, and store it outside the
   provider.
2. Read the stored bytes back and check them against the hash recorded when the dump was taken.
3. Restore the dump into a disposable database and check it: the migration history matches
   production, every `catcht` table is there with its row count, and the application role has its
   expected grants.
4. Apply the reviewed migration through the Supabase migration tooling, then read back the
   migration entry, the objects and grants it changed, and the security advisors.
5. Merge the code that needs it, and check production as above.

Never push the development `supabase/config.toml` to the hosted project: it would also overwrite
settings the hosted project keeps on purpose. Change a hosted setting one property at a time.

To undo a migration, write a roll-forward migration and review it the same way. Restoring the dump
is the last resort: it loses every write made since the dump.

## Dependencies

### Install scripts are off

Each package directory (`catcht/`, `collector/` and `workers/ebay-account-deletion/`) has an
`.npmrc` with `ignore-scripts=true`, so no dependency's install script runs anywhere: not in
Vercel's install, which runs with the deployment's environment variables present; not in CI; not
in the scheduled collector; not on a workstation. Named scripts such as `npm run build` and
`npm test` still run. No package here has pre- or post-scripts, which the setting would also skip.

`.github/install-scripts.json` lists every package that declares an install script in each
lockfile, and why skipping it is safe: today `fsevents` (macOS only) in the web app, and `esbuild`,
`workerd` and `fsevents` in the Worker's tooling. `.github/scripts/install-scripts.mjs` fails CI
when a lockfile gains an install script that is not listed, when a listed one no longer has one,
or when a package's `.npmrc` stops turning scripts off. Before listing a new one, check that the
package works without its script.

The same check fails on any dependency that is not an npm registry package with an integrity hash:
a git dependency is prepared, and a local folder linked, at install even with scripts off, and a
tarball from any other address is not the registry's. Depend on registry releases only.

The scheduled collector, which holds the collector's secrets, installs from the registry without
restoring any npm cache another workflow wrote.

### Commands packages install

A package needs no install script to run: npm links each package's `bin` into `node_modules/.bin`
and puts that folder first on `PATH` for every npm script, so a dependency whose only feature is
`bin: { node: "shim.sh" }` would run in Node's place in the web app's `next build` (with Vercel's
variables), the Worker's `wrangler deploy`, or the collector's scheduled run (with its secrets).
`.github/scripts/commands.test.mjs` fails CI when an entry of any tracked lockfile (the web app's,
the collector's, the Worker's and `.github/scripts`'), at any depth, installs:

- `node`, `nodejs`, `npm`, `npx`, `pnpm`, `yarn`, `corepack`, `sh`, `bash`, `zsh`, `dash`, `env`,
  `git`, `python`, `python3` or `pip`, which no package here owns; or
- a command one of the toolchains runs, from a package that is not its known owner in
  `.github/command-owners.json`: `next`, `vite`, `tsc` (`typescript`), `rolldown`, `eslint`,
  `vitest`, `playwright` (`@playwright/test`, `playwright`), `wrangler`, `esbuild` and
  `camoufox-js`.

A name counts as npm links it (its `path.basename`, so `node/` and `node:` are `node`), as macOS
finds it (Unicode case folding: `Node` and `ſh`, with a long s, are found for `node` and `sh`), and
without a Windows launcher's extension. Every name an entry goes by must be an owner: the one the
lockfile records and the folder npm installed it in, so neither an alias's borrowed folder
(`"eslint": "npm:other@1"` sits at `node_modules/eslint`) nor a git dependency that calls itself
`eslint` in another folder passes; a genuine package under another folder passes once that folder
is listed too. The check runs with `node` as its own step (the supply-chain job's `node --test`),
before any npm script could run; a test pins that step exactly, the very next after the
install, so nothing can skip it, change how it runs or run between the two. A tracked
`npm-shrinkwrap.json`, in any letter case, fails too: `npm ci` would install from it in place of
`package-lock.json`, which is all the check reads. A change to the owners file is a
reviewed decision; the merge job never merges it, and it holds any web app update that adds or
changes a command a package installs.

### Zero known vulnerabilities

Both packages, and the Worker, must audit at zero known vulnerabilities, at every level, before a
deployment. A merge is a deployment, so CI enforces it on every pull request:

- `npm audit --omit=dev` fails on any advisory in production dependencies, with no exceptions;
- `.github/scripts/audit-gate.mjs` fails on any advisory in the whole tree, outside the dated
  exceptions in `.github/audit-allowlist.json`. An exception is for a development dependency with
  no fix yet. It names the package directory, the advisory and the package, says why it can wait,
  and expires at most 90 days ahead. An expired exception blocks again, and one whose advisory is
  no longer reported fails until it is removed. No exception can cover a package that runs where
  production secrets are: anything the lockfile shows reachable from a production dependency, from
  the web app's build tools (`next`, `@tailwindcss/postcss`, `tailwindcss`, `postcss`,
  `typescript`), or from any of the Worker's tools, which build and deploy it on the workstation
  holding the Cloudflare credentials. Only lint and test tools can carry one;
- `.github/workflows/audit.yml` runs both every day on `main`, because an advisory can be
  published against what is already deployed.

### Dependabot

`.github/dependabot.yml` proposes updates daily for each package, the workflows' own checks
(`.github/scripts`) and the workflows' Actions (HomeLab ADR-112, item 1). A release must be three
days old before it is proposed; security updates are not delayed. The web app's minor and patch
updates come in small groups, its build toolchain in groups of its own (`next`, `build`); the other
packages' come in one group; major versions in another. Vercel does not build these branches, so
CI is their only check: read the release notes of every major version before merging.

**What merges by itself.** CI's merge job (`merge-dependabot`, the app template's, through
Pitterpat's and Can We Eat That's ports, ADR-029) merges a pull request only when Dependabot opened
it and pushed the commit CI ran on, it updates the web app (`dependabot/npm_and_yarn/catcht/`) into
`main`, every other job passed, it is a patch or minor update whose maintainers did not change and
whose description is complete, no version involved is below 1.0 (npm's `^` treats those minors as
breaking), it changes no file but `catcht/package.json` and `catcht/package-lock.json`, and `main`
is still the commit CI tested. It merges that commit with
`gh pr merge --squash --match-head-commit`, using its own token. That merge deploys the web app.

**Held for the estate's daily run** (labelled `daily-run`, HomeLab ADR-112). That daily maintenance
run is not active yet: it waits on the owner's alert tokens, so held updates accumulate, open and
labelled, until it runs (or a person merges them). The hold is read from
`catcht/package-lock.json` before and after, as data: the build toolchain (Next.js, React,
TypeScript, Tailwind and PostCSS) and everything inside what it runs (dependencies, optional
dependencies and peers, resolved as Node resolves them), one reviewed edge apart (`next` loads
`@playwright/test` only from its Playwright test mode); any indirect update; and any update that adds
or changes a command a package installs (its `bin`, at any depth). So what merges by
itself is the web app's own libraries (the Supabase clients, `postgres`, `cheerio`, `resend`, `zod`)
and its test tools, as long as they move nothing held. **Never admitted**, so always a person's:
the collector's updates (it runs with its secrets from `main`), the Worker's (deployed by hand with
Wrangler), the workflows' checks' and the Actions'.

Only the merge job writes: every workflow declares read-only permissions, and
`.github/scripts/workflows.test.mjs` holds it, and the set of workflow files.

**Action pins.** Every action is pinned to a full commit with its version in a comment, the same
commit in every workflow (`collector/test/deploy.test.mjs`); Dependabot moves pins and comments
together. Each is also listed with a minimum version in `.github/workflow-pins.json`;
`node .github/scripts/workflow-pins.mjs` checks that offline, and CI's `action-tags` job adds
`--online`: each version's tag must be its pinned commit (a fork's commit would run under the
action's name), and GitHub's advisory database must have nothing for the version, unless the owner
accepted an advisory there for one action through an expiry at most 30 days after the approval,
never malware. A job that can see a secret is pinned whole by its digest: the collector's `collect`
job (and the tag check, as the template pins it). Any change to it, or to its workflow's `on`,
`env`, `defaults`, `permissions` or `concurrency`, fails CI until a person reviews the whole job and
re-pins it (`node .github/scripts/workflow-pins.mjs --print`). The pins file is read strictly.

### The `main` ruleset

A ruleset named "main: PR and green CI before production" is active on `main` (checked on
2026-12-05 with `gh api repos/Northglass-Labs/autohunter/rulesets`). It requires a pull request
merged by squash, the six CI checks from GitHub Actions on an up-to-date branch, and refuses
deleting `main` or force-pushing to it. It names no approvals, so the owner and the merge job can
merge, and it has no bypass actors. This is the shape it was created with. To recreate it, save the
JSON below as `main-ruleset.json` and run
`gh api -X POST repos/Northglass-Labs/autohunter/rulesets --input main-ruleset.json`.

```json
{
  "name": "main: PR and green CI before production",
  "target": "branch",
  "enforcement": "active",
  "conditions": { "ref_name": { "include": ["~DEFAULT_BRANCH"], "exclude": [] } },
  "bypass_actors": [],
  "rules": [
    { "type": "deletion" },
    { "type": "non_fast_forward" },
    {
      "type": "pull_request",
      "parameters": {
        "required_approving_review_count": 0,
        "dismiss_stale_reviews_on_push": false,
        "require_code_owner_review": false,
        "require_last_push_approval": false,
        "required_review_thread_resolution": false,
        "allowed_merge_methods": ["squash"]
      }
    },
    {
      "type": "required_status_checks",
      "parameters": {
        "strict_required_status_checks_policy": true,
        "do_not_enforce_on_create": false,
        "required_status_checks": [
          { "context": "supply-chain", "integration_id": 15368 },
          { "context": "collector", "integration_id": 15368 },
          { "context": "web", "integration_id": 15368 },
          { "context": "database-and-e2e", "integration_id": 15368 },
          { "context": "worker", "integration_id": 15368 },
          { "context": "action-tags", "integration_id": 15368 }
        ]
      }
    }
  ]
}
```

`integration_id` 15368 is GitHub Actions, so a status from anything else cannot stand in for a
check. `merge-dependabot` is not required: it runs only for Dependabot's web app updates.

### Overrides

The collector overrides `glob` to `^14.0.6`. `camoufox-js` 0.13.0, the latest, still asks for
`glob` 13, which carries GHSA-3g3m-2fjr-6pw4 and, through `minimatch` 10, GHSA-g3hv-75wg-m249. Its
published code never imports either package. Remove the override when `camoufox-js` moves to
`glob` 14 or the legacy browser path is removed (ADR-024).

The web app overrides two packages that `cheerio` 1.2.0, the latest, still asks for at affected
versions:

- `parse5` to `^8.1.1`: GHSA-wp8c-jm64-5g84 (high), where two unpaired low surrogates in a page make
  the parser throw. The app parses pages it does not control, and `source-parser.test.ts` covers it.
- `css-what` to `^8.1.0`: GHSA-4x64-245j-54h4, GHSA-2xp8-p559-r942 and GHSA-9j36-46c5-8qff
  (moderate), all in selectors, which here are the app's own.

Remove each one when `cheerio` depends on a fixed version by itself.

### Held updates

| Update | Held since | Why | Revisit |
|---|---|---|---|
| `postgres` 4 (web app) | 2026-11-28 | Version 4 rewrites the driver's pool, protocol and socket layers and lets the server type every parameter, which changes how dates and arrays are written. Production reaches the database through Supabase's pooler, which CI does not exercise. | In its own pull request, with the upgrade guide's parameter check, a test through the pooler, and a verified backup first |
| `@types/node` 23 and later (web app) | 2026-11-28 | The app runs on Node 22 (`.nvmrc`, `engines`, the Vercel project). | Together with moving the runtime to Node 24; Node 22 reaches end of life on 2027-04-30 |
| TypeScript 7 (web app) | 2026-11-28 | TypeScript 7 has no classic compiler API (`createProgram` is gone), which Next's build-time type check and typescript-eslint (`<6.1.0`) need. TypeScript 6 is in use. | When Next and typescript-eslint support it |
| `playwright-core` 1.63 and later (collector) | 2026-11-28 | `camoufox-js` 0.13.0 accepts `playwright-core` below 1.63.0 only. | When `camoufox-js` accepts a newer one, or the legacy path is removed |
| Supabase CLI 2.113.0 (CI) | 2026-11-28 | 2.117.0 published the local stack's ports on every interface, which `catcht/scripts/local-supabase.mjs` refuses by design; 3.x is a new major. | On a branch whose `database-and-e2e` run proves the loopback guard still passes |

`.github/dependabot.yml` holds the first four as `ignore` rules with the same dates and reasons.
