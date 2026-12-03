import assert from "node:assert/strict";
import test from "node:test";
import { checkRepository, ignoresScripts, installScriptFindings, outsideRegistry } from "./install-scripts.mjs";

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

test("only npm registry packages with an integrity hash pass; git, other URLs, files and links fail", () => {
  // A git dependency or a local folder can run code at install (git dependencies are prepared,
  // folders are linked) even with install scripts off, and a tarball from elsewhere is not the
  // registry's. A bundled package arrives inside its parent's tarball, which is checked itself.
  const sha = "sha512-0000";
  const findings = outsideRegistry(lock({
    "node_modules/plain": { version: "1.0.0", resolved: "https://registry.npmjs.org/plain/-/plain-1.0.0.tgz", integrity: sha },
    "node_modules/@scope/scoped": { version: "1.0.0", resolved: "https://registry.npmjs.org/@scope/scoped/-/scoped-1.0.0.tgz", integrity: sha },
    "node_modules/plain/node_modules/bundled": { version: "1.0.0", inBundle: true },
    "node_modules/from-git": { version: "1.0.0", resolved: "git+ssh://git@github.com/example/from-git.git#0123456789abcdef0123456789abcdef01234567" },
    "node_modules/from-url": { version: "1.0.0", resolved: "https://example.com/from-url-1.0.0.tgz", integrity: sha },
    "node_modules/lookalike": { version: "1.0.0", resolved: "https://registry.npmjs.org.example.com/lookalike/-/lookalike-1.0.0.tgz", integrity: sha },
    "node_modules/from-file": { version: "1.0.0", resolved: "file:../from-file" },
    "node_modules/linked": { resolved: "../linked", link: true },
    "node_modules/unhashed": { version: "1.0.0", resolved: "https://registry.npmjs.org/unhashed/-/unhashed-1.0.0.tgz" },
  }));
  assert.deepEqual(findings, [
    "node_modules/from-file",
    "node_modules/from-git",
    "node_modules/from-url",
    "node_modules/linked",
    "node_modules/lookalike",
    "node_modules/unhashed",
  ]);
});

test("every package in this repository skips install scripts and has only reviewed ones", () => {
  const { problems, checked } = checkRepository();
  assert.deepEqual(problems, []);
  // .github/scripts holds the workflows' own checks (the YAML reader of the action pins check).
  assert.deepEqual(checked, ["catcht", "collector", "workers/ebay-account-deletion", ".github/scripts"]);
});
