import assert from "node:assert/strict";
import test from "node:test";
import { auditFindings, protectedPackages, reachablePackages } from "./audit-gate.mjs";

const advisory = (name, id, severity = "high") => ({ source: 1, name, severity, url: `https://github.com/advisories/${id}` });
const report = {
  vulnerabilities: {
    braces: { name: "braces", severity: "high", via: [advisory("braces", "GHSA-vfj7-8cjw-p6xm")] },
    micromatch: { name: "micromatch", severity: "high", via: ["braces"] },
    next: { name: "next", severity: "high", via: [advisory("next", "GHSA-3w37-wq28-93x7")] },
    "left-pad": { name: "left-pad", severity: "moderate", via: [advisory("left-pad", "GHSA-xxxx-moderate", "moderate")] },
  },
};
const exception = (overrides = {}) => ({
  directory: "catcht",
  id: "GHSA-vfj7-8cjw-p6xm",
  package: "braces",
  reason: "dev-only, unpatched",
  expires: "2026-12-31",
  ...overrides,
});

test("blocks every advisory, whatever its level, except a matching, unexpired exception", () => {
  const { blocking, excepted, problems } = auditFindings(report, [exception()], "2026-11-28", "catcht");
  assert.deepEqual(blocking, ["next GHSA-3w37-wq28-93x7 (high)", "left-pad GHSA-xxxx-moderate (moderate)"]);
  assert.deepEqual(excepted, ["braces GHSA-vfj7-8cjw-p6xm (high) until 2026-12-31: dev-only, unpatched"]);
  assert.deepEqual(problems, []);
});

test("a moderate, low or info advisory blocks on its own (README: zero known vulnerabilities before deployment)", () => {
  for (const severity of ["moderate", "low", "info"]) {
    const only = { vulnerabilities: { glob: { name: "glob", severity, via: [advisory("glob", "GHSA-3g3m-2fjr-6pw4", severity)] } } };
    assert.deepEqual(auditFindings(only, [], "2026-11-28", "collector").blocking, [`glob GHSA-3g3m-2fjr-6pw4 (${severity})`]);
  }
});

test("an expired exception blocks again", () => {
  const { blocking } = auditFindings(report, [exception()], "2027-01-01", "catcht");
  assert.ok(blocking.includes("braces GHSA-vfj7-8cjw-p6xm (high)"));
});

test("an exception never covers the same advisory on a different package", () => {
  const moved = { vulnerabilities: { other: { name: "other", severity: "critical", via: [advisory("other", "GHSA-vfj7-8cjw-p6xm", "critical")] } } };
  const { blocking } = auditFindings(moved, [exception()], "2026-11-28", "catcht");
  assert.deepEqual(blocking, ["other GHSA-vfj7-8cjw-p6xm (critical)"]);
});

test("an exception for another package directory neither applies nor counts as stale here", () => {
  const { blocking, problems } = auditFindings(report, [exception({ directory: "collector" })], "2026-11-28", "catcht");
  assert.ok(blocking.includes("braces GHSA-vfj7-8cjw-p6xm (high)"));
  assert.deepEqual(problems, []);
});

test("an exception whose advisory is no longer reported is stale and fails", () => {
  const { blocking, problems } = auditFindings({ vulnerabilities: {} }, [exception()], "2026-11-28", "catcht");
  assert.deepEqual(blocking, []);
  assert.deepEqual(problems, ["stale exception: braces GHSA-vfj7-8cjw-p6xm is no longer reported in catcht; remove it"]);
});

test("a malformed exception, or one set more than 90 days out, fails", () => {
  const { problems } = auditFindings(
    report,
    [exception({ reason: "" }), exception({ expires: "2026-13-40" }), exception({ id: "GHSA-3w37-wq28-93x7", package: "next", expires: "2027-03-01" })],
    "2026-11-28",
    "catcht",
  );
  assert.deepEqual(problems, [
    "malformed exception: braces GHSA-vfj7-8cjw-p6xm needs a directory, id, package, reason and expires (YYYY-MM-DD)",
    "malformed exception: braces GHSA-vfj7-8cjw-p6xm needs a directory, id, package, reason and expires (YYYY-MM-DD)",
    "exception next GHSA-3w37-wq28-93x7 expires 2027-03-01, more than 90 days after 2026-11-28",
  ]);
});

test("an exception without a directory is malformed wherever the gate runs", () => {
  const { problems } = auditFindings(report, [exception({ directory: undefined })], "2026-11-28", "collector");
  assert.deepEqual(problems, ["malformed exception: braces GHSA-vfj7-8cjw-p6xm needs a directory, id, package, reason and expires (YYYY-MM-DD)"]);
});

