import assert from "node:assert/strict";
import test from "node:test";
import { auditFindings } from "./audit-gate.mjs";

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
