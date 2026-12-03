#!/usr/bin/env node
/**
 * node .github/scripts/workflow-pins.mjs [--online | --print]
 *
 * Checks the workflows against the pins in .github/workflow-pins.json and prints one JSON line. Exits 1 with every
 * problem, one sentence each, if anything is wrong. An accepted advisory past its expiry is a warning, not a problem:
 * on stderr, and as an annotation in GitHub Actions. Ported from Northglass-Labs/app-template's
 * scripts/release/workflow-pins.mjs (see scripts/lib/workflows.mjs for what is left out and what is added).
 *
 *   (none)     Every action pinned to a commit with its full version in a comment, the same commit wherever it is used,
 *              on the pins' list, at or above the minimum version the pins set for it; nothing YAML readers disagree
 *              on; no pull_request_target or workflow_run trigger; no unsecure commands. `npm test` runs it too.
 *   --online   The offline check, then each action's tag asked of GitHub's API (GH_TOKEN, when set, is sent; a public
 *              action needs none, so a request whose token GitHub refuses is asked again without it): the tag must be
 *              the pinned commit, an annotated tag peeled. Then GitHub's advisory database, for each pinned version:
 *              any advisory not withdrawn fails it, but one the owner has accepted for that action in the pins'
 *              acceptedAdvisories, through its expiry day (30 days at most), and never a malware advisory. Each request
 *              is made again on a rate limit, a server error or a network error, four tries at most, all of them
 *              sharing one budget of 6 min: giving up, the check fails, naming what GitHub last answered.
 *   --print    The digest of every job held to a pin (every job that can see a secret, and the tag check), as the
 *              workflows now stand, for a person to review and pin: none while any rule is broken, so a re-pin cannot
 *              bless what the rules refuse. It writes nothing; pinning again is a change the owner approves.
 */
import { fileURLToPath } from "node:url";
import {
  acceptedAdvisoryWarnings,
  acceptingEntries,
  actionAdvisoryProblems,
  actionRefs,
  actionTagProblems,
  githubApiOnce,
  PINS_FILE,
  printablePins,
  readPins,
  readWorkflows,
  retrying,
  workflowProblems,
} from "./workflows.mjs";

/** The repository this script is in: two folders up from .github/scripts/. */
const ROOT = fileURLToPath(new URL("../..", import.meta.url));

/**
 * A workflow command's message, escaped as GitHub reads one: a newline or a % in it cannot start another command.
 *
 * @param {string} text
 */
const commandText = (text) => text.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");

/**
 * @param {string[]} problems
 */
function fail(problems) {
  console.log(JSON.stringify({ ok: false, problems }));
  for (const problem of problems) {
    process.stderr.write(`workflow-pins: ${problem}\n`);
  }
  process.exitCode = 1;
}

try {
  const [mode, ...rest] = process.argv.slice(2);
  if (rest.length > 0 || (mode !== undefined && mode !== "--online" && mode !== "--print")) {
    throw new Error("Usage: node .github/scripts/workflow-pins.mjs [--online | --print]");
  }
  const workflows = readWorkflows(ROOT);
  const pins = readPins(ROOT);
  if (mode === "--print") {
    const printed = printablePins(workflows, pins);
    if (printed.problems.length > 0) {
      fail(printed.problems);
    } else {
      console.log(JSON.stringify({ ok: true, jobs: Object.entries(printed.jobs).map(([job, digest]) => ({ job, digest })) }));
    }
    process.exit();
  }
  const problems = workflowProblems(workflows, pins);
  const refs = actionRefs(workflows);
  // An expired accepted entry: loud, never a failure here (it accepts nothing online).
  const warnings = acceptedAdvisoryWarnings(pins.acceptedAdvisories, { actions: pins.actions });
  for (const warning of warnings) {
    process.stderr.write(`workflow-pins: warning: ${warning}\n`);
    if (process.env.GITHUB_ACTIONS === "true") {
      console.log(`::warning title=An accepted advisory has expired::${commandText(warning)}`);
    }
  }
  const accepting = acceptingEntries(pins.acceptedAdvisories);
  if (mode === "--online" && problems.length === 0) {
    const api = retrying((path, options) => githubApiOnce(path, options));
    problems.push(...(await actionTagProblems(refs, api)), ...(await actionAdvisoryProblems(refs, api, { accepted: pins.acceptedAdvisories })));
  }
  if (problems.length > 0) {
    fail(problems);
  } else {
    console.log(
      JSON.stringify({
        ok: true,
        workflows: workflows.length,
        actions: refs.map(({ action, sha, version }) => `${action}@${sha} # ${version}`),
        tags:
          mode === "--online"
            ? "each version's tag is its pinned commit"
            : "not checked here: CI's action-tags job asks GitHub that each version's tag is its pinned commit (--online)",
        advisories:
          mode === "--online"
            ? `no advisory in GitHub's database affects any pinned version${accepting.length > 0 ? ", but those the owner has accepted until a date (accepted)" : ""}`
            : "not checked here: CI's action-tags job asks GitHub's advisory database about each pinned version (--online)",
        accepted: accepting.map(({ advisory, action, expires }) => `${advisory} for ${action} until ${expires}`),
        warnings,
        pins: PINS_FILE,
      }),
    );
  }
} catch (error) {
  fail([error instanceof Error ? error.message : String(error)]);
}
