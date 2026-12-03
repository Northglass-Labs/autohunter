// The workflow pins check (scripts/lib/workflows.mjs, scripts/workflow-pins.mjs): every action pinned to a commit with
// its full version in a comment, on the pins' list at or above its minimum; online, each version's tag is that commit
// and GitHub's advisory database has nothing for it; a job that can see a secret is pinned whole (none can here; the
// tag check is pinned as the template pins it). Ported from Northglass-Labs/app-template's
// scripts/release/lib/workflows.mjs and its tests through Pitterpat's port, with the cases their reviews found. Left
// out: the template's allow-list for a job that holds a deploy secret, since none does here
// (.github/scripts/workflows.test.mjs holds every workflow but the collector's to naming no secret).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  acceptedAdvisoryProblems,
  acceptedAdvisoryWarnings,
  acceptingEntries,
  actionAdvisoryProblems,
  actionRefs,
  actionTagProblems,
  GITHUB_API_BUDGET_MS,
  GITHUB_API_TIMEOUT_MS,
  githubApiOnce,
  jobDigest,
  printablePins,
  readPins,
  readWorkflow,
  readWorkflows,
  retrying,
  secretJobs,
  workflowProblems,
} from "./workflows.mjs";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const CLI = fileURLToPath(new URL("./workflow-pins.mjs", import.meta.url));
const SHA = "3d3c42e5aac5ba805825da76410c181273ba90b1";
const OTHER = "0123456789abcdef0123456789abcdef01234567";

const workflowText = (...uses) =>
  `name: CI\non:\n  push:\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n${uses.map((use) => `      - uses: ${use}`).join("\n")}\n`;
const pins = ({ actions = { "actions/checkout": "v7.0.1" }, accepted = [] } = {}) => ({
  actions: Object.keys(actions),
  minimums: actions,
  acceptedAdvisories: accepted,
});
const problemsFor = (text, options) => workflowProblems([readWorkflow("ci.yml", text)], pins(options));

// --- Reading a workflow as YAML ---------------------------------------------------------------------------------------

test("reads each uses with the comment on its line", () => {
  const workflow = readWorkflow("ci.yml", workflowText(`actions/checkout@${SHA} # v7.0.1`));
  assert.deepEqual(workflow.problems, []);
  assert.deepEqual(workflow.uses, [{ value: `actions/checkout@${SHA}`, comment: "v7.0.1" }]);
  assert.deepEqual(workflow.value.on, { push: null });
});

test("reads uses however YAML writes the key: quoted, escaped, in a flow mapping", () => {
  const text =
    "on: push\njobs:\n  a:\n    runs-on: ubuntu-latest\n    steps:\n" +
    '      - "uses": actions/checkout@main\n' +
    '      - "u\\x73es": actions/checkout@v7\n' +
    "      - {uses: evil/action@main}\n";
  const workflow = readWorkflow("ci.yml", text);
  assert.deepEqual(workflow.problems, []);
  assert.deepEqual(
    workflow.uses.map((use) => use.value),
    ["actions/checkout@main", "actions/checkout@v7", "evil/action@main"],
  );
  assert.equal(workflowProblems([workflow], pins()).filter((problem) => problem.includes("not an action pinned to a commit")).length, 3);
});

for (const [text, what] of [
  ["on: push\njobs: &j\n  a:\n    runs-on: x\n    steps: []\n", "anchor"],
  ["on: push\nx: &a 1\njobs:\n  a:\n    runs-on: *a\n    steps: []\n", "alias"],
  ["on: push\njobs:\n  a:\n    <<: {runs-on: x}\n    steps: []\n", "merge key"],
  ["on: push\njobs:\n  a:\n    runs-on: !!str x\n    steps: []\n", "explicit tag"],
  ["on: push\njobs:\n  a:\n    ? [x]\n    : y\n    steps: []\n", "not text"],
  ["on: push\njobs:\n  a:\n    runs-on: x\n    runs-on: y\n    steps: []\n", "DUPLICATE_KEY"],
  ["on: push\njobs:\n  a: {}\n---\non: push\n", "documents"],
  ["on: push\njobs: [\n", "YAML reads it"],
]) {
  test(`refuses what a workflow never needs: ${what}`, () => {
    const workflow = readWorkflow("ci.yml", text);
    assert.ok(workflow.problems.some((problem) => problem.includes(what)), workflow.problems.join("\n"));
    assert.deepEqual(workflow.uses, []);
  });
}

