#!/usr/bin/env node

// Full dependency audit for CI, run in one package directory. A merge to main deploys production,
// and the README requires zero known vulnerabilities before a deployment, so every advisory blocks,
// whatever its level, except entries in .github/audit-allowlist.json. Each entry names one package
// directory, one advisory and one package, gives a reason, and expires at most 90 days ahead; an
// expired entry blocks again, and an entry whose advisory is no longer reported fails until it is
// removed. CI runs `npm audit --omit=dev` first with no exceptions, so only development
// dependencies can ever be excepted here. The scheduled Audit workflow runs the same gate daily.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { fileURLToPath } from "node:url";

const MAX_EXCEPTION_DAYS = 90;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function validDate(value) {
  if (typeof value !== "string" || !DATE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function daysBetween(from, to) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export function auditFindings(report, allowlist, today, directory) {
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
  const repositoryRoot = fileURLToPath(new URL("../../", import.meta.url));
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
  const { blocking, excepted, problems } = auditFindings(report, advisories, today, directory);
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
