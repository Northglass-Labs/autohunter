import assert from "node:assert/strict";
import test from "node:test";
import { checkRepository, ignoresScripts, installScriptFindings } from "./install-scripts.mjs";

const lock = (packages) => ({ lockfileVersion: 3, packages: { "": { name: "app" }, ...packages } });

test("a package that gains an install script and is not reviewed fails", () => {
  const findings = installScriptFindings(
    lock({
      "node_modules/fsevents": { version: "2.3.3", hasInstallScript: true, optional: true },
      "node_modules/left-pad": { version: "1.3.0", hasInstallScript: true },
      "node_modules/react": { version: "19.3.1" },
    }),
    { fsevents: "macOS only" },
  );
  assert.deepEqual(findings, { unreviewed: ["left-pad"], stale: [] });
});

test("a reviewed package passes wherever npm nests it, and at any version", () => {
  const findings = installScriptFindings(
    lock({
      "node_modules/fsevents": { version: "2.3.3", hasInstallScript: true },
      "node_modules/playwright/node_modules/fsevents": { version: "2.3.2", hasInstallScript: true },
      "node_modules/@scope/native": { version: "9.0.0", hasInstallScript: true },
    }),
    { fsevents: "macOS only", "@scope/native": "prebuilt binary comes from an optional package" },
  );
  assert.deepEqual(findings, { unreviewed: [], stale: [] });
});

test("a reviewed package that no longer has an install script is stale and fails", () => {
  const findings = installScriptFindings(lock({ "node_modules/fsevents": { version: "2.3.3" } }), { fsevents: "macOS only" });
  assert.deepEqual(findings, { unreviewed: [], stale: ["fsevents"] });
});

test(".npmrc must turn install scripts off", () => {
  assert.equal(ignoresScripts("# comment\nignore-scripts=true\n"), true);
  assert.equal(ignoresScripts("ignore-scripts = true"), true);
  assert.equal(ignoresScripts("# ignore-scripts=true\n"), false);
  assert.equal(ignoresScripts("ignore-scripts=false\n"), false);
  assert.equal(ignoresScripts("ignore-scripts=true\nignore-scripts=false\n"), false); // npm keeps the last value
  assert.equal(ignoresScripts(""), false);
});

test("every package in this repository skips install scripts and has only reviewed ones", () => {
  const { problems, checked } = checkRepository();
  assert.deepEqual(problems, []);
  assert.deepEqual(checked, ["catcht", "collector", "workers/ebay-account-deletion"]);
});