test("a clean report with no exceptions passes", () => {
  assert.deepEqual(auditFindings({ vulnerabilities: {} }, [], "2026-11-28", "catcht"), { blocking: [], excepted: [], problems: [] });
});

// A lockfile where next (production) uses its own nested postcss, @tailwindcss/postcss (a build
// tool) uses the top-level postcss and asks for a peer, and eslint (lint only) uses minimatch.
const buildLock = {
  lockfileVersion: 3,
  packages: {
    "": { dependencies: { next: "16.4.6" }, devDependencies: { "@tailwindcss/postcss": "^4", eslint: "^10" } },
    "node_modules/next": { version: "16.4.6", dependencies: { postcss: "8.5.23", "@swc/helpers": "0.5.15" }, optionalDependencies: { "@next/swc-linux-x64-gnu": "16.4.6" } },
    "node_modules/next/node_modules/postcss": { version: "8.5.23", dependencies: { nanoid: "^3" } },
    "node_modules/nanoid": { version: "3.3.11" },
    "node_modules/@swc/helpers": { version: "0.5.15" },
    "node_modules/@next/swc-linux-x64-gnu": { version: "16.4.6", optional: true },
    "node_modules/@tailwindcss/postcss": { version: "4.3.5", dev: true, dependencies: { postcss: "^8.5", "@tailwindcss/node": "4.3.5" }, peerDependencies: { lightningcss: "*" } },
    "node_modules/@tailwindcss/node": { version: "4.3.5", dev: true, dependencies: { jiti: "^2" } },
    "node_modules/jiti": { version: "2.6.1", dev: true },
    "node_modules/lightningcss": { version: "1.30.2", dev: true },
    "node_modules/postcss": { version: "8.5.33", dev: true, dependencies: { nanoid: "^3" } },
    "node_modules/eslint": { version: "10.15.0", dev: true, dependencies: { minimatch: "^10" } },
    "node_modules/minimatch": { version: "10.2.5", dev: true },
  },
};

test("reachability follows dependencies, optional dependencies and peers through nested copies", () => {
  assert.deepEqual(
    [...reachablePackages(buildLock, ["next"])].sort(),
    ["@next/swc-linux-x64-gnu", "@swc/helpers", "nanoid", "next", "postcss"],
  );
  assert.deepEqual(
    [...reachablePackages(buildLock, ["@tailwindcss/postcss"])].sort(),
    ["@tailwindcss/node", "@tailwindcss/postcss", "jiti", "lightningcss", "nanoid", "postcss"],
  );
  assert.ok(!reachablePackages(buildLock, ["next", "@tailwindcss/postcss"]).has("minimatch"));
});

test("an exception never covers a package the production build, deploy or runtime runs", () => {
  const tooling = { vulnerabilities: {
    jiti: { name: "jiti", severity: "moderate", via: [advisory("jiti", "GHSA-jiti-0000-0000", "moderate")] },
    minimatch: { name: "minimatch", severity: "moderate", via: [advisory("minimatch", "GHSA-g3hv-75wg-m249", "moderate")] },
  } };
  const allowlist = [
    exception({ id: "GHSA-jiti-0000-0000", package: "jiti", reason: "build tool, no fix yet" }),
    exception({ id: "GHSA-g3hv-75wg-m249", package: "minimatch", reason: "lint only, no fix yet" }),
  ];
  const { blocking, excepted, problems } = auditFindings(tooling, allowlist, "2026-11-28", "catcht", reachablePackages(buildLock, ["next", "@tailwindcss/postcss"]));
  assert.deepEqual(blocking, ["jiti GHSA-jiti-0000-0000 (moderate)"]);
  assert.deepEqual(excepted, ["minimatch GHSA-g3hv-75wg-m249 (moderate) until 2026-12-31: lint only, no fix yet"]);
  assert.deepEqual(problems, [
    "exception jiti GHSA-jiti-0000-0000 covers a package that runs in the production build, a deploy or at runtime; it cannot be excepted",
  ]);
});

test("the repository's build, deploy and runtime packages are protected; lint and test tools are not", () => {
  const web = protectedPackages("catcht");
  for (const name of ["next", "react", "postcss", "@tailwindcss/postcss", "tailwindcss", "typescript"]) assert.ok(web.has(name), name);
  for (const name of ["eslint", "vitest", "@playwright/test"]) assert.ok(!web.has(name), name);
  const worker = protectedPackages("workers/ebay-account-deletion");
  for (const name of ["wrangler", "esbuild", "workerd", "typescript", "vitest"]) assert.ok(worker.has(name), name);
  const collector = protectedPackages("collector");
  for (const name of ["camoufox-js", "glob", "minimatch", "fast-xml-parser"]) assert.ok(collector.has(name), name);
});