for (const character of ["\u0085", "\u2028", "\u2029", "\u0007", "\u001b"]) {
  test(`refuses U+${character.codePointAt(0).toString(16).toUpperCase().padStart(4, "0")}, which YAML readers disagree on`, () => {
    // NEL, LS and PS are a line break to libyaml and PyYAML and none to yaml: a comment to one is a key to another.
    const workflow = readWorkflow("ci.yml", `on: push\njobs:\n  a:\n    runs-on: x # note${character}shell: evil\n    steps: []\n`);
    const code = `U+${character.codePointAt(0).toString(16).toUpperCase().padStart(4, "0")}`;
    assert.ok(workflow.problems.some((problem) => problem.includes(code)), workflow.problems.join("\n"));
  });
}

test("refuses a lone carriage return and a late byte-order mark, and reads CRLF and a leading one", () => {
  assert.notDeepEqual(readWorkflow("ci.yml", "on: push\rjobs: {}\n").problems, []);
  assert.notDeepEqual(readWorkflow("ci.yml", "on: push\njobs:\n  a:\n    runs-on: \ufeffx\n").problems, []);
  assert.deepEqual(readWorkflow("ci.yml", "\ufeffon: push\njobs:\n  a:\n    runs-on: x\n    steps: []\n").problems, []);
  assert.deepEqual(readWorkflow("ci.yml", "on: push\r\njobs:\r\n  a:\r\n    runs-on: x\r\n    steps: []\r\n").problems, []);
});

for (const value of ["", " [a, b]", " {x: y}"]) {
  test(`refuses a uses that is not text: ${JSON.stringify(value)}`, () => {
    const workflow = readWorkflow("ci.yml", `on: push\njobs:\n  a:\n    runs-on: x\n    steps:\n      - uses:${value}\n`);
    assert.ok(workflow.problems.some((problem) => problem.includes("a uses that is not text")), workflow.problems.join("\n"));
  });
}

test("refuses a workflow with no jobs", () => {
  assert.ok(readWorkflow("ci.yml", "on: push\n").problems.some((problem) => problem.includes("no jobs")));
});

// --- The action pins, offline --------------------------------------------------------------------------------------

test("passes an action pinned to a commit with its full version", () => {
  assert.deepEqual(problemsFor(workflowText(`actions/checkout@${SHA} # v7.0.1`)), []);
});

for (const uses of [
  "actions/checkout@v7.0.1",
  "actions/checkout@main",
  `actions/checkout@${SHA.slice(0, 12)}`,
  `actions/checkout@${SHA.toUpperCase()}`,
  "./local-action",
  "docker://alpine:3.20",
  `actions/check\u043eut@${SHA}`,
]) {
  test(`refuses an action not pinned to a commit: ${uses}`, () => {
    assert.ok(problemsFor(workflowText(`${uses} # v7.0.1`)).some((problem) => problem.includes("not an action pinned to a commit")));
  });
}

test("allows a workflow of this repository called as a job", () => {
  assert.deepEqual(problemsFor("on: push\njobs:\n  call:\n    uses: ./.github/workflows/other.yml\n"), []);
});

for (const comment of ["", "# v7", "# v7.0", "# 7.0.1", "# v7.0.1-beta", "# latest"]) {
  test(`refuses a pin whose comment is not its full version: ${JSON.stringify(comment)}`, () => {
    const problems = problemsFor(workflowText(`actions/checkout@${SHA} ${comment}`.trimEnd()));
    assert.ok(problems.some((problem) => problem.includes("full version")), problems.join("\n"));
  });
}

test("refuses an action that is not on the list", () => {
  assert.ok(problemsFor(workflowText(`someone/action@${SHA} # v1.0.0`)).some((problem) => problem.includes("not on this repository's list")));
});

