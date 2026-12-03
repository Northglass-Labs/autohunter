/**
 * The action pins check (.github/scripts/workflow-pins.mjs, CI's action-tags job), ported from Northglass-Labs/app-template's
 * scripts/release/lib/workflows.mjs (main 359ec3c): the reader and the pin, tag, advisory and retry rules are the
 * template's, with the cases its reviews found (.github/scripts/workflow-pins.test.mjs), through Pitterpat's and Can We Eat That's ports. A job
 * that can see a secret is pinned whole by its digest (none can here; the tag check is pinned as the template pins it).
 * Left out: the template's allow-list for a job that holds a deploy secret, since none does here
 * (.github/scripts/workflows.test.mjs holds every workflow but the collector's to naming no secret). Added, as in Slink's port: a `uses` that
 * is not text is refused, the two triggers that run what a pull request controls with secrets are refused, a token
 * GitHub refuses is not needed for a public action, so such a request is asked again without it, an advisory whose own
 * type is malware is never accepted, and the pins file is read strictly.
 *
 * Workflows are read as GitHub reads them, with a YAML 1.2 parser (the `yaml` package, as GitHub's own language
 * services use), and judged by the values it gives. Anchors, aliases, merge keys, explicit tags, keys that are not
 * text and more than one document are refused outright, and so is every character YAML readers disagree on (NEL, LS,
 * PS: a line break to libyaml, not to yaml), a byte-order mark past the start, a control character and a lone
 * carriage return.
 *
 * Every action is pinned to a commit, with its full version in a comment, the same commit wherever it is used; the
 * pins leave the commit out, and CI's action-tags job checks online that each version's tag is that commit. The pins
 * set each action's minimum version, below which a pin fails offline (a downgrade to a release with a known flaw
 * passes the tag check, since its tag is its commit), and the action-tags job fails on any advisory GitHub's database
 * has for a pinned version.
 */
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isScalar, parseAllDocuments, visit } from "yaml";

/**
 * @typedef {object} Uses
 * @property {string} value     A `uses` as parsed.
 * @property {string} comment   The comment on its line, which names the action's version; "" for none.
 *
 * @typedef {object} Workflow
 * @property {string} name    The file's name in .github/workflows/.
 * @property {Record<string, unknown>} value   The workflow as parsed; empty when it could not be read.
 * @property {Uses[]} uses    Every `uses` in it, with its comment.
 * @property {string[]} problems   What could not be read.
 *
 * @typedef {object} ActionRef
 * @property {string} action    `owner/name`, or `owner/name/path` for an action in a folder of its repository.
 * @property {string} sha       The commit it is pinned to.
 * @property {string} version   The version its comment names: `vX.Y.Z`.
 *
 * @typedef {object} ApiAnswer
 * @property {number} status
 * @property {unknown} [json]
 * @property {string | null} [retryAfter]           The Retry-After header.
 * @property {string | null} [rateLimitRemaining]   The x-ratelimit-remaining header.
 * @property {string | null} [rateLimitReset]       The x-ratelimit-reset header: when the limit resets, in seconds since 1970.
 */

/** Where the pins are: the actions the workflows may use, each with its minimum version, and the accepted advisories. */
export const PINS_FILE = ".github/workflow-pins.json";

/**
 * A plain object, as YAML gives a mapping.
 *
 * @type {(value: unknown) => value is Record<string, unknown>}
 */
const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

/**
 * The first line of a message.
 *
 * @param {unknown} text
 */
const firstLine = (text) => String(text).split("\n")[0] ?? "";

/**
 * What YAML readers disagree on, or no workflow needs: NEL (U+0085), LS (U+2028) and PS (U+2029), a line break to
 * libyaml and PyYAML and none to yaml and js-yaml, so a comment to one is a key to another; a byte-order mark anywhere
 * but first; every other control character but tab, LF and CR; and a CR that no LF follows.
 */
const STRAY = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u2028\u2029]|\r(?!\n)|(?<!^)\uFEFF/u;

/**
 * One workflow file, read as YAML 1.2.
 *
 * @param {string} name
 * @param {string} text
 * @returns {Workflow}
 */
