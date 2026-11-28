#!/usr/bin/env node

// Full dependency audit for CI, run in one package directory. A merge to main deploys production,
// and the README requires zero known vulnerabilities before a deployment, so every advisory blocks,
// whatever its level, except entries in .github/audit-allowlist.json. Each entry names one package
// directory, one advisory and one package, gives a reason, and expires at most 90 days ahead; an
// expired entry blocks again, and an entry whose advisory is no longer reported fails until it is
// removed. No entry may cover a package that runs where production secrets are: a production
// dependency, or anything the lockfile shows reachable from the build and deploy tools below.
// Development dependencies used only for lint and tests are the only ones an entry can cover.
// The scheduled Audit workflow runs the same gate daily.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const MAX_EXCEPTION_DAYS = 90;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const repositoryRoot = fileURLToPath(new URL("../../", import.meta.url));

// Development dependencies that run where production secrets are, besides each package's
// production dependencies: Vercel's production build of the web app (Production variables
// present) compiles with next, PostCSS and Tailwind and type-checks with TypeScript; the Worker's
// `npm run check` and `wrangler deploy` run every development dependency on the workstation that
// holds the Cloudflare credentials. Name a new build-time tool here when one is added.
export const BUILD_TIME_ROOTS = {
  catcht: ["next", "@tailwindcss/postcss", "tailwindcss", "postcss", "typescript"],
  "workers/ebay-account-deletion": "all development dependencies",
};

/** The lockfile key npm resolves `name` to when required from the package at `fromKey`. */
function resolveKey(packages, fromKey, name) {
  let base = fromKey;
  for (;;) {
    const candidate = base ? `${base}/node_modules/${name}` : `node_modules/${name}`;
    if (packages[candidate]) return candidate;
    if (!base) return null;
    const parent = base.lastIndexOf("/node_modules/");
    base = parent === -1 ? "" : base.slice(0, parent);
  }
}

/**
 * Every package name reachable from `roots` in a lockfile, following dependencies, optional
 * dependencies and required peers the way npm resolves them through nested node_modules. An
 * optional peer is followed only if it is also reached another way: a package uses it only when
 * the app opts in, and a build-time one belongs in BUILD_TIME_ROOTS.
 */
export function reachablePackages(lock, roots) {
  const packages = lock.packages ?? {};
  const seen = new Set();
  const queue = roots.map((name) => resolveKey(packages, "", name)).filter(Boolean);
  while (queue.length) {
    const key = queue.pop();
    if (seen.has(key)) continue;
    seen.add(key);
    const entry = packages[key];
    const optionalPeers = entry.peerDependenciesMeta ?? {};
    const requiredPeers = Object.keys(entry.peerDependencies ?? {}).filter((name) => !optionalPeers[name]?.optional);
    for (const name of [...Object.keys(entry.dependencies ?? {}), ...Object.keys(entry.optionalDependencies ?? {}), ...requiredPeers]) {
      const target = resolveKey(packages, key, name);
      if (target) queue.push(target);
    }
  }
  return new Set([...seen].map((key) => key.slice(key.lastIndexOf("node_modules/") + "node_modules/".length)));
}

/** Packages in a package directory that no exception may cover. */
export function protectedPackages(directory, root = repositoryRoot) {
  const manifest = JSON.parse(readFileSync(join(root, directory, "package.json"), "utf8"));
  const lock = JSON.parse(readFileSync(join(root, directory, "package-lock.json"), "utf8"));
  const buildTime = BUILD_TIME_ROOTS[directory] ?? [];
  const roots = [
    ...Object.keys(manifest.dependencies ?? {}),
    ...Object.keys(manifest.optionalDependencies ?? {}),
    ...(Array.isArray(buildTime) ? buildTime : Object.keys(manifest.devDependencies ?? {})),
  ];
  return reachablePackages(lock, roots);
}

function validDate(value) {
  if (typeof value !== "string" || !DATE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function daysBetween(from, to) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export function auditFindings(report, allowlist, today, directory, protectedNames = new Set()) {
  const blocking = [];
  const excepted = [];
  const problems = [];
  const usable = [];
  // An entry without a directory is reported as malformed wherever the gate runs.
  const here = (candidate) => candidate.directory === directory || typeof candidate.directory !== "string" || !candidate.directory.trim();
  for (const entry of allowlist.filter(here)) {
    const label = `${entry.package} ${entry.id}`;
    const complete = ["directory", "id", "package", "reason"].every((key) => typeof entry[key] === "string" && entry[key].trim());
    if (!complete || !validDate(entry.expires)) {
      problems.push(`malformed exception: ${label} needs a directory, id, package, reason and expires (YYYY-MM-DD)`);
    } else if (daysBetween(today, entry.expires) > MAX_EXCEPTION_DAYS) {
      problems.push(`exception ${label} expires ${entry.expires}, more than ${MAX_EXCEPTION_DAYS} days after ${today}`);
    } else if (protectedNames.has(entry.package)) {
      problems.push(`exception ${label} covers a package that runs in the production build, a deploy or at runtime; it cannot be excepted`);
    } else {
      usable.push(entry);
    }
  }
  const reported = new Set();
  for (const [name, vulnerability] of Object.entries(report.vulnerabilities ?? {})) {
    for (const via of vulnerability.via ?? []) {
      // String entries point at another vulnerable package, which is reported on its own.
      if (typeof via !== "object") continue;
      const id = String(via.url ?? via.source).split("/").pop();
      reported.add(`${name} ${id}`);
      const finding = `${name} ${id} (${via.severity})`;
      const exception = usable.find((entry) => entry.id === id && entry.package === name && today <= entry.expires);
      if (exception) excepted.push(`${finding} until ${exception.expires}: ${exception.reason}`);
      else blocking.push(finding);
    }
  }
  for (const entry of usable) {
    if (!reported.has(`${entry.package} ${entry.id}`)) {
      problems.push(`stale exception: ${entry.package} ${entry.id} is no longer reported in ${directory}; remove it`);
    }
  }
  return { blocking, excepted, problems };
}

function main() {
  const allowlistPath = fileURLToPath(new URL("../audit-allowlist.json", import.meta.url));
  const directory = relative(repositoryRoot, process.cwd()).split("\\").join("/");
  const { advisories } = JSON.parse(readFileSync(allowlistPath, "utf8"));
  let output;
  try {
    output = execFileSync("npm", ["audit", "--json"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  } catch (error) {
    // npm audit exits non-zero whenever it reports a vulnerability; the JSON is still on stdout.
    if (!error.stdout) throw error;
    output = error.stdout;
  }
  // A wrapper around npm (such as a local package firewall) may print a notice after the JSON.
  const report = JSON.parse(output.slice(output.indexOf("{"), output.lastIndexOf("}") + 1));
  if (report.error) throw new Error(`npm audit failed: ${report.error.summary ?? JSON.stringify(report.error)}`);
  const today = new Date().toISOString().slice(0, 10);
  const { blocking, excepted, problems } = auditFindings(report, advisories, today, directory, protectedPackages(directory));
  for (const line of excepted) console.log(`excepted: ${line}`);
  for (const line of problems) console.error(`allowlist: ${line}`);
  for (const line of blocking) console.error(`blocking: ${line}`);
  if (blocking.length || problems.length) {
    process.exitCode = 1;
  } else {
    console.log(`audit gate: no known vulnerabilities in ${directory}${excepted.length ? " beyond the dated exceptions above" : ""}`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
