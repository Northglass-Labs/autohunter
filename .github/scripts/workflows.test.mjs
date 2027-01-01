// The GitHub workflows and Dependabot's configuration, held to their rules. The merge job is ported from
// Northglass-Labs/app-template's ci.yml through Pitterpat's and Can We Eat That's ports, where adversarial reviews went
// through it; these tests port their cases with the web app's paths and build toolchain. A step's script runs here as
// a runner runs it (bash -e) with a stand-in `gh` that answers from fixtures, so the shell and jq that run in CI are
// what is tested.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { parse } from "yaml";
import { readWorkflow } from "./workflows.mjs";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const read = (path) => readFileSync(join(ROOT, path), "utf8");
const flows = Object.fromEntries(
  readdirSync(join(ROOT, ".github", "workflows"))
    .filter((name) => /\.ya?ml$/.test(name))
    .map((name) => [name, readWorkflow(name, read(`.github/workflows/${name}`))]),
);
const job = (workflow, name) => flows[workflow]?.value.jobs?.[name] ?? {};
const mergeJob = () => job("ci.yml", "merge-dependabot");
const step = (of, { id, name }) => (of.steps ?? []).find((candidate) => (id && candidate.id === id) || (name && candidate.name === name)) ?? {};
/** An `if:` written as a folded block, as its conditions joined by &&. */
const folded = (text) => String(text).split(/\s+/).join(" ").split("&&").map((part) => part.trim());

/** Runs a step's script as a runner does (bash -e), with only these variables, and returns what it wrote. */
function runStep(run, env) {
  const dir = mkdtempSync(join(tmpdir(), "workflow-step-"));
  const summary = join(dir, "summary");
  const output = join(dir, "output");
  writeFileSync(summary, "");
  writeFileSync(output, "");
  const result = spawnSync("bash", ["-e", "-c", run], {
    encoding: "utf8",
    env: { PATH: process.env.PATH ?? "", ...env, GITHUB_STEP_SUMMARY: summary, GITHUB_OUTPUT: output },
  });
  return { status: result.status, stdout: result.stdout, output: readFileSync(output, "utf8"), summary: readFileSync(summary, "utf8") };
}

/** A PATH whose `gh` answers each call by its exact arguments: the routed text, or a failure for null or a call it does not know. */
function fakeGhRoutes(routes) {
  const dir = mkdtempSync(join(tmpdir(), "fake-gh-"));
  const key = (args) => args.replace(/[^A-Za-z0-9]/g, "_");
  for (const [args, answer] of Object.entries(routes)) {
    if (answer !== null) writeFileSync(join(dir, `${key(args)}.json`), answer);
  }
  const gh = join(dir, "gh");
  writeFileSync(
    gh,
    `#!/bin/sh\nfile="${dir}/$(printf '%s' "$*" | tr -c 'A-Za-z0-9' '_').json"\n` +
      `[ -f "$file" ] || { echo "HTTP 502: Bad Gateway (gh $*)" >&2; exit 1; }\ncat "$file"\n`,
  );
  chmodSync(gh, 0o755);
  return `${dir}:${process.env.PATH ?? ""}`;
}

/** GITHUB_OUTPUT as the Linux runner reads it: NAME=VALUE lines, a later one replacing an earlier. */
function outputsOf(text) {
  const outputs = {};
  for (const line of text.split("\n")) {
    if (line === "") continue;
    const equals = line.indexOf("=");
    if (equals < 0) throw new Error(`invalid line in GITHUB_OUTPUT: ${JSON.stringify(line)}`);
    outputs[line.slice(0, equals)] = line.slice(equals + 1);
  }
  return outputs;
}

/** Every string in a parsed value, keys included. */
const strings = (value) =>
  typeof value === "string"
    ? [value]
    : Array.isArray(value)
      ? value.flatMap(strings)
      : value && typeof value === "object"
        ? Object.entries(value).flatMap(([key, item]) => [key, ...strings(item)])
        : [];

// --- Every workflow --------------------------------------------------------------------------------------------------

test("every workflow reads without a problem, reads the repository and no more by default, and drops its token at checkout", () => {
  assert.deepEqual(Object.keys(flows).sort(), ["audit.yml", "ci.yml", "collector.yml"]);
  for (const [name, workflow] of Object.entries(flows)) {
    assert.deepEqual(workflow.problems, [], name);
    assert.deepEqual(workflow.value.permissions, { contents: "read" }, name);
    for (const [jobName, value] of Object.entries(workflow.value.jobs)) {
      assert.match(String(value["timeout-minutes"] ?? ""), /^\d+$/, `${name} ${jobName} has a timeout`);
      for (const candidate of value.steps ?? []) {
        if (String(candidate.uses ?? "").startsWith("actions/checkout@")) {
          assert.equal(candidate.with?.["persist-credentials"], false, `${name} ${jobName}`);
        }
      }
    }
  }
});

const MERGE_PERMISSIONS = { contents: "write", "pull-requests": "write" };

/**
 * Whether `permissions` reads at most: `read-all`, or a mapping whose every level is `read` or `none` (`{}` is none at
 * all). Anything else can write or cannot be read, and fails: `write-all`, a `write` scope, a level in another form, a
 * bare `permissions:`.
 */
const readsAtMost = (permissions) =>
  permissions === "read-all" ||
  (permissions !== null &&
    typeof permissions === "object" &&
    !Array.isArray(permissions) &&
    Object.values(permissions).every((level) => level === "read" || level === "none"));

/**
 * What is wrong with the workflows' token permissions: every workflow declares permissions that read at most (an
 * undeclared one is the repository's default, which could write), every job that declares its own reads at most, and
 * only the merge job writes, with exactly its mapping.
 */