test("refuses an action with no minimum, and a pin below its minimum: the review's downgrade", () => {
  const none = workflowProblems([readWorkflow("ci.yml", workflowText(`actions/checkout@${SHA} # v7.0.1`))], { actions: ["actions/checkout"], minimums: {}, acceptedAdvisories: [] });
  assert.ok(none.some((problem) => problem.includes("no minimum version")));
  assert.ok(problemsFor(workflowText(`actions/checkout@${OTHER} # v4.1.2`)).some((problem) => problem.includes("below the minimum version v7.0.1")));
  assert.notDeepEqual(problemsFor(workflowText(`actions/checkout@${OTHER} # v7.0.0`)), []);
});

test("passes Dependabot's bump upward, leaving its commit to the tag check", () => {
  for (const version of ["v7.0.2", "v8.0.0", "v7.10.0"]) {
    assert.deepEqual(problemsFor(workflowText(`actions/checkout@${OTHER} # ${version}`)), [], version);
  }
});

test("refuses one action pinned two ways", () => {
  const problems = problemsFor(workflowText(`actions/checkout@${SHA} # v7.0.1`, `actions/checkout@${OTHER} # v7.0.2`));
  assert.ok(problems.some((problem) => problem.includes("one commit and one version for an action")));
});

test("refuses the triggers that run what a pull request controls with secrets, and unsecure commands", () => {
  for (const trigger of ["pull_request_target", "workflow_run"]) {
    assert.ok(problemsFor(`on:\n  ${trigger}:\njobs:\n  a:\n    runs-on: x\n    steps: []\n`).some((problem) => problem.includes(trigger)), trigger);
  }
  const unsecure = "on: push\nenv:\n  ACTIONS_ALLOW_UNSECURE_COMMANDS: true\njobs:\n  a:\n    runs-on: x\n    steps: []\n";
  assert.ok(problemsFor(unsecure).some((problem) => problem.includes("ACTIONS_ALLOW_UNSECURE_COMMANDS")));
});

test("lists each action once for the online checks", () => {
  const workflows = [
    readWorkflow("a.yml", workflowText(`actions/checkout@${SHA} # v7.0.1`, `actions/setup-node@${OTHER} # v7.1.0`)),
    readWorkflow("b.yml", workflowText(`actions/checkout@${SHA} # v7.0.1`, "./.github/workflows/c.yml")),
  ];
  assert.deepEqual(actionRefs(workflows), [
    { action: "actions/checkout", sha: SHA, version: "v7.0.1" },
    { action: "actions/setup-node", sha: OTHER, version: "v7.1.0" },
  ]);
});

// --- The tag check, online -------------------------------------------------------------------------------------------

const ref = (action = "actions/checkout", sha = SHA, version = "v7.0.1") => ({ action, sha, version });
const TAG = "/repos/actions/checkout/git/ref/tags/v7.0.1";
/** GET on a stand-in API: an answer or an error per path; a path not listed fails the test. */
const routes = (table) => async (path) => {
  if (!(path in table)) {
    throw new Error(`unexpected request ${path}`);
  }
  if (table[path] instanceof Error) {
    throw table[path];
  }
  return table[path];
};

test("passes a lightweight tag that is the pinned commit, and peels an annotated one", async () => {
  assert.deepEqual(await actionTagProblems([ref()], routes({ [TAG]: { status: 200, json: { object: { type: "commit", sha: SHA } } } })), []);
  const annotated = routes({
    [TAG]: { status: 200, json: { object: { type: "tag", sha: "a".repeat(40) } } },
    [`/repos/actions/checkout/git/tags/${"a".repeat(40)}`]: { status: 200, json: { object: { type: "commit", sha: SHA } } },
  });
  assert.deepEqual(await actionTagProblems([ref()], annotated), []);
});

test("fails a commit that is not the tag's: a fork's commit runs under the action's name", async () => {
  const [problem] = await actionTagProblems([ref()], routes({ [TAG]: { status: 200, json: { object: { type: "commit", sha: OTHER } } } }));
  assert.match(problem, new RegExp(`is the commit ${OTHER}, not ${SHA}`));
});

