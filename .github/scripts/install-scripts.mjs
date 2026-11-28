#!/usr/bin/env node

// Install-script gate for CI. Every package directory's .npmrc sets ignore-scripts=true, so no
// dependency's install script runs: not in Vercel's install (which has the deployment's variables),
// not in CI, not in the scheduled collector. A dependency that needs its script would then break
// without a word, so each lockfile's packages with install scripts must match the reviewed list in
// .github/install-scripts.json exactly: a new one fails until someone checks it works without its
// script, and a listed one that no longer has a script fails until it is removed.

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = fileURLToPath(new URL("../../", import.meta.url));

/** The package name in a lockfile key: the part after the last `node_modules/`. */
function packageName(lockKey) {
  const marker = "node_modules/";
  return lockKey.slice(lockKey.lastIndexOf(marker) + marker.length);
}

export function installScriptFindings(lock, reviewed) {
  const withScripts = new Set();
  for (const [key, entry] of Object.entries(lock.packages ?? {})) {
    if (key !== "" && entry?.hasInstallScript) withScripts.add(packageName(key));
  }
  const reviewedNames = new Set(Object.keys(reviewed));
  return {
    unreviewed: [...withScripts].filter((name) => !reviewedNames.has(name)).sort(),
    stale: [...reviewedNames].filter((name) => !withScripts.has(name)).sort(),
  };
}

/** Whether npm reads ignore-scripts as true from this .npmrc text (the last setting wins). */
export function ignoresScripts(npmrc) {
  let value;
  for (const line of npmrc.split(/\r?\n/)) {
    const match = /^\s*ignore-scripts\s*=\s*(\S+)\s*$/.exec(line);
    if (match) value = match[1];
  }
  return value === "true";
}

export function checkRepository(root = repositoryRoot) {
  const { lockfiles } = JSON.parse(readFileSync(join(root, ".github/install-scripts.json"), "utf8"));
  const problems = [];
  const checked = [];
  for (const [lockfile, reviewed] of Object.entries(lockfiles)) {
    const directory = dirname(lockfile);
    checked.push(directory);
    const { unreviewed, stale } = installScriptFindings(JSON.parse(readFileSync(join(root, lockfile), "utf8")), reviewed);
    for (const name of unreviewed) {
      problems.push(`${lockfile}: ${name} has an install script that is not in .github/install-scripts.json; check the package works without it, then list it with the reason`);
    }
    for (const name of stale) {
      problems.push(`${lockfile}: ${name} no longer has an install script; remove it from .github/install-scripts.json`);
    }
    let npmrc = "";
    try {
      npmrc = readFileSync(join(root, directory, ".npmrc"), "utf8");
    } catch {
      // A missing .npmrc is reported below like one that does not turn scripts off.
    }
    if (!ignoresScripts(npmrc)) problems.push(`${directory}/.npmrc must set ignore-scripts=true`);
  }
  return { problems, checked };
}

function main() {
  const { problems, checked } = checkRepository();
  if (problems.length) {
    for (const line of problems) console.error(`install scripts: ${line}`);
    process.exitCode = 1;
  } else {
    console.log(`install scripts: off and reviewed in ${checked.join(", ")}`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