function permissionProblems(workflows) {
  const problems = [];
  for (const [name, workflow] of Object.entries(workflows)) {
    if (!readsAtMost(workflow.value.permissions)) {
      problems.push(`${name}: the workflow's permissions must be declared and read at most (read or none, or read-all)`);
    }
    for (const [jobName, value] of Object.entries(workflow.value.jobs)) {
      if (name === "ci.yml" && jobName === "merge-dependabot") {
        if (!isDeepStrictEqual(value.permissions, MERGE_PERMISSIONS)) problems.push(`${name} ${jobName}: exactly ${JSON.stringify(MERGE_PERMISSIONS)}`);
      } else if ("permissions" in value && !readsAtMost(value.permissions)) {
        problems.push(`${name} ${jobName}: its permissions must read at most (read or none, or read-all)`);
      }
    }
  }
  return problems;
}

test("only the merge job writes", () => {
  assert.deepEqual(permissionProblems(flows), []);
});

test("the permissions rule refuses every way a token can write, at the job and the workflow", () => {
  // Pitterpat's review put `permissions: write-all` on a job that runs npm ci and the tests on every pull request,
  // held Dependabot updates included, and every test and the pins check passed until this rule read them whole.
  const one = (top, jobs) => ({ "ci.yml": readWorkflow("ci.yml", `on: push\n${top}jobs:\n${jobs}`) });
  const app = (permissions = "") => `  app:\n    runs-on: x\n${permissions}    steps: []\n`;
  const merge = (permissions) => `  merge-dependabot:\n    runs-on: x\n${permissions}    steps: []\n`;
  const read = "permissions:\n  contents: read\n";
  const refused = [
    [read, app("    permissions: write-all\n")],
    [read, app("    permissions:\n      contents: write\n")],
    [read, app("    permissions:\n      contents: WRITE\n")],
    [read, app("    permissions:\n      contents: [write]\n")],
    [read, app("    permissions: write\n")],
    [read, app("    permissions:\n")],
    ["permissions: write-all\n", app()],
    ["permissions:\n  contents: read\n  packages: write\n", app()],
    ["", app()], // none declared: the repository's default, which could write
    [read, merge("    permissions: write-all\n")],
    [read, merge("    permissions:\n      contents: write\n      pull-requests: write\n      actions: write\n")],
  ];
  for (const [top, jobs] of refused) {
    assert.notDeepEqual(permissionProblems(one(top, jobs)), [], `${top}${jobs}`);
  }
  const passed = [
    [read, app()],
    ["permissions: read-all\n", app()],
    ["permissions: {}\n", app()],
    [read, app("    permissions:\n      contents: none\n")],
    [read, app("    permissions: read-all\n")],
    [read, merge("    permissions:\n      contents: write\n      pull-requests: write\n")],
  ];
  for (const [top, jobs] of passed) {
    assert.deepEqual(permissionProblems(one(top, jobs)), [], `${top}${jobs}`);
  }
});

test("only ci.yml's merge-dependabot may write: the same name in another workflow, or another name in ci.yml, may not", () => {
  // Pitterpat's correctness review: the exception is the merge job in ci.yml, by both names, never a job's name alone.
  const merge = (name, job = "merge-dependabot") =>
    readWorkflow(name, `on: push\npermissions:\n  contents: read\njobs:\n  ${job}:\n    runs-on: x\n    permissions:\n      contents: write\n      pull-requests: write\n    steps: []\n`);
  assert.deepEqual(permissionProblems({ "ci.yml": merge("ci.yml") }), []);
  for (const name of ["audit.yml", "deploy.yml", "CI.yml", "ci.yaml"]) {
    assert.notDeepEqual(permissionProblems({ [name]: merge(name) }), [], name);
  }
  for (const job of ["merge-dependabot-2", "Merge-Dependabot", "merge_dependabot"]) {
    assert.notDeepEqual(permissionProblems({ "ci.yml": merge("ci.yml", job) }), [], job);
  }
});

test("no workflow but the collector names a secret", () => {
  // The collector's collect job reads its five secrets in the main-only collector environment, and is pinned whole
  // (the next test, and .github/workflow-pins.json).
  for (const [name, workflow] of Object.entries(flows).filter(([name]) => name !== "collector.yml")) {
    for (const [jobName, value] of Object.entries(workflow.value.jobs)) {
      assert.equal("secrets" in value, false, `${name} ${jobName}`);
    }
    // The `secrets` context in any expression, however YAML wrote it: escapes are decoded by now.
    for (const text of strings(workflow.value)) {
      for (const [, expression] of text.matchAll(/\$\{\{([\s\S]*?)\}\}/g)) {
        assert.doesNotMatch(expression, /secrets/i, `${name}: ${expression}`);
      }
    }
  }
});

// --- CI --------------------------------------------------------------------------------------------------------------

test("CI runs on every pull request and every push to main, and stops a superseded run only on a pull request", () => {
  const ci = flows["ci.yml"].value;
  assert.deepEqual(ci.on, { pull_request: null, push: { branches: ["main"] } });
  assert.deepEqual(ci.concurrency, {
    group: "${{ github.event_name == 'pull_request' && format('ci-pr-{0}', github.ref) || format('ci-{0}', github.sha) }}",
    "cancel-in-progress": "${{ github.event_name == 'pull_request' }}",
  });
});

test("CI's jobs are the release gate: supply chain, collector, web, database and e2e, the Worker, the pins, the merge job", () => {
  assert.deepEqual(Object.keys(flows["ci.yml"].value.jobs), ["supply-chain", "collector", "web", "database-and-e2e", "worker", "action-tags", "merge-dependabot"]);
});

test("the supply-chain job installs the workflows' own checks without scripts and runs every script test", () => {
  const chain = job("ci.yml", "supply-chain");
  const runs = chain.steps.filter((candidate) => "run" in candidate);
  const install = runs.find((candidate) => candidate.run === "npm ci --ignore-scripts");
  assert.equal(install?.["working-directory"], ".github/scripts");
  assert.ok(runs.some((candidate) => candidate.run === "node --test .github/scripts/*.test.mjs"));
  assert.ok(runs.some((candidate) => candidate.run === "node .github/scripts/install-scripts.mjs"));
});