test("fails closed on a missing tag and on any answer or error it cannot read", async () => {
  assert.match((await actionTagProblems([ref()], routes({ [TAG]: { status: 404, json: {} } })))[0], /has no tag v7\.0\.1/);
  for (const unreadable of [{ status: 200 }, { status: 200, json: { object: {} } }, { status: 500, json: {} }, { status: 200, json: [] }]) {
    const problems = await actionTagProblems([ref()], routes({ [TAG]: unreadable }));
    assert.match(problems[0] ?? "", /fails closed/, JSON.stringify(unreadable));
  }
  const errored = await actionTagProblems([ref()], routes({ [TAG]: new Error("rate limited (429), gave up after 4 tries") }));
  assert.match(errored[0], /could not be asked.*fails closed/);
});

// --- The advisory check, online ----------------------------------------------------------------------------------

const advisories = (pinned, kind) => `/advisories?ecosystem=actions&affects=${encodeURIComponent(pinned)}&type=${kind}&per_page=100`;
const clean = (pinned = "actions/checkout@7.0.1", overrides = {}) => ({
  ...Object.fromEntries(["reviewed", "malware", "unreviewed"].map((kind) => [advisories(pinned, kind), { status: 200, json: [] }])),
  ...Object.fromEntries(Object.entries(overrides).map(([kind, answer]) => [advisories(pinned, kind), answer])),
});
const ADVISORY = {
  ghsa_id: "GHSA-cxww-7g56-2vh6",
  severity: "high",
  summary: "Arbitrary file write\nmore",
  withdrawn_at: null,
  vulnerabilities: [{ first_patched_version: "4.1.3" }],
};
const ACCEPTED = {
  advisory: "GHSA-cxww-7g56-2vh6",
  action: "actions/checkout",
  approved: "2026-12-01",
  expires: "2026-12-20",
  why: "No fixed version yet; the job runs no artifact.",
};

test("passes a version no advisory affects, and fails on any advisory not withdrawn, naming the fix", async () => {
  assert.deepEqual(await actionAdvisoryProblems([ref()], routes(clean())), []);
  const withdrawn = { ...ADVISORY, ghsa_id: "GHSA-2222-3333-4444", withdrawn_at: "2026-01-01T00:00:00Z" };
  const [problem, ...rest] = await actionAdvisoryProblems([ref()], routes(clean(undefined, { reviewed: { status: 200, json: [ADVISORY, withdrawn] } })));
  assert.deepEqual(rest, []);
  assert.match(problem, /GHSA-cxww-7g56-2vh6 \(high, reviewed\)/);
  assert.match(problem, /first fixed in 4\.1\.3/);
  assert.doesNotMatch(problem, /\n/);
});

test("fails closed when the advisory database cannot be read", async () => {
  for (const unreadable of [{ status: 500, json: {} }, { status: 200, json: { message: "x" } }, { status: 200, json: [1] }, new Error("network error (boom)")]) {
    const problems = await actionAdvisoryProblems([ref()], routes(clean(undefined, { unreviewed: unreadable })));
    assert.match(problems[0] ?? "", /fails closed/);
  }
});

test("accepts an advisory the owner accepted, through its expiry day, for that action only, and never malware", async () => {
  const reviewed = routes(clean(undefined, { reviewed: { status: 200, json: [ADVISORY] } }));
  assert.deepEqual(await actionAdvisoryProblems([ref()], reviewed, { accepted: [ACCEPTED], today: "2026-12-02" }), []);
  assert.deepEqual(await actionAdvisoryProblems([ref()], reviewed, { accepted: [ACCEPTED], today: "2026-12-20" }), []);
  assert.notDeepEqual(await actionAdvisoryProblems([ref()], reviewed, { accepted: [ACCEPTED], today: "2026-12-21" }), []);
  assert.notDeepEqual(await actionAdvisoryProblems([ref()], reviewed, { accepted: [{ ...ACCEPTED, action: "actions/setup-node" }], today: "2026-12-02" }), []);
  const malware = routes(clean(undefined, { malware: { status: 200, json: [ADVISORY] } }));
  const [problem] = await actionAdvisoryProblems([ref()], malware, { accepted: [ACCEPTED], today: "2026-12-02" });
  assert.match(problem, /malware/);
  assert.match(problem, /pin another commit/);
});

