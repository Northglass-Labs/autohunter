#!/usr/bin/env node

// Install-script gate for CI. Every package directory's .npmrc sets ignore-scripts=true, so no
// dependency's install script runs: not in Vercel's install (which has the deployment's variables),
// not in CI, not in the scheduled collector. A dependency that needs its script would then break
// without a word, so each lockfile's packages with install scripts must match the reviewed list in
// .github/install-scripts.json exactly: a new one fails until someone checks it works without its
// script, and a listed one that no longer has a script fails until it is removed.
//
// Every package must also come from the npm registry with an integrity hash. A git dependency is
// prepared, and a local folder linked, at install even with scripts off, and a tarball from any
// other address is not the registry's.

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = fileURLToPath(new URL("../../", import.meta.url));
const REGISTRY = "https://registry.npmjs.org/";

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

/**
 * Lockfile entries that are not npm registry packages with an integrity hash. A bundled package
 * arrives inside its parent's tarball, and the parent is checked itself.
 */
export function outsideRegistry(lock) {
  const found = [];
  for (const [key, entry] of Object.entries(lock.packages ?? {})) {
    if (key === "" || entry?.inBundle) continue;
    const fromRegistry = !entry?.link && typeof entry?.resolved === "string" && entry.resolved.startsWith(REGISTRY);
    if (!fromRegistry || !/^sha512-/.test(entry?.integrity ?? "")) found.push(key);
  }
  return found.sort();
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
    const lock = JSON.parse(readFileSync(join(root, lockfile), "utf8"));
    for (const key of outsideRegistry(lock)) {
      const source = lock.packages[key]?.resolved ?? "no source recorded";
      problems.push(`${lockfile}: ${key} is not an npm registry package with an integrity hash (${source}); depend on a registry release`);
    }
    const { unreviewed, stale } = installScriptFindings(lock, reviewed);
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
    console.log(`install scripts: off and reviewed, every package from the npm registry, in ${checked.join(", ")}`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