test("the commands check runs with node, as the very next step after the install, pinned exactly", () => {
  // The bypass review: npm starts every script through `sh` on a PATH with node_modules/.bin first, so a check run inside
  // an npm script could be blanked by a package installing `sh`. Here the script tests, the commands check among them,
  // run with node as the very next step after the install, pinned exactly, so nothing skips them (if,
  // continue-on-error), changes how they run (shell, env) or runs between the two (a uses: step).
  const steps = job("ci.yml", "supply-chain").steps;
  const at = steps.findIndex((candidate) => candidate.run === "npm ci --ignore-scripts");
  assert.ok(at >= 0);
  assert.deepEqual(steps[at + 1], { name: "Script tests", run: "node --test .github/scripts/*.test.mjs" });
  const before = steps.slice(0, at).filter((candidate) => typeof candidate.run === "string" && /(^|[\s;&|(])(npm|npx)(\s|$)/.test(candidate.run));
  assert.deepEqual(before, []);
});

test("the action-tags job asks GitHub about each action's tag with a read-only token and no cache", () => {
  const tags = job("ci.yml", "action-tags");
  assert.deepEqual(tags.permissions, { contents: "read" });
  assert.ok(Number(tags["timeout-minutes"]) <= 10);
  assert.deepEqual(tags.defaults, { run: { "working-directory": ".github/scripts" } });
  const [checkout, node, install, check, ...rest] = tags.steps;
  assert.deepEqual(rest, []);
  assert.match(checkout.uses, /^actions\/checkout@/);
  assert.match(node.uses, /^actions\/setup-node@/);
  assert.equal(node.with?.["package-manager-cache"], false);
  assert.equal(node.with?.cache, undefined);
  assert.equal(install.run, "npm ci --ignore-scripts");
  assert.equal(check.run, "node workflow-pins.mjs --online");
  assert.deepEqual(check.env, { GH_TOKEN: "${{ github.token }}" });
});

test("only the collector's collect job sees secrets: in the main-only collector environment, pinned whole", () => {
  const collect = job("collector.yml", "collect");
  assert.equal(collect.environment, "collector");
  assert.deepEqual(Object.keys(flows["collector.yml"].value.jobs), ["collect"]);
  const pins = JSON.parse(read(".github/workflow-pins.json"));
  assert.ok(pins.jobs.some((entry) => entry.job === "collector.yml collect"));
});

// --- The merge job ---------------------------------------------------------------------------------------------------

test("the merge job is for Dependabot's web app npm updates into main only, after every other job", () => {
  // A pull_request run uses the pull request's own copy of this workflow, so an Actions update would run the
  // fetch-metadata it proposes, with the write token. The branch that may merge is allowed, rather than others
  // excluded, so a kind of branch nobody thought of waits for review too.
  const merge = mergeJob();
  assert.deepEqual(folded(merge.if), [
    "github.event_name == 'pull_request'",
    "github.event.pull_request.user.login == 'dependabot[bot]'",
    "github.actor == 'dependabot[bot]'",
    "startsWith(github.head_ref, 'dependabot/npm_and_yarn/catcht/')",
    "github.event.pull_request.base.ref == 'main'",
  ]);
  const others = Object.keys(flows["ci.yml"].value.jobs).filter((name) => name !== "merge-dependabot");
  assert.deepEqual([...merge.needs].sort(), others.sort());
});

test("the merge job runs nothing of the pull request, and checks in this order", () => {
  const merge = mergeJob();
  assert.doesNotMatch(JSON.stringify(merge), /actions\/checkout/);
  assert.equal("continue-on-error" in merge, false);
  for (const candidate of merge.steps) {
    const run = candidate.run ?? "";
    assert.doesNotMatch(run, /\$\{\{/, candidate.name);
    assert.doesNotMatch(run, /(?:^|[\s;&|(`])(?:npm|npx|node|pnpm|yarn|bun|python3?|pip3?)(?=\s|$)/m, candidate.name);
    assert.equal("continue-on-error" in candidate, false);
  }
  assert.match(step(merge, { id: "metadata" }).uses, /^dependabot\/fetch-metadata@/);
  assert.deepEqual(
    merge.steps.map((candidate) => candidate.name),
    [
      "Read the update type",
      "Find updates that npm's ^ treats as breaking below 1.0",
      "Find toolchain updates, which the daily run takes",
      "Label it for the daily run",
      "Check that main has not moved",
      "Merge the tested commit",
      "Say what happened",
    ],
  );
});

test("the merge merges only the tested commit of a patch or minor update that passed every hold", () => {
  const merge = step(mergeJob(), { name: "Merge the tested commit" });
  assert.equal(merge.run, 'gh pr merge "$PR_URL" --squash --match-head-commit "$HEAD_SHA"');
  assert.deepEqual(folded(merge.if), [
    "(steps.metadata.outputs.update-type == 'version-update:semver-patch' || steps.metadata.outputs.update-type == 'version-update:semver-minor')",
    "steps.metadata.outputs.maintainer-changes != 'true'",
    "!contains(github.event.pull_request.body, '_Description has been truncated_')",
    "steps.below-one.outcome == 'success'",
    "steps.below-one.outputs.held == ''",
    "steps.toolchain.outcome == 'success'",
    "steps.toolchain.outputs.toolchain == ''",
    "steps.base.outputs.current == 'true'",
  ]);
});

test("never merges an update npm's ^ treats as breaking: below 1.0 anything but a patch, below 0.1 anything", () => {
  const check = step(mergeJob(), { id: "below-one" });
  assert.deepEqual(check.env, { DEPENDENCIES: "${{ steps.metadata.outputs.updated-dependencies-json }}" });
  const dependency = (name, from, to, type) => ({ dependencyName: name, prevVersion: from, newVersion: to, updateType: `version-update:semver-${type}` });
  const held = (dependencies) => runStep(check.run, { DEPENDENCIES: JSON.stringify(dependencies) });
  assert.equal(held([dependency("drizzle-orm", "0.45.4", "0.46.0", "minor")]).output, "held=drizzle-orm 0.45.4 to 0.46.0\n");
  assert.equal(held([dependency("drizzle-orm", "0.45.4", "0.45.5", "patch"), dependency("next", "16.4.6", "16.5.0", "minor")]).output, "held=\n");
  assert.equal(held([dependency("tiny", "0.0.3", "0.0.4", "patch")]).output, "held=tiny 0.0.3 to 0.0.4\n");
  assert.equal(held([dependency("tiny", "v0.0.3", "v0.0.4", "patch")]).output, "held=tiny v0.0.3 to v0.0.4\n");
  assert.equal(held([dependency("toolkit", "0.9.2", "1.0.0", "major")]).output, "held=toolkit 0.9.2 to 1.0.0\n");
  assert.equal(held([dependency("mystery", "", "2.1.0", "patch")]).output, "held=mystery ? to 2.1.0\n");
  assert.equal(held([{ dependencyName: "mystery", updateType: "version-update:semver-patch" }]).output, "held=mystery ? to ?\n");
  assert.equal(held([dependency("spaced", "2.1.0 ", "2.1.1", "patch")]).output, "held=spaced 2.1.0? to 2.1.1\n");
  assert.equal(held([dependency("padded", "01.2.3", "01.3.0", "minor")]).output, "held=padded 01.2.3 to 01.3.0\n");
  assert.equal(held([dependency("yaml", "2.9.1-rc.1", "2.9.1", "minor"), dependency("w", "4.1.0", "4.1.1+build.2", "patch")]).output, "held=\n");
  for (const unreadable of ["", "{}", "[]", "not json", '["drizzle-orm"]']) {
    const result = runStep(check.run, { DEPENDENCIES: unreadable });
    assert.notEqual(result.status, 0, unreadable);
    assert.equal(result.output, "", unreadable);
  }
  // One line of npm's characters, whatever a name or a version holds: a newline could add an empty `held=` after it.
  const minor = { prevVersion: "0.45.4", newVersion: "0.46.0", updateType: "version-update:semver-minor" };
  assert.deepEqual(outputsOf(held([{ ...minor, dependencyName: "drizzle-orm", newVersion: "0.46.0\nheld=" }]).output), { held: "drizzle-orm 0.45.4 to 0.46.0?held?" });
  assert.deepEqual(outputsOf(held([{ ...minor, dependencyName: "\nmerge=yes" }]).output), { held: "?merge?yes 0.45.4 to 0.46.0" });
});

// The toolchain check: the template's cases, with the web app's lockfile (catcht/) and its build toolchain (Next.js,
// React, TypeScript, Tailwind and PostCSS). A merge deploys the web app, so that toolchain and what it runs wait for the
// daily run.
const MAIN = "1".repeat(40);
const MERGED = "2".repeat(40);
const at = (version, more = {}) => ({ version, integrity: `sha512-${version}`, ...more });
const PACKAGE = {
  name: "catcht",
  dependencies: { "@supabase/supabase-js": "2.119.2", cheerio: "1.2.0", next: "16.4.6", react: "19.3.1", "react-dom": "19.3.1", zod: "4.6.7" },
  devDependencies: { "@playwright/test": "1.65.1", "@types/node": "^22", "tiny-lib": "^1.0.0", tailwindcss: "^4.3.5", typescript: "^6.0.3", vitest: "5.1.1" },
};
const NEXT_PEERS = {
  peerDependencies: { "@opentelemetry/api": "^1.1.0", "@playwright/test": "^1.51.1", react: "^19.0.0", "react-dom": "^19.0.0", sass: "^1.3.0" },
  peerDependenciesMeta: { "@opentelemetry/api": { optional: true }, "@playwright/test": { optional: true }, sass: { optional: true } },
};
const BEFORE = {
  "node_modules/@supabase/supabase-js": at("2.119.2", { dependencies: { cookie: "^1.0.0", ms: "^2.0.0" } }),
  "node_modules/@supabase/supabase-js/node_modules/ms": at("2.0.0"),
  "node_modules/cookie": at("1.0.2"),
  "node_modules/cheerio": at("1.2.0"),
  "node_modules/zod": at("4.6.7"),
  "node_modules/next": at("16.4.6", { dependencies: { "@next/env": "16.4.6", "styled-jsx": "5.1.6" }, optionalDependencies: { "@next/swc-linux-x64-gnu": "16.4.6" }, ...NEXT_PEERS }),
  "node_modules/@next/env": at("16.4.6"),
  "node_modules/@next/swc-linux-x64-gnu": at("16.4.6"),
  "node_modules/styled-jsx": at("5.1.6", { dependencies: { "client-only": "0.0.1", debug: "^4.3.0" } }),
  "node_modules/client-only": at("0.0.1"),
  "node_modules/debug": at("4.4.3", { dependencies: { ms: "^2.1.3" } }),
  "node_modules/ms": at("2.1.3"),
  "node_modules/react": at("19.3.1"),
  "node_modules/react-dom": at("19.3.1", { dependencies: { scheduler: "^0.27.0" } }),
  "node_modules/scheduler": at("0.27.0"),
  "node_modules/@opentelemetry/api": at("1.9.0"),
  "node_modules/typescript": at("6.0.3"),
  "node_modules/tailwindcss": at("4.3.5"),
  "node_modules/@playwright/test": at("1.65.1", { dependencies: { playwright: "1.65.1" } }),
  "node_modules/playwright": at("1.65.1"),
  "node_modules/@types/node": at("22.19.0", { dependencies: { "undici-types": "~6.21.0" } }),
  "node_modules/undici-types": at("6.21.0"),
  "node_modules/vitest": at("5.1.1", { dependencies: { tinyexec: "^1.0.0" }, peerDependencies: { "@types/node": "*" }, peerDependenciesMeta: { "@types/node": { optional: true } } }),
  "node_modules/tinyexec": at("1.0.2"),
  "node_modules/tiny-lib": at("1.0.0", { dependencies: { ms: "^2.0.0" } }),
};
const lock = (packages) => JSON.stringify({ name: "catcht", lockfileVersion: 3, requires: true, packages: { "": PACKAGE, ...packages } });
const contents = (sha) => `api -H Accept: application/vnd.github.raw+json repos/example/app/contents/catcht/package-lock.json?ref=${sha}`;
const COMMIT = `api repos/example/app/commits/${MERGED}`;
const COMPARE = `api repos/example/app/compare/${MAIN}...${MERGED}`;
const changed = (...names) => JSON.stringify({ files: names.map((filename) => ({ filename, status: "modified" })) });
function heldBetween(before, after, routes = {}) {
  const check = step(mergeJob(), { id: "toolchain" });
  const PATH = fakeGhRoutes({
    [COMMIT]: JSON.stringify({ sha: MERGED, parents: [{ sha: MAIN }, { sha: "3".repeat(40) }] }),
    [COMPARE]: changed("catcht/package.json", "catcht/package-lock.json"),
    [contents(MAIN)]: before,
    [contents(MERGED)]: after,
    ...routes,
  });
  const result = runStep(check.run, { GH_TOKEN: "stand-in", GH_REPO: "example/app", GITHUB_SHA: MERGED, PATH });
  return result.status === 0 ? result.output : `failed: ${result.status}`;
}
const found = (after, routes = {}) => heldBetween(lock(BEFORE), typeof after === "string" ? after : lock(after), routes);

test("the toolchain check reads the lockfiles as data, with the job's own token, and labels what it holds", () => {
  const merge = mergeJob();
  assert.deepEqual(step(merge, { id: "toolchain" }).env, { GH_TOKEN: "${{ github.token }}", GH_REPO: "${{ github.repository }}" });
  assert.equal(step(merge, { id: "daily-run" }).if, "steps.toolchain.outputs.toolchain != ''");
});

test("passes a direct update that moves nothing the toolchain runs, with what its own tree gains or loses", () => {
  assert.equal(found(BEFORE), "toolchain=\n");
  assert.equal(found({ ...BEFORE, "node_modules/cheerio": at("1.2.1") }), "toolchain=\n");
  assert.equal(found({ ...BEFORE, "node_modules/zod": at("4.6.8") }), "toolchain=\n");
  const supabase = (version, dependencies) => ({ "node_modules/@supabase/supabase-js": at(version, { dependencies }) });
  const gains = { ...BEFORE, ...supabase("2.119.3", { cookie: "^1.0.0", ms: "^2.0.0", "@supabase/auth-js": "^2.70.0" }), "node_modules/@supabase/supabase-js/node_modules/ms": at("2.0.1"), "node_modules/@supabase/auth-js": at("2.70.1") };
  assert.equal(found(gains), "toolchain=\n");
  const { ["node_modules/cookie"]: cookie, ...loses } = { ...BEFORE, ...supabase("2.119.4", { ms: "^2.0.0" }) };
  assert.ok(cookie);
  assert.equal(found(loses), "toolchain=\n");
});

test("holds what the toolchain runs: ms inside Next's styled-jsx, an optional peer it loads, a copy it resolves first", () => {
  assert.equal(found({ ...BEFORE, "node_modules/ms": at("2.1.4") }), "toolchain=ms (run by the toolchain)\n");
  assert.equal(found({ ...BEFORE, "node_modules/tiny-lib": at("1.0.1", { dependencies: { ms: "^2.1.4" } }), "node_modules/ms": at("2.1.4") }), "toolchain=ms (run by the toolchain)\n");
  assert.equal(found({ ...BEFORE, "node_modules/@opentelemetry/api": at("1.9.1") }), "toolchain=@opentelemetry/api (run by the toolchain)\n");
  assert.equal(found({ ...BEFORE, "node_modules/tiny-lib": at("1.0.1", { dependencies: { ms: "^2.0.0", sass: "^1.80.0" } }), "node_modules/sass": at("1.80.0") }), "toolchain=sass (run by the toolchain)\n");
});

test("follows every optional peer but the reviewed edge, never holds a type package, and holds every indirect update", () => {
  // next loads @playwright/test only from next/experimental/testmode/playwright, which Playwright tests import.
  assert.equal(found({ ...BEFORE, "node_modules/@playwright/test": at("1.65.2", { dependencies: { playwright: "1.65.2" } }), "node_modules/playwright": at("1.65.2") }), "toolchain=\n");
  assert.equal(found({ ...BEFORE, "node_modules/vitest": at("5.1.2", { dependencies: { tinyexec: "^1.0.0" }, peerDependencies: { "@types/node": "*" }, peerDependenciesMeta: { "@types/node": { optional: true } } }), "node_modules/tinyexec": at("1.0.3") }), "toolchain=\n");
  assert.equal(found({ ...BEFORE, "node_modules/@types/node": at("22.19.1", { dependencies: { "undici-types": "~6.21.0" } }) }), "toolchain=\n");
  assert.equal(found({ ...BEFORE, "node_modules/client-only": at("0.0.2") }), "toolchain=client-only (run by the toolchain)\n");
  assert.equal(found({ ...BEFORE, "node_modules/cookie": at("1.0.3") }), "toolchain=cookie (indirect)\n");
  assert.equal(found({ ...BEFORE, "node_modules/cheerio/node_modules/qs": at("6.14.1") }), "toolchain=qs (indirect)\n");
});

test("holds an update that adds a command a package installs, or changes one: npm puts node_modules/.bin first on PATH", () => {
  // The bypass review: a vitest patch that adds a dependency whose only feature is bin: { node: "shim.sh" } returned
  // toolchain= here, and the shim would run in Node's place in the build, with no install script.
  const vitest = (version, more = {}) =>
    at(version, { dependencies: { tinyexec: "^1.0.0", ...more }, peerDependencies: { "@types/node": "*" }, peerDependenciesMeta: { "@types/node": { optional: true } } });
  const shim = { ...BEFORE, "node_modules/vitest": vitest("5.1.2", { innocent: "^1.0.0" }), "node_modules/innocent": at("1.0.0", { bin: { node: "shim.sh" } }) };
  assert.equal(found(shim), "toolchain=innocent (a new or changed command)\n");
  // Any command at all, added or changed, and at any depth: a person reads what it installs.
  assert.equal(found({ ...BEFORE, "node_modules/cheerio": at("1.2.1", { bin: { cheerio: "cli.js" } }) }), "toolchain=cheerio (a new or changed command)\n");
  assert.equal(found({ ...BEFORE, "node_modules/cheerio/node_modules/helper": at("1.0.0", { bin: { helper: "cli.js" } }) }), "toolchain=helper (a new or changed command), helper (indirect)\n");
  const listed = { ...BEFORE, "node_modules/zod": at("4.6.7", { bin: { zod: "bin.mjs" } }) };
  assert.equal(heldBetween(lock(listed), lock({ ...listed, "node_modules/zod": at("4.6.8", { bin: { zod: "dist/bin.mjs" } }) })), "toolchain=zod (a new or changed command)\n");
  assert.equal(heldBetween(lock(listed), lock({ ...listed, "node_modules/zod": at("4.6.8", { bin: { zod: "bin.mjs", z: "bin.mjs" } }) })), "toolchain=zod (a new or changed command)\n");
  // The same command at the same place, or one dropped, puts nothing new on PATH.
  assert.equal(heldBetween(lock(listed), lock({ ...listed, "node_modules/zod": at("4.6.8", { bin: { zod: "bin.mjs" } }) })), "toolchain=\n");
  assert.equal(heldBetween(lock(listed), lock({ ...listed, "node_modules/zod": at("4.6.8") })), "toolchain=\n");
});

test("names each toolchain package whose copy moved, was added or removed, by version, integrity or source", () => {
  assert.equal(found({ ...BEFORE, "node_modules/next": at("16.4.7", { dependencies: { "@next/env": "16.4.6", "styled-jsx": "5.1.6" }, optionalDependencies: { "@next/swc-linux-x64-gnu": "16.4.6" }, ...NEXT_PEERS }) }), "toolchain=next\n");
  assert.equal(found({ ...BEFORE, "node_modules/react": at("19.3.2") }), "toolchain=react\n");
  assert.equal(found({ ...BEFORE, "node_modules/scheduler": at("0.27.1") }), "toolchain=scheduler\n");
  assert.equal(found({ ...BEFORE, "node_modules/tailwindcss": at("4.3.6") }), "toolchain=tailwindcss\n");
  assert.equal(found({ ...BEFORE, "node_modules/@next/swc-linux-x64-gnu": { version: "16.4.6", integrity: "sha512-other" } }), "toolchain=@next/swc-linux-x64-gnu\n");
  const { ["node_modules/@next/swc-linux-x64-gnu"]: removed, ...without } = BEFORE;
  assert.ok(removed);
  assert.equal(found(without), "toolchain=@next/swc-linux-x64-gnu\n");
  assert.equal(found({ ...BEFORE, "node_modules/cheerio/node_modules/typescript": at("5.0.0") }), "toolchain=typescript\n");
  const source = (url) => ({ version: "2.1.3", resolved: url });
  const before = { ...BEFORE, "node_modules/ms": source("https://registry.npmjs.org/ms/-/ms-2.1.3.tgz") };
  assert.equal(heldBetween(lock(before), lock({ ...before, "node_modules/ms": source("https://elsewhere.example/ms-2.1.3.tgz") })), "toolchain=ms (run by the toolchain)\n");
});

test("holds an update that changes any file but catcht's package.json and package-lock.json", () => {
  assert.equal(found(BEFORE, { [COMPARE]: changed("catcht/package-lock.json") }), "toolchain=\n");
  assert.equal(found(BEFORE, { [COMPARE]: changed("catcht/package.json") }), "toolchain=\n");
  assert.equal(found(BEFORE, { [COMPARE]: changed("collector/package-lock.json") }), "toolchain=collector/package-lock.json (outside the catcht package files)\n");
  assert.equal(found(BEFORE, { [COMPARE]: changed("catcht/package-lock.json", "catcht/vercel.json") }), "toolchain=catcht/vercel.json (outside the catcht package files)\n");
  const renamed = JSON.stringify({ files: [{ filename: "catcht/package.json", previous_filename: "package.json", status: "renamed" }] });
  assert.equal(found(BEFORE, { [COMPARE]: renamed }), "toolchain=package.json (outside the catcht package files)\n");
});

test("fails, and so merges nothing, when a lockfile or the tested merge cannot be read", () => {
  assert.match(found(BEFORE, { [COMPARE]: null }), /^failed/);
  assert.match(found(BEFORE, { [COMPARE]: JSON.stringify({ files: [] }) }), /^failed/);
  assert.match(found("not json"), /^failed/);
  assert.match(found(JSON.stringify({ name: "catcht", lockfileVersion: 3 })), /^failed/);
  assert.match(found(""), /^failed/);
  assert.match(found(BEFORE, { [contents(MAIN)]: null }), /^failed/);
  assert.match(found(BEFORE, { [COMMIT]: JSON.stringify({ sha: MERGED, parents: [] }) }), /^failed/);
  assert.match(found(BEFORE, { [COMMIT]: null }), /^failed/);
});

test("reads the web app's own lockfile: the toolchain and what it runs are held; the rest merges", () => {
  const real = read("catcht/package-lock.json");
  const lockfile = JSON.parse(real);
  const bumped = (path) => {
    assert.ok(lockfile.packages[path], path);
    const copy = structuredClone(lockfile);
    copy.packages[path] = { ...copy.packages[path], version: "99.0.0", integrity: "sha512-bumped" };
    return JSON.stringify(copy);
  };
  assert.equal(heldBetween(real, real), "toolchain=\n");
  for (const name of ["next", "react", "react-dom", "typescript", "tailwindcss", "@tailwindcss/postcss"]) {
    assert.equal(heldBetween(real, bumped(`node_modules/${name}`)), `toolchain=${name}\n`, name);
  }
  assert.equal(heldBetween(real, bumped("node_modules/styled-jsx")), "toolchain=styled-jsx (run by the toolchain)\n");
  for (const name of ["@supabase/supabase-js", "parse5", "postgres", "resend", "zod", "vitest", "eslint", "@playwright/test"]) {
    assert.equal(heldBetween(real, bumped(`node_modules/${name}`)), "toolchain=\n", name);
  }
  // The bypass review's case, on this lockfile: a vitest patch that adds a package installing a command named node.
  const shimmed = structuredClone(lockfile);
  shimmed.packages["node_modules/vitest"] = { ...shimmed.packages["node_modules/vitest"], version: "99.0.0", integrity: "sha512-bumped" };
  shimmed.packages["node_modules/vitest"].dependencies = { ...shimmed.packages["node_modules/vitest"].dependencies, innocent: "^1.0.0" };
  shimmed.packages["node_modules/innocent"] = { version: "1.0.0", integrity: "sha512-innocent", bin: { node: "shim.sh" } };
  assert.equal(heldBetween(real, JSON.stringify(shimmed)), "toolchain=innocent (a new or changed command)\n");
});

test("labels a held update daily-run with the job's own token, making the label when there is none", () => {
  const label = step(mergeJob(), { id: "daily-run" });
  const env = { GH_TOKEN: "stand-in", GH_REPO: "example/app", PR_URL: "https://github.com/example/app/pull/7" };
  const create = "label create daily-run --force --color 5319E7 --description Left for the estate's daily run (HomeLab ADR-112): a build toolchain update";
  const add = "pr edit https://github.com/example/app/pull/7 --add-label daily-run";
  assert.equal(runStep(label.run, { ...env, PATH: fakeGhRoutes({ [create]: "", [add]: "" }) }).status, 0);
  assert.notEqual(runStep(label.run, { ...env, PATH: fakeGhRoutes({ [create]: null, [add]: "" }) }).status, 0);
});

test("merges only while main is the commit the checks ran on, and fails when either cannot be read", () => {
  const check = step(mergeJob(), { name: "Check that main has not moved" });
  const [tested, base, newer, head] = ["1", "2", "3", "4"].map((digit) => digit.repeat(40));
  const merged = JSON.stringify({ sha: tested, parents: [{ sha: base }, { sha: head }] });
  const ask = (main, merge = merged) =>
    runStep(check.run, {
      GH_REPO: "example/app",
      GITHUB_SHA: tested,
      PATH: fakeGhRoutes({ [`api repos/example/app/commits/${tested}`]: merge, "api repos/example/app/commits/main": main === null ? null : JSON.stringify({ sha: main }) }),
    });
  assert.deepEqual(outputsOf(ask(base).output), { tested: base, main: base, current: "true" });
  assert.deepEqual(outputsOf(ask(newer).output), { tested: base, main: newer, current: "false" });
  assert.notEqual(ask(null).status, 0);
  assert.notEqual(ask(base, null).status, 0);
  assert.notEqual(ask(base, JSON.stringify({ sha: tested, parents: [] })).status, 0);
  assert.notEqual(ask("not a commit").status, 0);
});

test("says plainly in the run's summary what happened to the update", () => {
  const say = step(mergeJob(), { name: "Say what happened" });
  assert.equal(say.if, "always()");
  const update = {
    PR_URL: "https://github.com/example/app/pull/7",
    HEAD_SHA: "0123456789abcdef0123456789abcdef01234567",
    METADATA: "success",
    UPDATE_TYPE: "version-update:semver-minor",
    MAINTAINER_CHANGES: "false",
    TRUNCATED: "false",
    BELOW_ONE: "success",
    HELD: "",
    TOOLCHAIN_STEP: "success",
    TOOLCHAIN: "",
    BASE_CURRENT: "true",
  };
  const summary = (outcomes) => runStep(say.run, { ...update, ...outcomes }).summary.trim();
  const url = update.PR_URL;
  assert.equal(
    summary({ MERGE: "success" }),
    `Merged ${url} at ${update.HEAD_SHA}. A merge deploys production: Vercel builds catcht/ from main (docs/DELIVERY.md).`,
  );
  assert.equal(
    summary({ MERGE: "skipped", TOOLCHAIN: "next", LABELLED: "success" }),
    `Left for the estate's daily run: ${url} moves next: the build toolchain, what it runs, a new or changed command, or an indirect update, none of which this job merges (HomeLab ADR-112, item 2). It is labelled daily-run.`,
  );
  assert.match(summary({ MERGE: "skipped", TOOLCHAIN: "next", LABELLED: "failure" }), /Labelling it daily-run failed \(failure\): label it by hand\.$/);
  assert.equal(summary({ MERGE: "skipped", METADATA: "failure" }), `Left for review: ${url}. Its update type could not be read (failure).`);
  assert.equal(summary({ MERGE: "skipped", BELOW_ONE: "failure" }), `Left for review: ${url}. Its updated dependencies could not be read (failure).`);
  assert.equal(
    summary({ MERGE: "skipped", TOOLCHAIN_STEP: "failure" }),
    `Left for review: ${url}. Whether it moves the build toolchain, what that runs, a new or changed command, or an indirect dependency could not be read (failure).`,
  );
  assert.equal(
    summary({ MERGE: "skipped", HELD: "drizzle-orm 0.45.4 to 0.46.0" }),
    `Left for review: ${url} updates drizzle-orm 0.45.4 to 0.46.0. Below 1.0, npm's ^ treats a minor update as breaking, and below 0.1 a patch too (a version that cannot be read, shown as it came or as ?, counts as below 0.1), so such an update waits for a person.`,
  );
  assert.equal(
    summary({ MERGE: "skipped", UPDATE_TYPE: "version-update:semver-major" }),
    `Left for review: ${url} is version-update:semver-major, maintainer changes: false, description truncated: false. Only a patch or minor update whose maintainers did not change and whose description is complete is merged.`,
  );
  assert.equal(
    summary({ MERGE: "skipped", BASE_CURRENT: "false", TESTED_BASE: "2".repeat(40), MAIN_HEAD: "3".repeat(40) }),
    `Left for review: ${url} was tested on main at ${"2".repeat(40)}, but main is now at ${"3".repeat(40)}, so it was not merged: a squash onto the newer main would be untested. It waits for a rebase onto main, whose checks run again. Comment @dependabot rebase on it; Dependabot rebases by itself only on conflict.`,
  );
  assert.equal(summary({ MERGE: "skipped", BASE_CURRENT: "" }), `Left for review: ${url}. Whether main moved since its checks ran could not be read (the step's log says why), so it was not merged.`);
  assert.equal(summary({ MERGE: "failure" }), `Left for review: GitHub did not merge ${url} (failure). The merge step's log says why.`);
});

// --- The daily audit ------------------------------------------------------------------------------------------------

test("the audit runs every day off the hour and on demand, over every package directory, the workflows' checks too", () => {
  const audit = flows["audit.yml"].value;
  assert.deepEqual(Object.keys(audit.on).sort(), ["schedule", "workflow_dispatch"]);
  const [minute, , day, month, weekday] = audit.on.schedule[0].cron.split(" ");
  assert.deepEqual([day, month, weekday], ["*", "*", "*"]);
  assert.notEqual(minute, "0");
  assert.deepEqual(audit.jobs.audit.strategy.matrix.directory, ["catcht", "collector", "workers/ebay-account-deletion", ".github/scripts"]);
});

// --- Dependabot -----------------------------------------------------------------------------------------------------

const dependabot = parse(read(".github/dependabot.yml"));
const update = (ecosystem, directory) => dependabot.updates.find((entry) => entry["package-ecosystem"] === ecosystem && entry.directory === directory);
const matches = (pattern, name) => new RegExp(`^${pattern.split("*").map((part) => part.replace(/[.+?^$()|[\]\\{}]/g, "\\$&")).join(".*")}$`).test(name);

test("Dependabot covers every package directory and the Actions, daily, after a three-day wait (HomeLab ADR-112, item 1)", () => {
  assert.deepEqual(
    dependabot.updates.map((entry) => `${entry["package-ecosystem"]} ${entry.directory}`).sort(),
    ["github-actions /", "npm /.github/scripts", "npm /catcht", "npm /collector", "npm /workers/ebay-account-deletion"],
  );
  for (const entry of dependabot.updates) {
    assert.deepEqual(entry.schedule, { interval: "daily" });
    assert.deepEqual(entry.cooldown, { "default-days": 3 });
  }
});

test("no group holds another's updates back: npm's majors have none and are not proposed", () => {
  // While a group's pull request is open, Dependabot counts every package its patterns match as handled, whatever the
  // size of the update, and proposes none of them in another group. A group for majors waits for a person, and here
  // it stopped the others (read in Dependabot's own logs, December 23, 2026; the app template's rule since).
  for (const entry of dependabot.updates) {
    const where = `${entry["package-ecosystem"]} ${entry.directory}`;
    if (entry["package-ecosystem"] === "npm") {
      for (const [name, group] of Object.entries(entry.groups)) assert.deepEqual(group["update-types"], ["minor", "patch"], `${where} ${name}`);
      // Security updates are not affected: Dependabot applies ignored update types to version updates only.
      assert.deepEqual(entry.ignore[0], { "dependency-name": "*", "update-types": ["version-update:semver-major"] }, where);
    } else {
      assert.deepEqual(entry.groups, { actions: { patterns: ["*"] } }, where);
      assert.equal(entry.ignore, undefined, where);
    }
  }
});

test("the web app's groups stay small so no description is cut short, the toolchain apart from what merges", () => {
  const npm = update("npm", "/catcht");
  const minorAndPatch = Object.entries(npm.groups);
  for (const [name, group] of minorAndPatch) assert.deepEqual(group["update-types"], ["minor", "patch"], name);
  assert.deepEqual(minorAndPatch.at(-1)[1].patterns, ["*"]);
  // The build toolchain, which the merge job holds, comes in groups of its own, so a held update never holds back one
  // that would merge.
  assert.deepEqual(npm.groups.next.patterns, ["next", "eslint-config-next", "react", "react-dom"]);
  assert.deepEqual(npm.groups.build.patterns, ["typescript", "tailwindcss", "@tailwindcss/*", "postcss"]);
  const pkg = JSON.parse(read("catcht/package.json"));
  const members = Object.fromEntries(minorAndPatch.map(([name]) => [name, []]));
  for (const name of Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })) {
    members[minorAndPatch.find(([, group]) => group.patterns.some((pattern) => matches(pattern, name)))[0]].push(name);
  }
  assert.deepEqual([...members.next, ...members.build].sort(), ["@tailwindcss/postcss", "eslint-config-next", "next", "react", "react-dom", "tailwindcss", "typescript"]);
  for (const [name, dependencies] of Object.entries(members)) assert.ok(dependencies.length <= 5, `${name}: ${dependencies.join(", ")}`);
  assert.ok(npm["open-pull-requests-limit"] > minorAndPatch.length);
  for (const directory of ["/collector", "/workers/ebay-account-deletion", "/.github/scripts"]) {
    assert.deepEqual(update("npm", directory).groups, { "minor-and-patch": { patterns: ["*"], "update-types": ["minor", "patch"] } }, directory);
  }
});