for (const [entry, what] of [
  [{ ...ACCEPTED, advisory: "GHSA-0000-0000-0000" }, "names no GitHub advisory"],
  [{ ...ACCEPTED, action: "someone/else" }, "not on this repository's list"],
  [{ ...ACCEPTED, approved: "2026-02-30" }, "approval date and expiry"],
  [{ ...ACCEPTED, expires: "2027-01-15" }, "30 days at most"],
  [{ ...ACCEPTED, expires: "2026-12-01" }, "30 days at most"],
  [{ ...ACCEPTED, approved: "2026-12-05" }, "a date still to come"],
  [{ ...ACCEPTED, why: " " }, "gives no reason"],
  [{ ...ACCEPTED, why: "known malware, tolerated" }, "is for malware"],
  [{ ...ACCEPTED, extra: 1 }, "which no one reviewed"],
  ["GHSA-cxww-7g56-2vh6", "not a mapping"],
]) {
  test(`keeps the accepted list's rules: ${what}`, () => {
    const problems = acceptedAdvisoryProblems([entry], { actions: ["actions/checkout"], today: "2026-12-02" });
    assert.ok(problems.some((problem) => problem.includes(what)), problems.join("\n"));
  });
}

test("fails an accepted list that is not a list; an expired entry only warns and accepts nothing", () => {
  assert.notDeepEqual(acceptedAdvisoryProblems(ACCEPTED, { actions: ["actions/checkout"], today: "2026-12-02" }), []);
  const expired = { ...ACCEPTED, approved: "2026-11-01", expires: "2026-11-20" };
  assert.deepEqual(acceptedAdvisoryProblems([expired], { actions: ["actions/checkout"], today: "2026-12-02" }), []);
  const [warning] = acceptedAdvisoryWarnings([expired], { actions: ["actions/checkout"], today: "2026-12-02" });
  assert.match(warning, /expired on 2026-11-20/);
  assert.deepEqual(acceptingEntries([expired], "2026-12-02"), []);
});

// --- Asking GitHub again ------------------------------------------------------------------------------------------

/** A clock the stand-in API and the waits move; `sleep` records each wait. */
function clock() {
  const state = { time: 1_800_000_000_000, slept: /** @type {number[]} */ ([]) };
  return { state, now: () => state.time, sleep: async (ms) => { state.slept.push(ms); state.time += ms; } };
}
/** A stand-in API answering in turn; each call takes `perCall` ms of the clock. */
function scripted(answers, c, perCall = 0) {
  const queue = [...answers];
  const seen = [];
  const api = async (_path, options) => {
    seen.push(options.timeoutMs);
    if (c) c.state.time += perCall;
    const next = queue.shift();
    if (next instanceof Error) throw next;
    return next;
  };
  return Object.assign(api, { seen });
}

test("asks again on a rate limit, a server error and a network error", async () => {
  const c = clock();
  const got = await retrying(scripted([{ status: 429 }, { status: 502 }, new Error("connection reset"), { status: 200, json: {} }], c), c)("/x");
  assert.equal(got.status, 200);
  assert.deepEqual(c.state.slept, [1000, 2000, 4000]);
});

test("passes on a plain 403 and a 404 at once", async () => {
  for (const status of [403, 404, 422]) {
    const c = clock();
    assert.equal((await retrying(scripted([{ status }], c), c)("/x")).status, status);
    assert.deepEqual(c.state.slept, []);
  }
});

test("waits what Retry-After asks, a minute at most, and for the primary limit's reset when it is near", async () => {
  let c = clock();
  await retrying(scripted([{ status: 403, retryAfter: "7" }, { status: 429, retryAfter: "600" }, { status: 200 }], c), c)("/x");
  assert.deepEqual(c.state.slept, [7000, 60000]);
  c = clock();
  const soon = String(Math.floor(c.state.time / 1000) + 20);
  await retrying(scripted([{ status: 403, rateLimitRemaining: "0", rateLimitReset: soon }, { status: 200 }], c), c)("/x");
  assert.deepEqual(c.state.slept, [21000]);
  c = clock();
  const far = String(Math.floor(c.state.time / 1000) + 3600);
  await assert.rejects(retrying(scripted([{ status: 429, rateLimitRemaining: "0", rateLimitReset: far }], c), c)("/x"), /more than 1 min away/);
});