export function readWorkflow(name, text) {
  /** @type {string[]} */
  const problems = [];
  /** @param {string} what */
  const refuse = (what) => problems.push(`${name}: ${what}, so what it runs could not be judged: write the workflow without it`);
  /** @type {Uses[]} */
  const uses = [];
  /** @type {Workflow} */
  const unread = { name, value: {}, uses: [], problems };
  const stray = STRAY.exec(text);
  if (stray) {
    const before = text.slice(0, stray.index);
    const line = before.split("\n").length;
    const column = stray.index - before.lastIndexOf("\n");
    const code = (stray[0].codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0");
    refuse(
      `it holds U+${code} at line ${line}, column ${column}: a character YAML readers disagree on (NEL, LS and PS are a ` +
        "line break to one and not to another), a byte-order mark past the start, a control character or a lone " +
        "carriage return",
    );
    return unread;
  }
  const documents = parseAllDocuments(text, { version: "1.2", uniqueKeys: true, merge: false, prettyErrors: false });
  const list = Array.isArray(documents) ? documents : [];
  if (list.length !== 1) {
    refuse(`it holds ${list.length} YAML documents, where a workflow is one`);
    return unread;
  }
  const document = list[0];
  if (!document) {
    return unread;
  }
  for (const error of [...document.errors, ...document.warnings]) {
    refuse(`YAML reads it with ${error.code} (${firstLine(error.message)})`);
  }
  visit(document, {
    Alias(_, node) {
      refuse(`it uses the YAML alias ${node.source ? `*${node.source}` : "*"}`);
    },
    Node(_, node) {
      if (node.anchor) {
        refuse(`it uses the YAML anchor &${node.anchor}`);
      }
      if (node.tag) {
        refuse(`it gives a value the explicit tag ${node.tag}`);
      }
    },
    Pair(_, pair) {
      const key = isScalar(pair.key) ? pair.key.value : pair.key;
      if (typeof key !== "string") {
        refuse(`it has a key that is not text (${JSON.stringify(key ?? null)})`);
      } else if (key === "<<") {
        refuse("it uses a YAML merge key (<<)");
      } else if (key === "uses") {
        // Nothing the check cannot read passes it: an empty, listed or mapped `uses` is refused, never skipped.
        if (isScalar(pair.value) && typeof pair.value.value === "string") {
          uses.push({ value: pair.value.value, comment: (pair.value.comment ?? "").trim() });
        } else {
          refuse("it has a uses that is not text");
        }
      }
    },
  });
  if (problems.length > 0) {
    return unread;
  }
  const value = document.toJS({ maxAliasCount: 0 });
  if (!isRecord(value)) {
    refuse("it is not a mapping at its top");
    return unread;
  }
  if (!isRecord(value.jobs) || Object.keys(value.jobs).length === 0) {
    refuse("it lists no jobs");
  }
  for (const [jobName, job] of Object.entries(isRecord(value.jobs) ? value.jobs : {})) {
    if (!isRecord(job)) {
      refuse(`its job ${jobName} is not a mapping`);
    } else if ("steps" in job) {
      if (!Array.isArray(job.steps)) {
        refuse(`the steps of its job ${jobName} are not a list`);
      } else {
        job.steps.forEach((step, index) => {
          if (!isRecord(step)) {
            refuse(`step ${index + 1} of its job ${jobName} is not a mapping`);
          }
        });
      }
    } else if (!("uses" in job)) {
      refuse(`its job ${jobName} has neither steps nor uses`);
    }
  }
  return { name, value, uses, problems };
}

/**
 * Every workflow in a repository's .github/workflows/ (`.yml` and `.yaml`), by name.
 *
 * @param {string} root
 * @returns {Workflow[]}
 */
export function readWorkflows(root) {
  const dir = join(root, ".github", "workflows");
  if (!existsSync(dir)) {
    return [];
  }
  return readdirSync(dir)
    .filter((name) => /\.ya?ml$/.test(name))
    .sort()
    .map((name) => readWorkflow(name, readFileSync(join(dir, name), "utf8")));
}

/**
 * Every string in a parsed value, its keys included.
 *
 * @param {unknown} value
 * @returns {string[]}
 */
function texts(value) {
  if (typeof value === "string") {
    return [value];
  }
  if (Array.isArray(value)) {
    return value.flatMap(texts);
  }
  if (isRecord(value)) {
    return Object.entries(value).flatMap(([key, entry]) => [key, ...texts(entry)]);
  }
  return [];
}

/**
 * The events that start a workflow, however `on` is written.
 *
 * @param {unknown} on
 * @returns {string[]}
 */
function eventsOf(on) {
  if (typeof on === "string") {
    return [on];
  }
  if (Array.isArray(on)) {
    return on.filter((event) => typeof event === "string");
  }
  return isRecord(on) ? Object.keys(on) : [];
}

/** Triggers that run a workflow with this repository's secrets and a write token on what a pull request or another run controls. */
const UNSAFE_EVENTS = ["pull_request_target", "workflow_run"];

/** An action pinned to a commit: `owner/name` (or a folder of it) at 40 hex digits. */
const PINNED_ACTION = /^([\w.-]+\/[\w.-]+(?:\/[\w.-]+)*)@([0-9a-f]{40})$/;

/** A full version, as the pins and the comments write one. */
const VERSION = /^v\d+\.\d+\.\d+$/;

/** A workflow of this repository called as a job: no action. */
const LOCAL_WORKFLOW = /^\.\/\.github\/workflows\/[^/@\s]+$/;

/**
 * A full version's parts, as numbers: `v8.0.10` is [8, 0, 10].
 *
 * @param {string} version   `vX.Y.Z`.
 */
const versionParts = (version) => version.slice(1).split(".").map(Number);

/**
 * Whether a version is below another, part by part, as numbers (v8.0.9 is below v8.0.10).
 *
 * @param {string} version
 * @param {string} minimum
 */
function isBelow(version, minimum) {
  const [a, b] = [versionParts(version), versionParts(minimum)];
  const index = a.findIndex((part, at) => part !== b[at]);
  return index !== -1 && (a[index] ?? 0) < (b[index] ?? 0);
}

/**
 * What a repository's actions give against the rule, in every workflow: each `uses` an action on the repository's
 * list, pinned to a commit, with its full version in the comment on its line (`# vX.Y.Z`, which Dependabot keeps), at
 * or above the minimum version the pins set for it, and one commit and one version for an action wherever it is used.
 * A workflow of this repository called as a job is no action.
 *
 * @param {Workflow[]} workflows
 * @param {string[]} actions
 * @param {Record<string, string>} minimums
 * @returns {string[]}
 */
function actionPinProblems(workflows, actions, minimums) {
  /** @type {string[]} */
  const problems = [];
  /** @type {Map<string, Set<string>>} */
  const seen = new Map();
  for (const workflow of workflows) {
    for (const { value, comment } of workflow.uses) {
      const uses = value.trim();
      if (LOCAL_WORKFLOW.test(uses)) {
        continue;
      }
      const pinned = PINNED_ACTION.exec(uses);
      if (!pinned) {
        problems.push(`${workflow.name}: it uses ${JSON.stringify(value)}, which is not an action pinned to a commit (owner/name@<40 hex digits>): a tag or a branch moves, and a local or container action is code no pin holds`);
        continue;
      }
      const [, action = "", sha = ""] = pinned;
      if (!actions.includes(action)) {
        problems.push(`${workflow.name}: it uses ${action}, which is not on this repository's list of actions (${PINS_FILE}, "actions": ${actions.join(", ") || "none"})`);
      }
      if (!VERSION.test(comment)) {
        problems.push(`${workflow.name}: its ${action}@${sha} has ${comment ? `the comment ${JSON.stringify(`# ${comment}`)}` : "no comment"}, where it names its full version (# vX.Y.Z), which CI's tag check holds the commit to`);
        continue;
      }
      const minimum = Object.hasOwn(minimums, action) ? minimums[action] : undefined;
      if (minimum === undefined || !VERSION.test(minimum)) {
        problems.push(
          `${workflow.name}: ${action} has ${minimum === undefined ? "no minimum version" : `the minimum ${JSON.stringify(minimum)}, not a full version (vX.Y.Z),`} ` +
            `in ${PINS_FILE}: each action has one, at or below the version pinned now, and a pin below it fails`,
        );
      } else if (isBelow(comment, minimum)) {
        problems.push(
          `${workflow.name}: its ${action}@${sha} # ${comment} is below the minimum version ${minimum} that ${PINS_FILE} ` +
            "sets for it: a downgrade, which the tag check passes (an old version's tag is its commit), brings back what " +
            "later versions fixed. Pin the action at or above it; lowering the minimum is a deliberate edit of the pins, " +
            "never a way to make this pass",
        );
      }
      seen.set(action, (seen.get(action) ?? new Set()).add(`${sha} # ${comment}`));
    }
  }
  for (const [action, pins] of seen) {
    if (pins.size > 1) {
      problems.push(`${action} is pinned as ${[...pins].sort().join(" and as ")}: one commit and one version for an action, wherever it is used`);
    }
  }
  return problems;
}

/**
 * Every action's commit and version, once each, as the workflows pin them: what CI's tag check asks GitHub about.
 *
 * @param {Workflow[]} workflows
 * @returns {ActionRef[]}
 */
export function actionRefs(workflows) {
  /** @type {Map<string, ActionRef>} */
  const refs = new Map();
  for (const workflow of workflows) {
    for (const { value, comment } of workflow.uses) {
      const pinned = PINNED_ACTION.exec(value.trim());
      if (pinned && VERSION.test(comment)) {
        const [, action = "", sha = ""] = pinned;
        refs.set(`${action}@${sha} # ${comment}`, { action, sha, version: comment });
      }
    }
  }
  return [...refs.values()].sort((a, b) => a.action.localeCompare(b.action) || a.version.localeCompare(b.version));
}

/**
 * Whether each action's commit is its version's tag, as GitHub's API answers: the tag's ref, and an annotated tag
 * peeled to its commit. A commit of a fork shares the action repository's object store, so `owner/name@<a fork's
 * commit>` runs the fork's code under the action's name; only the tag ties the commit to what was released. Fails on a
 * commit that is not the tag's, a missing tag, and any answer or error it cannot read: it never passes a check it could
 * not make.
 *
 * @param {ActionRef[]} refs
 * @param {(path: string) => Promise<ApiAnswer>} api   GET on GitHub's REST API.
 * @returns {Promise<string[]>}
 */
export async function actionTagProblems(refs, api) {
  /** @type {string[]} */
  const problems = [];
  for (const { action, sha, version } of refs) {
    const [owner, repository] = action.split("/");
    const where = `${action}@${sha} # ${version}`;
    try {
      let answer = await api(`/repos/${owner}/${repository}/git/ref/tags/${encodeURIComponent(version)}`);
      if (answer.status === 404) {
        problems.push(`${where}: ${owner}/${repository} has no tag ${version}`);
        continue;
      }
      let object = isRecord(answer.json) && isRecord(answer.json.object) ? answer.json.object : null;
      for (let depth = 0; answer.status === 200 && object?.type === "tag" && depth < 5; depth += 1) {
        answer = await api(`/repos/${owner}/${repository}/git/tags/${String(object.sha)}`);
        object = isRecord(answer.json) && isRecord(answer.json.object) ? answer.json.object : null;
      }
      if (answer.status !== 200 || object === null || object.type !== "commit" || typeof object.sha !== "string") {
        problems.push(`${where}: GitHub's answer for the tag ${version} could not be read (status ${answer.status}), so the commit was not checked: the check fails closed`);
      } else if (object.sha !== sha) {
        problems.push(`${where}: the tag ${version} of ${owner}/${repository} is the commit ${object.sha}, not ${sha}; a commit of a fork runs under the action's name, so a workflow names the tag's commit`);
      }
    } catch (error) {
      problems.push(`${where}: GitHub could not be asked about the tag ${version} (${firstLine(error instanceof Error ? error.message : error)}): the check fails closed`);
    }
  }
  return problems;
}

/** How many times in all one request to GitHub's API is made, at most. */
const API_ATTEMPTS = 4;

/** The longest wait between two tries, whatever Retry-After or a rate limit's reset says. */
const API_MAX_WAIT_MS = 60_000;

/**
 * The time every request of one run of the online checks shares, tries and waits together (`retrying`): past it, no
 * request is made and no wait begun. With one request's timeout past it at most, a run is over by 6.5 min, inside the
 * action-tags job's 10 min: the job's timeout is never what ends it.
 */
export const GITHUB_API_BUDGET_MS = 6 * 60_000;

/** The longest one request to GitHub's API may take, and never more than the budget has left. */
export const GITHUB_API_TIMEOUT_MS = 30_000;

/**
 * A length of time as the reasons give it: "6 min", or "45 s".
 *
 * @param {number} ms
 */
const span = (ms) => (ms % 60_000 === 0 ? `${ms / 60_000} min` : `${Math.round(ms / 1000)} s`);

/**
 * What Retry-After asks, in ms: seconds, or an HTTP date. 0 for a value that is neither, or not in the future.
 *
 * @param {string | null | undefined} value
 * @param {number} now
 */
function retryAfterMs(value, now) {
  const text = typeof value === "string" ? value.trim() : "";
  if (text === "") {
    return 0;
  }
  const seconds = Number(text);
  const ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(text) - now;
  return Number.isFinite(ms) && ms > 0 ? ms : 0;
}

/**
 * Why an answer is asked again, and how long to wait first; null when it is passed on as it is. Asked again: a rate
 * limit, the primary one (a 403 or 429 with x-ratelimit-remaining 0) or another (a 429, or a 403 that carries
 * Retry-After: GitHub's secondary limit), and a server error (5xx). The wait is the backoff (1 s, 2 s, 4 s by the try)
 * at least, longer when Retry-After asks it or the primary limit resets later, and a minute at most; a reset further
 * away than that is not waited for (an infinite wait).
 *
 * @param {ApiAnswer} answer
 * @param {number} attempt   The try that gave it, from 1.
 * @param {number} now
 * @returns {{ reason: string, wait: number } | null}
 */
function retryOf(answer, attempt, now) {
  const backoff = 1000 * 2 ** (attempt - 1);
  const remaining = typeof answer.rateLimitRemaining === "string" ? answer.rateLimitRemaining.trim() : "";
  if ((answer.status === 403 || answer.status === 429) && remaining === "0") {
    const text = typeof answer.rateLimitReset === "string" ? answer.rateLimitReset.trim() : "";
    const reset = /^\d+$/.test(text) ? Number(text) * 1000 : Number.NaN;
    const at = Number.isFinite(reset) ? `, resets at ${new Date(reset).toISOString().replace(/\.\d{3}Z$/, "Z")}` : "";
    const until = Number.isFinite(reset) ? reset - now + 1000 : 0;
    return {
      reason: `rate limited (${answer.status}, x-ratelimit-remaining 0${at})`,
      wait: until > API_MAX_WAIT_MS ? Number.POSITIVE_INFINITY : Math.max(backoff, until),
    };
  }
  const secondary = answer.status === 403 && typeof answer.retryAfter === "string" && answer.retryAfter.trim() !== "";
  if (answer.status !== 429 && !secondary && answer.status < 500) {
    return null;
  }
  return {
    reason: answer.status >= 500 ? `server error (${answer.status})` : `rate limited (${answer.status})`,
    wait: Math.min(Math.max(backoff, retryAfterMs(answer.retryAfter, now)), API_MAX_WAIT_MS),
  };
}

/**
 * GitHub's REST API through `api`, each request asked again on a rate limit, a server error or a network error
 * (`retryOf`), four tries at most, every request made through it sharing one budget (`GITHUB_API_BUDGET_MS`, from the
 * first): a wait that would end past it is not begun, no request is made once it is spent, and no request is given
 * more time than it has left. Every other answer is passed on as it is. Giving up, it throws an error that names what
 * GitHub last answered, and each check fails closed on it.
 *
 * @param {(path: string, options: { timeoutMs: number }) => Promise<ApiAnswer>} api
 * @param {{ attempts?: number, budgetMs?: number, now?: () => number, sleep?: (ms: number) => Promise<unknown> }} [options]
 * @returns {(path: string) => Promise<ApiAnswer>}
 */
export function retrying(api, options = {}) {
  const attempts = options.attempts ?? API_ATTEMPTS;
  const budgetMs = options.budgetMs ?? GITHUB_API_BUDGET_MS;
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? ((/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  /** @type {number | undefined} */
  let deadline;
  /** What GitHub last answered that was asked again: the reason a request gives up once the budget is spent. */
  let last = "no answer in time";
  return async (path) => {
    deadline ??= now() + budgetMs;
    for (let attempt = 1; ; attempt += 1) {
      const left = deadline - now();
      if (left <= 0) {
        throw new Error(`${last}, gave up after ${span(budgetMs)}`);
      }
      /** @type {{ reason: string, wait: number } | null} */
      let retry;
      try {
        const answer = await api(path, { timeoutMs: Math.min(GITHUB_API_TIMEOUT_MS, left) });
        retry = retryOf(answer, attempt, now());
        if (retry === null) {
          return answer;
        }
      } catch (error) {
        retry = { reason: `network error (${firstLine(error instanceof Error ? error.message : error)})`, wait: 1000 * 2 ** (attempt - 1) };
      }
      last = retry.reason;
      if (attempt >= attempts) {
        throw new Error(`${retry.reason}, gave up after ${attempts} tries`);
      }
      if (retry.wait === Number.POSITIVE_INFINITY) {
        throw new Error(`${retry.reason}, gave up: the reset is more than ${span(API_MAX_WAIT_MS)} away`);
      }
      if (now() + retry.wait >= deadline) {
        throw new Error(`${retry.reason}, gave up after ${span(budgetMs)}`);
      }
      await sleep(retry.wait);
    }
  };
}

/**
 * GET on GitHub's REST API, once: its answer, with the headers that say when to ask again. With the job's token when
 * one is set; a token GitHub refuses (a 401 or 403 that is no rate limit) is not needed for a public action, so such a
 * request is asked once more without it. CI's own token was refused (403) for a public action's annotated tag in
 * another repository's first run, though GitHub answers anyone without one. A rate limit is passed on as it is, for
 * `retrying` to wait out.
 *
 * @param {string} path
 * @param {{ timeoutMs?: number, token?: string, fetchOnce?: (path: string, token: string | undefined, options: { timeoutMs: number }) => Promise<ApiAnswer> }} [options]
 * @returns {Promise<ApiAnswer>}
 */
export async function githubApiOnce(path, options = {}) {
  const token = (options.token ?? process.env.GH_TOKEN) || undefined;
  const fetchOnce = options.fetchOnce ?? fetchFromGitHub;
  const timing = { timeoutMs: options.timeoutMs ?? GITHUB_API_TIMEOUT_MS };
  const answer = await fetchOnce(path, token, timing);
  const remaining = typeof answer.rateLimitRemaining === "string" ? answer.rateLimitRemaining.trim() : "";
  const retryAfter = typeof answer.retryAfter === "string" ? answer.retryAfter.trim() : "";
  const refused = (answer.status === 401 || answer.status === 403) && remaining !== "0" && retryAfter === "";
  return token !== undefined && refused ? fetchOnce(path, undefined, timing) : answer;
}

/**
 * One GET on GitHub's REST API, with the token when one is given; a redirect is refused, never followed.
 *
 * @param {string} path
 * @param {string | undefined} token
 * @param {{ timeoutMs: number }} options
 * @returns {Promise<ApiAnswer>}
 */
async function fetchFromGitHub(path, token, options) {
  /** @type {Record<string, string>} */
  const headers = { accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "workflow-pins" };
  if (token) {
    headers.authorization = `Bearer ${token}`;
  }
  const response = await fetch(`https://api.github.com${path}`, { headers, redirect: "error", signal: AbortSignal.timeout(options.timeoutMs) });
  const text = await response.text();
  const limits = {
    retryAfter: response.headers.get("retry-after"),
    rateLimitRemaining: response.headers.get("x-ratelimit-remaining"),
    rateLimitReset: response.headers.get("x-ratelimit-reset"),
  };
  try {
    return { status: response.status, json: JSON.parse(text), ...limits };
  } catch {
    return { status: response.status, ...limits };
  }
}

/** A GitHub advisory's id. */
const GHSA = /^GHSA(?:-[23456789cfghjmpqrvwx]{4}){3}$/;

/** A date, as the pins write one. */
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The longest an accepted advisory stays accepted, from the owner's approval. */
const ACCEPTED_DAYS = 30;

/**
 * A date written YYYY-MM-DD, as days since 1970, or NaN when it is no such date (2026-02-30 is not).
 *
 * @param {unknown} value
 */
function dayNumber(value) {
  if (typeof value !== "string" || !DAY.test(value)) {
    return Number.NaN;
  }
  const time = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value ? time / 86_400_000 : Number.NaN;
}

/** Today's date, UTC, as the pins write one. */
const todayUtc = () => new Date().toISOString().slice(0, 10);

/** A reason that says the advisory is malware, which no entry may accept. */
const MALWARE = /\bmalware\b/i;

/**
 * What is wrong with one accepted entry, but its expiry; "" when nothing is.
 *
 * @param {unknown} entry
 * @param {string[]} actions
 * @param {number} today   As days since 1970.
 */
function entryProblem(entry, actions, today) {
  if (!isRecord(entry)) {
    return "is not a mapping of advisory, action, approved, expires and why";
  }
  const keys = Object.keys(entry).filter((key) => !["advisory", "action", "approved", "expires", "why"].includes(key));
  const approved = dayNumber(entry.approved);
  const expires = dayNumber(entry.expires);
  return !(typeof entry.advisory === "string" && GHSA.test(entry.advisory))
    ? "names no GitHub advisory (GHSA-xxxx-xxxx-xxxx)"
    : typeof entry.action !== "string" || !actions.includes(entry.action)
      ? "names an action not on this repository's list"
      : Number.isNaN(approved) || Number.isNaN(expires)
        ? "has no owner's approval date and expiry, each a date written YYYY-MM-DD"
        : expires <= approved || expires - approved > ACCEPTED_DAYS
          ? `expires ${String(entry.expires)}, where an acceptance lasts ${ACCEPTED_DAYS} days at most from the owner's approval (${String(entry.approved)})`
          : approved > today
            ? `is approved for ${String(entry.approved)}, a date still to come`
            : typeof entry.why !== "string" || entry.why.trim() === ""
              ? "gives no reason (why)"
              : MALWARE.test(entry.why)
                ? "is for malware, by its reason: no entry covers malware, as the pinned commit itself is hostile; pin another commit"
                : keys.length > 0
                  ? `has ${keys.join(", ")}, which no one reviewed`
                  : "";
}

/**
 * Where an entry is, and what it names.
 *
 * @param {number} index
 * @param {unknown} entry
 */
const entryName = (index, entry) =>
  `${PINS_FILE} acceptedAdvisories[${index}]${isRecord(entry) ? ` (${String(entry.advisory)} for ${String(entry.action)})` : ""}`;

/**
 * What the pins' accepted advisories give against the rule, offline. The list is a list (one entry written alone is
 * not), and each entry `{ advisory, action, approved, expires, why }` and nothing else: a GHSA id, an action on the
 * repository's list, the date the owner approved it (not after today), an expiry after it and 30 days at most after
 * it, and a reason, which may not say the advisory is malware. One past its expiry is no failure here but a warning
 * (`acceptedAdvisoryWarnings`): it accepts nothing online, where the advisory fails the tag check again.
 *
 * @param {unknown} entries
 * @param {{ actions: string[], today?: string }} options
 * @returns {string[]}
 */
export function acceptedAdvisoryProblems(entries, options) {
  if (!Array.isArray(entries)) {
    return [`${PINS_FILE} acceptedAdvisories is not a list: write [] for none, or a list of { advisory, action, approved, expires, why }`];
  }
  const today = dayNumber(options.today ?? todayUtc());
  return entries.flatMap((entry, index) => {
    const what = entryProblem(entry, options.actions, today);
    return what ? [`${entryName(index, entry)} ${what}`] : [];
  });
}

/**
 * The accepted entries past their expiry day (UTC) that keep every other rule: a loud warning, never a failure. Such
 * an entry accepts nothing: online the advisory fails the tag check again.
 *
 * @param {unknown} entries
 * @param {{ actions: string[], today?: string }} options
 * @returns {string[]}
 */
export function acceptedAdvisoryWarnings(entries, options) {
  if (!Array.isArray(entries)) {
    return [];
  }
  const today = dayNumber(options.today ?? todayUtc());
  return entries.flatMap((entry, index) =>
    isRecord(entry) && entryProblem(entry, options.actions, today) === "" && dayNumber(entry.expires) < today
      ? [`${entryName(index, entry)} expired on ${String(entry.expires)} and accepts nothing: remove it, or the owner approves it again with new dates`]
      : [],
  );
}

/**
 * The accepted entries that accept today (UTC): those that keep every rule, from their approval day through their
 * expiry day.
 *
 * @param {unknown} entries
 * @param {string} [today]
 * @returns {{ advisory: string, action: string, expires: string }[]}
 */
export function acceptingEntries(entries, today = todayUtc()) {
  const day = dayNumber(today);
  return (Array.isArray(entries) ? entries : [])
    .filter((entry) => isRecord(entry) && entryProblem(entry, [String(entry.action)], day) === "" && dayNumber(entry.expires) >= day)
    .map((entry) => {
      const { advisory, action, expires } = /** @type {Record<string, unknown>} */ (entry);
      return { advisory: String(advisory), action: String(action), expires: String(expires) };
    });
}

/** The kinds of advisory GitHub's database keeps; a request asks for one kind, reviewed when it names none. */
const ADVISORY_TYPES = ["reviewed", "malware", "unreviewed"];

/**
 * Whether any advisory in GitHub's database affects each action's pinned version, as its global advisories API answers
 * (GET /advisories, `ecosystem=actions`, `affects=owner/name@X.Y.Z`, one request for each kind of advisory). Any
 * advisory not withdrawn fails it, with what it is and the first version that fixed it; so does any answer or error it
 * cannot read. An advisory the pins' accepted list accepts for that action passes, from the entry's approval day
 * through its expiry day; never a malware advisory, whose pinned commit is itself hostile.
 *
 * @param {ActionRef[]} refs
 * @param {(path: string) => Promise<ApiAnswer>} api   GET on GitHub's REST API.
 * @param {{ accepted?: unknown, today?: string }} [options]
 * @returns {Promise<string[]>}
 */
export async function actionAdvisoryProblems(refs, api, options = {}) {
  /** @type {Set<string>} "<advisory> <action>" for each entry that accepts today */
  const accepted = new Set(acceptingEntries(options.accepted ?? [], options.today).map(({ advisory, action }) => `${advisory} ${action}`));
  /** @type {string[]} */
  const problems = [];
  for (const { action, sha, version } of refs) {
    const where = `${action}@${sha} # ${version}`;
    // The database names an action by its repository; an action in a folder of one shares its advisories.
    const pinned = `${action.split("/").slice(0, 2).join("/")}@${version.replace(/^v/, "")}`;
    for (const type of ADVISORY_TYPES) {
      const path = `/advisories?ecosystem=actions&affects=${encodeURIComponent(pinned)}&type=${type}&per_page=100`;
      try {
        const answer = await api(path);
        if (answer.status !== 200 || !Array.isArray(answer.json) || !answer.json.every(isRecord)) {
          problems.push(`${where}: GitHub's advisory database could not be read for ${pinned} (${type}, status ${answer.status}): the check fails closed`);
          continue;
        }
        for (const advisory of answer.json.filter((entry) => entry.withdrawn_at === null || entry.withdrawn_at === undefined)) {
          // Malware by the kind asked for, or by the advisory's own kind, whatever was asked (the template's #25).
          if (type === "malware" || advisory.type === "malware") {
            problems.push(
              `${where}: GitHub's advisory database has ${String(advisory.ghsa_id)} (${String(advisory.severity)}, malware) for ` +
                `${pinned}: ${firstLine(advisory.summary)}. The pinned commit itself is hostile: pin another commit. An accepted ` +
                `entry never covers malware: ${PINS_FILE}'s acceptedAdvisories is not consulted for it`,
            );
            continue;
          }
          if (accepted.has(`${String(advisory.ghsa_id)} ${action}`)) {
            continue;
          }
          const fixed = (Array.isArray(advisory.vulnerabilities) ? advisory.vulnerabilities : [])
            .filter(isRecord)
            .map((vulnerability) => vulnerability.first_patched_version)
            .filter((patched) => typeof patched === "string");
          problems.push(
            `${where}: GitHub's advisory database has ${String(advisory.ghsa_id)} (${String(advisory.severity)}, ${type}) for ` +
              `${pinned}: ${firstLine(advisory.summary)}. Pin a version it does not affect` +
              `${fixed.length > 0 ? ` (first fixed in ${fixed.join(", ")})` : ""}, and raise the minimum in ${PINS_FILE}`,
          );
        }
      } catch (error) {
        problems.push(`${where}: GitHub's advisory database could not be asked about ${pinned} (${type}: ${firstLine(error instanceof Error ? error.message : error)}): the check fails closed`);
      }
    }
  }
  return problems;
}

/**
 * A parsed value written as JSON with its keys sorted, and each action's commit written as `<sha>`: what a job's digest
 * is taken over. Dependabot moves an action's commit; CI's tag check holds it to its version. (The template's.)
 *
 * @param {unknown} value
 * @param {string} [key]   The key the value is under.
 * @returns {string}
 */
function canonical(value, key = "") {
  if (key === "uses" && typeof value === "string") {
    return JSON.stringify(value.replace(/@[0-9a-f]{40}$/, "@<sha>"));
  }
  if (Array.isArray(value)) {
    return `[${value.map((entry) => canonical(entry)).join(",")}]`;
  }
  if (isRecord(value)) {
    return `{${Object.keys(value)
      .sort()
      .map((name) => `${JSON.stringify(name)}:${canonical(value[name], name)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

/** The keys of a workflow that reach every job: what runs it, and what each job starts with. */
const WORKFLOW_KEYS = ["on", "env", "defaults", "permissions", "concurrency"];

/**
 * The digest a repository pins for a job: the SHA-256 (hex) of the job as parsed (every key, and every step with all
 * its keys) and of its workflow's `on`, `env`, `defaults`, `permissions` and `concurrency`, with each action's commit
 * left out. A comment, the order of keys and a quote change nothing; any value does. (The template's.)
 *
 * @param {Workflow} workflow
 * @param {string} job   The job's name.
 * @returns {string}
 */
export function jobDigest(workflow, job) {
  const top = Object.fromEntries(WORKFLOW_KEYS.filter((key) => key in workflow.value).map((key) => [key, workflow.value[key]]));
  const jobs = isRecord(workflow.value.jobs) ? workflow.value.jobs : {};
  return createHash("sha256")
    .update(canonical({ workflow: top, job: jobs[job] }))
    .digest("hex");
}

/** The word `secrets` in any case: GitHub reads context names in any case (`toJSON(secrets)`, `SECRETS.X`). */
const SECRETS = /\bsecrets\b/i;

/**
 * Every job that can see a secret, with why: it declares an environment (whose secrets reach it), any value or key of
 * it names `secrets` in any letter case (after YAML has decoded its escapes: `secrets.X`, `toJSON(secrets)`,
 * `secrets: inherit`), or its workflow's env or defaults do. The job's own token (`github.token`) does not count: every
 * runner holds it, with the job's permissions. None today; a deploy job that holds the Cloudflare token would be one,
 * and would fail until a person reviews it and pins it.
 *
 * @param {Workflow[]} workflows
 * @returns {{ workflow: Workflow, job: string, why: string }[]}
 */
export function secretJobs(workflows) {
  /** @type {{ workflow: Workflow, job: string, why: string }[]} */
  const found = [];
  for (const workflow of workflows) {
    const top = [...texts(workflow.value.env), ...texts(workflow.value.defaults)];
    for (const [name, job] of Object.entries(isRecord(workflow.value.jobs) ? workflow.value.jobs : {})) {
      if (!isRecord(job)) {
        continue;
      }
      if ("environment" in job) {
        found.push({ workflow, job: name, why: "it declares an environment" });
      } else if (texts(job).some((text) => SECRETS.test(text))) {
        found.push({ workflow, job: name, why: "it names secrets" });
      } else if (top.some((text) => SECRETS.test(text))) {
        found.push({ workflow, job: name, why: "its workflow's env or defaults name secrets" });
      }
    }
  }
  return found;
}

/**
 * Every job that can see a secret, and any other job the pins name (the tag check), held to its pin; and every pin held
 * to a job that exists.
 *
 * @param {Workflow[]} workflows
 * @param {Record<string, string>} pins   "<file> <job>" to its digest.
 * @returns {string[]}
 */
function jobPinProblems(workflows, pins) {
  /** @type {Map<string, [Workflow, string]>} */
  const jobs = new Map();
  for (const workflow of workflows) {
    for (const name of Object.keys(isRecord(workflow.value.jobs) ? workflow.value.jobs : {})) {
      jobs.set(`${workflow.name} ${name}`, [workflow, name]);
    }
  }
  const held = new Set([...secretJobs(workflows).map(({ workflow, job }) => `${workflow.name} ${job}`), ...Object.keys(pins)]);
  /** @type {string[]} */
  const problems = [];
  for (const where of [...held].sort()) {
    const found = jobs.get(where);
    if (!found) {
      problems.push(`${where} is pinned in ${PINS_FILE} ("jobs"), but there is no such job: remove the pin`);
      continue;
    }
    const digest = jobDigest(...found);
    const pinned = Object.hasOwn(pins, where) ? pins[where] : undefined;
    if (pinned === undefined) {
      problems.push(
        `${where}: it can see a secret and is not pinned. Such a job is reviewed whole, then pinned in ${PINS_FILE} ("jobs") ` +
          `by its digest, now ${digest}: node .github/scripts/workflow-pins.mjs --print prints every pin once no rule is broken`,
      );
    } else if (pinned !== digest) {
      problems.push(
        `${where}: it has changed since it was pinned (pinned ${pinned}, now ${digest}). Review the whole job, every key of ` +
          "it and of its steps, and its workflow's on, env, defaults, permissions and concurrency, then pin it again in " +
          `${PINS_FILE} ("jobs"), a change the owner approves (node .github/scripts/workflow-pins.mjs --print)`,
      );
    }
  }
  return problems;
}

/**
 * The pins of every job held to them, as the workflows now stand, for a person to review and pin: none at all while
 * any rule is broken, whose problems are given instead. A re-pin can bless a change a person reviewed, never one the
 * rules refuse.
 *
 * @param {Workflow[]} workflows
 * @param {{ actions?: string[], minimums?: Record<string, string>, acceptedAdvisories?: unknown, jobs?: Record<string, string> }} [options]
 * @returns {{ problems: string[], jobs: Record<string, string> }}
 */
export function printablePins(workflows, options = {}) {
  /** @type {Record<string, string>} */
  const jobs = {};
  for (const { workflow, job } of secretJobs(workflows)) {
    jobs[`${workflow.name} ${job}`] = jobDigest(workflow, job);
  }
  for (const workflow of workflows) {
    for (const name of Object.keys(isRecord(workflow.value.jobs) ? workflow.value.jobs : {})) {
      if (Object.hasOwn(options.jobs ?? {}, `${workflow.name} ${name}`)) {
        jobs[`${workflow.name} ${name}`] = jobDigest(workflow, name);
      }
    }
  }
  const sorted = Object.fromEntries(Object.entries(jobs).sort(([a], [b]) => a.localeCompare(b)));
  const problems = workflowProblems(workflows, { ...options, jobs: sorted });
  return problems.length > 0 ? { problems, jobs: {} } : { problems: [], jobs: sorted };
}

/**
 * Everything the workflows give against the rule, offline: what could not be read, every action's pin, the accepted
 * advisories, every job that can see a secret held to its pin, unsecure commands, and the triggers no workflow here
 * needs.
 *
 * @param {Workflow[]} workflows
 * @param {{ actions?: string[], minimums?: Record<string, string>, acceptedAdvisories?: unknown, jobs?: Record<string, string>, today?: string }} [options]
 * @returns {string[]}
 */
export function workflowProblems(workflows, options = {}) {
  const actions = options.actions ?? [];
  const problems = workflows.flatMap((workflow) => workflow.problems);
  problems.push(...actionPinProblems(workflows, actions, options.minimums ?? {}));
  problems.push(...acceptedAdvisoryProblems(options.acceptedAdvisories === undefined ? [] : options.acceptedAdvisories, { actions, today: options.today }));
  problems.push(...jobPinProblems(workflows, options.jobs ?? {}));
  for (const workflow of workflows) {
    if (texts(workflow.value).some((text) => /ACTIONS_ALLOW_UNSECURE_COMMANDS/i.test(text))) {
      problems.push(`${workflow.name}: it names ACTIONS_ALLOW_UNSECURE_COMMANDS, which lets a step's output set any later step's env and PATH`);
    }
    for (const event of eventsOf(workflow.value.on)) {
      if (UNSAFE_EVENTS.includes(event)) {
        problems.push(`${workflow.name}: ${event} starts it, which runs a workflow with this repository's secrets and a write token on what a pull request or another run controls; no workflow here needs that`);
      }
    }
  }
  return problems;
}

/**
 * The pins: the actions the workflows may use, each with its minimum version, the accepted advisories as written (so
 * that one that is not a list fails), and the jobs pinned whole (`"jobs": [{ "job": "<file> <job>", "digest":
 * "<sha256>" }]`, a list, so that no line pairs a job's name with a digest the way a secret scanner reads a
 * credential). A file that is missing gives none, so every check that needs one fails.
 *
 * @param {string} root
 * @returns {{ actions: string[], minimums: Record<string, string>, acceptedAdvisories: unknown, jobs: Record<string, string> }}
 */
export function readPins(root) {
  const path = join(root, PINS_FILE);
  const read = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {};
  /** @type {string[]} */
  const actions = [];
  /** @type {Record<string, string>} */
  const minimums = {};
  for (const entry of Array.isArray(read.actions) ? read.actions : []) {
    if (isRecord(entry) && typeof entry.action === "string") {
      actions.push(entry.action);
      if (typeof entry.minimum === "string") {
        minimums[entry.action] = entry.minimum;
      }
    }
  }
  /** @type {Record<string, string>} */
  const jobs = {};
  if (read.jobs !== undefined && !Array.isArray(read.jobs)) {
    throw new Error(`${PINS_FILE}: "jobs" is a list of { job, digest }`);
  }
  // Read strictly, as Slink's checker does: an entry skipped or overwritten would unpin a job without a word.
  for (const entry of read.jobs ?? []) {
    const keys = isRecord(entry) ? Object.keys(entry).sort().join(",") : "";
    if (keys !== "digest,job" || typeof entry.job !== "string" || typeof entry.digest !== "string" || !/^[0-9a-f]{64}$/.test(entry.digest)) {
      throw new Error(`${PINS_FILE}: each job is { job, digest }, the job as "<file> <job>" and its SHA-256 in hex: ${JSON.stringify(entry)}`);
    }
    if (Object.hasOwn(jobs, entry.job)) {
      throw new Error(`${PINS_FILE}: ${entry.job} is pinned twice`);
    }
    jobs[entry.job] = entry.digest;
  }
  return { actions, minimums, acceptedAdvisories: read.acceptedAdvisories === undefined ? [] : read.acceptedAdvisories, jobs };
}