test("gives up after four tries, and every request of a run shares one budget", async () => {
  let c = clock();
  await assert.rejects(retrying(scripted(Array(4).fill({ status: 502 }), c), c)("/x"), /server error \(502\), gave up after 4 tries/);
  c = clock();
  const api = scripted(Array(20).fill({ status: 429, retryAfter: "60" }), c, 1000);
  const call = retrying(api, c);
  for (let index = 0; index < 3; index += 1) {
    await assert.rejects(call("/x"), /gave up/);
  }
  await assert.rejects(call("/y"), /rate limited \(429\), gave up after 6 min/);
  assert.ok(c.state.time - 1_800_000_000_000 <= GITHUB_API_BUDGET_MS);
  assert.ok(api.seen.every((timeout) => timeout <= GITHUB_API_TIMEOUT_MS));
  assert.ok(GITHUB_API_BUDGET_MS + GITHUB_API_TIMEOUT_MS < 10 * 60_000);
});

test("asks again without the token when GitHub refuses it, once, and passes a rate limit on", async () => {
  // CI's own token was refused (403) for a public action's tag (aquasecurity/trivy-action, in another repository),
  // though GitHub answers anyone without one. A public action needs none.
  const fetchWith = (answers, calls) => async (_path, token) => {
    calls.push(token);
    return answers[token ?? "none"];
  };
  let calls = [];
  let got = await githubApiOnce("/x", { timeoutMs: 5, token: "t", fetchOnce: fetchWith({ t: { status: 403 }, none: { status: 200, json: {} } }, calls) });
  assert.deepEqual([got.status, calls], [200, ["t", undefined]]);
  calls = [];
  got = await githubApiOnce("/x", { timeoutMs: 5, token: "t", fetchOnce: fetchWith({ t: { status: 401 }, none: { status: 404 } }, calls) });
  assert.deepEqual([got.status, calls], [404, ["t", undefined]]);
  for (const limited of [{ status: 403, rateLimitRemaining: "0" }, { status: 403, retryAfter: "5" }, { status: 429 }]) {
    calls = [];
    got = await githubApiOnce("/x", { timeoutMs: 5, token: "t", fetchOnce: fetchWith({ t: limited }, calls) });
    assert.deepEqual([got.status, calls], [limited.status, ["t"]]);
  }
  calls = [];
  got = await githubApiOnce("/x", { timeoutMs: 5, token: "", fetchOnce: fetchWith({ none: { status: 403 } }, calls) });
  assert.deepEqual([got.status, calls], [403, [undefined]]);
});

// --- Malware by its own type (the template's #25) ------------------------------------------------------------------

test("never accepts an advisory whose own type is malware, whatever kind was asked for", async () => {
  const own = { ...ADVISORY, type: "malware" };
  const reviewed = routes(clean(undefined, { reviewed: { status: 200, json: [own] } }));
  const [problem] = await actionAdvisoryProblems([ref()], reviewed, { accepted: [ACCEPTED], today: "2026-12-02" });
  assert.match(problem, /malware/);
  assert.match(problem, /pin another commit/);
});

// --- Jobs that can see a secret, pinned whole (as Slink's review found the release's must be) ----------------------

const DEPLOY =
  "on:\n  push:\n    branches: [main]\npermissions:\n  contents: read\njobs:\n" +
  "  deploy:\n    runs-on: ubuntu-latest\n    timeout-minutes: 10\n    environment: production\n    steps:\n" +
  `      - uses: actions/checkout@${SHA} # v7.0.1\n        with:\n          persist-credentials: false\n` +
  "      - run: node scripts/deploy.mjs\n        env:\n          CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}\n";
const withJobs = (jobs = {}) => ({ ...pins(), jobs });

test("a job that can see a secret is pinned whole by its digest, and a change fails until it is pinned again", () => {
  const workflow = readWorkflow("deploy.yml", DEPLOY);
  const digest = jobDigest(workflow, "deploy");
  assert.match(digest, /^[0-9a-f]{64}$/);
  const unpinned = workflowProblems([workflow], withJobs());
  assert.ok(unpinned.some((problem) => problem.includes("deploy.yml deploy") && problem.includes("not pinned") && problem.includes(digest)), unpinned.join("\n"));
  assert.deepEqual(workflowProblems([workflow], withJobs({ "deploy.yml deploy": digest })), []);
  const changed = readWorkflow("deploy.yml", DEPLOY.replace("node scripts/deploy.mjs", "npx wrangler deploy"));
  assert.ok(workflowProblems([changed], withJobs({ "deploy.yml deploy": digest })).some((problem) => problem.includes("has changed since it was pinned")));
  assert.ok(workflowProblems([workflow], withJobs({ "deploy.yml deploy": digest, "deploy.yml gone": "0".repeat(64) })).some((problem) => problem.includes("no such job")));
});

test("finds every job that can see a secret, however it is written, but never the job's own token", () => {
  for (const text of ["echo ${{ secrets.X }}", "echo '${{ toJSON(secrets) }}'", '"echo ${{ \\x73ecrets.X }}"', "echo ${{ SECRETS.X }}"]) {
    const workflow = readWorkflow("ci.yml", `on: push\njobs:\n  a:\n    runs-on: x\n    steps:\n      - run: ${text}\n`);
    assert.deepEqual(secretJobs([workflow]).map(({ job }) => job), ["a"], text);
  }
  const environment = readWorkflow("ci.yml", "on: push\njobs:\n  a:\n    runs-on: x\n    environment: production\n    steps: []\n");
  assert.deepEqual(secretJobs([environment]).map(({ job }) => job), ["a"]);
  const inherit = readWorkflow("ci.yml", "on: push\njobs:\n  a:\n    uses: ./.github/workflows/b.yml\n    secrets: inherit\n");
  assert.deepEqual(secretJobs([inherit]).map(({ job }) => job), ["a"]);
  assert.deepEqual(secretJobs([readWorkflow("ci.yml", "on: push\njobs:\n  a:\n    runs-on: x\n    steps:\n      - run: echo ${{ github.token }}\n")]), []);
});

test("a digest ignores comments, key order, quotes and action commits, but no value", () => {
  const base = jobDigest(readWorkflow("deploy.yml", DEPLOY), "deploy");
  assert.equal(jobDigest(readWorkflow("deploy.yml", DEPLOY.replace("      - run: node", "      # a note\n      - run: node")), "deploy"), base);
  assert.equal(jobDigest(readWorkflow("deploy.yml", DEPLOY.replace("    timeout-minutes: 10\n    environment: production\n", "    environment: production\n    timeout-minutes: 10\n")), "deploy"), base);
  assert.equal(jobDigest(readWorkflow("deploy.yml", DEPLOY.replace(`actions/checkout@${SHA} # v7.0.1`, `actions/checkout@${OTHER} # v7.0.2`)), "deploy"), base);
  for (const [from, to] of [["timeout-minutes: 10", "timeout-minutes: 11"], ["branches: [main]", "branches: [main, dev]"], ["contents: read\njobs", "contents: write\njobs"]]) {
    assert.notEqual(jobDigest(readWorkflow("deploy.yml", DEPLOY.replace(from, to)), "deploy"), base, from);
  }
});

test("a digest covers its workflow's env and defaults: dropping either from the digest fails here", () => {
  const text = DEPLOY.replace("permissions:\n  contents: read\njobs:", "permissions:\n  contents: read\nenv:\n  A: one\ndefaults:\n  run:\n    shell: bash\njobs:");
  const base = jobDigest(readWorkflow("deploy.yml", text), "deploy");
  assert.notEqual(jobDigest(readWorkflow("deploy.yml", text.replace("A: one", "A: two")), "deploy"), base);
  assert.notEqual(jobDigest(readWorkflow("deploy.yml", text.replace("shell: bash", "shell: sh")), "deploy"), base);
});

test("a workflow's env or defaults naming secrets makes each of its jobs one that can see a secret", () => {
  for (const top of ["env:\n  T: ${{ secrets.T }}\n", "defaults:\n  run:\n    working-directory: ${{ secrets.DIR }}\n"]) {
    const text = `on: push\npermissions:\n  contents: read\n${top}jobs:\n  a:\n    runs-on: x\n    steps: []\n  b:\n    runs-on: x\n    steps: []\n`;
    const why = "its workflow's env or defaults name secrets";
    assert.deepEqual(secretJobs([readWorkflow("ci.yml", text)]).map(({ job, why: reason }) => [job, reason]), [["a", why], ["b", why]], top);
  }
});

test("refuses a job pinned twice, and a job pin that is not { job, digest }", () => {
  const root = mkdtempSync(join(tmpdir(), "workflow-pins-"));
  mkdirSync(join(root, ".github"));
  const write = (jobs) => writeFileSync(join(root, ".github", "workflow-pins.json"), JSON.stringify({ actions: [], acceptedAdvisories: [], jobs }));
  const digest = "a".repeat(64);
  write([{ job: "ci.yml action-tags", digest }, { job: "ci.yml action-tags", digest: "b".repeat(64) }]);
  assert.throws(() => readPins(root), /ci\.yml action-tags is pinned twice/);
  for (const entry of [{ job: "ci.yml action-tags", digest: 5 }, { job: "ci.yml action-tags", digest: "abc" }, { job: 1, digest }, { job: "ci.yml action-tags", digest, more: 1 }, "ci.yml action-tags"]) {
    write([entry]);
    assert.throws(() => readPins(root), /each job is \{ job, digest \}/, JSON.stringify(entry));
  }
  write({ "ci.yml action-tags": digest });
  assert.throws(() => readPins(root), /"jobs" is a list/);
  write([{ job: "ci.yml action-tags", digest }]);
  assert.deepEqual(readPins(root).jobs, { "ci.yml action-tags": digest });
});

test("prints every pin only while no rule is broken", () => {
  const workflow = readWorkflow("deploy.yml", DEPLOY);
  assert.deepEqual(printablePins([workflow], withJobs()), { problems: [], jobs: { "deploy.yml deploy": jobDigest(workflow, "deploy") } });
  const broken = readWorkflow("deploy.yml", DEPLOY.replace(`actions/checkout@${SHA} # v7.0.1`, "actions/checkout@main"));
  const printed = printablePins([broken], withJobs());
  assert.notDeepEqual(printed.problems, []);
  assert.deepEqual(printed.jobs, {});
});

// --- This repository ------------------------------------------------------------------------------------------------

test("only the collector's collect job can see a secret, and it and the tag check are pinned whole", () => {
  // The collector reads its five secrets in the main-only collector environment (docs/DELIVERY.md); a change to
  // the job, or to its workflow's on, env, defaults, permissions or concurrency, fails until a person re-pins it.
  const workflows = readWorkflows(ROOT);
  assert.deepEqual(secretJobs(workflows).map(({ workflow, job }) => `${workflow.name} ${job}`), ["collector.yml collect"]);
  assert.deepEqual(Object.keys(readPins(ROOT).jobs).sort(), ["ci.yml action-tags", "collector.yml collect"]);
});

test("this repository's workflows keep the rule offline, with the pins listing exactly the actions they use", () => {
  const workflows = readWorkflows(ROOT);
  assert.deepEqual(workflows.map((workflow) => workflow.name).sort(), ["audit.yml", "ci.yml", "collector.yml"]);
  const read = readPins(ROOT);
  assert.deepEqual(workflowProblems(workflows, read), []);
  assert.deepEqual(read.acceptedAdvisories, []);
  assert.deepEqual([...read.actions].sort(), [...new Set(actionRefs(workflows).map(({ action }) => action))].sort());
});

test("the command prints one JSON line and exits by its verdict", () => {
  const done = spawnSync(process.execPath, [CLI], { encoding: "utf8" });
  assert.equal(done.status, 0, done.stderr);
  const report = JSON.parse(done.stdout.trim().split("\n").at(-1));
  assert.equal(report.ok, true);
  assert.match(report.tags, /action-tags/);
  const usage = spawnSync(process.execPath, [CLI, "--bogus"], { encoding: "utf8" });
  assert.equal(usage.status, 1);
  assert.equal(JSON.parse(usage.stdout.trim()).ok, false);
});
