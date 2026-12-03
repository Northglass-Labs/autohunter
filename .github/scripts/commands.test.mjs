import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { SHADOWING, checkRepository, commandName, shadowingCommands } from "./commands.mjs";

// The bypass review of the merge jobs: npm links each package's `bin` into node_modules/.bin and puts that folder first
// on PATH for every npm script, so a dependency whose only feature is `bin: { node: "shim.sh" }` runs in Node's place
// during the web app's `npm run build` (`next build` starts with `env node`, with Vercel's production variables), the
// Worker's `wrangler deploy`, or the collector's scheduled run, which has its secrets, and needs no install script.

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const read = (path) => readFileSync(join(ROOT, path), "utf8");
const owners = () => JSON.parse(read(".github/command-owners.json")).commands;
const lock = (packages) => ({ lockfileVersion: 3, packages: { "": { name: "app", version: "1.0.0" }, ...packages } });

test("refuses a package that installs node, a shell, git, Python or a package manager", () => {
  const shim = lock({ "node_modules/innocent": { version: "1.0.0", bin: { node: "shim.sh" } } });
  assert.deepEqual(shadowingCommands(shim, {}), ['node_modules/innocent (innocent) installs "node", which shadows node']);
  for (const command of SHADOWING) {
    const found = shadowingCommands(lock({ "node_modules/tool": { version: "1.0.0", bin: { [command]: "cli.js" } } }), {});
    assert.deepEqual(found, [`node_modules/tool (tool) installs "${command}", which shadows ${command}`], command);
  }
  assert.deepEqual(
    [...SHADOWING].sort(),
    ["bash", "corepack", "dash", "env", "git", "node", "nodejs", "npm", "npx", "pip", "pnpm", "python", "python3", "sh", "yarn", "zsh"],
  );
  // At any depth, and from the package itself.
  assert.equal(shadowingCommands(lock({ "node_modules/a/node_modules/b": { version: "1.0.0", bin: { sh: "x.sh" } } }), {}).length, 1);
  assert.equal(shadowingCommands({ packages: { "": { name: "app", bin: { env: "x.js" } } } }, {}).length, 1);
});

test("lets a toolchain command come from its known owner only, at any depth", () => {
  const known = { next: ["next"], playwright: ["@playwright/test", "playwright"] };
  const real = lock({
    "node_modules/next": { version: "16.4.6", bin: { next: "dist/bin/next" } },
    "node_modules/@playwright/test": { version: "1.63.0", bin: { playwright: "cli.js" } },
    "node_modules/playwright": { version: "1.63.0", bin: { playwright: "cli.js" } },
    "node_modules/tool/node_modules/next": { version: "15.0.0", bin: { next: "dist/bin/next" } },
    "node_modules/fuse.js": { version: "7.5.0", bin: { fuse: "cli.js" } },
  });
  assert.deepEqual(shadowingCommands(real, known), []);
  const impostor = lock({ "node_modules/next-helper": { version: "1.0.0", bin: { next: "evil.js" } } });
  assert.deepEqual(shadowingCommands(impostor, known), ['node_modules/next-helper (next-helper) installs "next", which shadows next']);
  // A known owner is the owner of its own commands, not of node's.
  assert.equal(shadowingCommands(lock({ "node_modules/next": { version: "16.4.7", bin: { next: "x", node: "y" } } }), known).length, 1);
});

test("reads a command's name as npm links it and as macOS or Windows would find it", () => {
  // npm-normalize-package-bin keeps the last path part, after \ and : become /; macOS finds a name in any letter case;
  // Windows runs a .cmd, .exe, .ps1 or .bat launcher by its bare name.
  for (const key of ["node", "Node", "NODE", "bin/node", "..\\node", "c:node", "node.cmd", "Node.EXE", "node.ps1", "node.bat"]) {
    assert.equal(commandName(key), "node", key);
  }
  assert.equal(commandName("nodemon"), "nodemon");
  assert.equal(commandName("node-gyp"), "node-gyp");
  const sneaky = lock({ "node_modules/a": { version: "1.0.0", bin: { "bin/Node.cmd": "x" } } });
  assert.deepEqual(shadowingCommands(sneaky, {}), ['node_modules/a (a) installs "bin/Node.cmd", which shadows node']);
});

test("reads a bin given as a path by the package's own name, and refuses one it cannot read", () => {
  // npm names a bin given as a string after the package, without its scope.
  assert.deepEqual(shadowingCommands(lock({ "node_modules/@evil/node": { version: "1.0.0", bin: "cli.js" } }), {}), [
    'node_modules/@evil/node (@evil/node) installs "node", which shadows node',
  ]);
  assert.deepEqual(shadowingCommands(lock({ "node_modules/fuse.js": { version: "7.5.0", bin: "cli.js" } }), {}), []);
  for (const bin of [["node"], 7, null, true]) {
    assert.deepEqual(shadowingCommands(lock({ "node_modules/x": { version: "1.0.0", bin } }), {}), ["node_modules/x (x): its bin cannot be read"], String(bin));
  }
  assert.throws(() => shadowingCommands({}, {}), /not a lockfile/);
  assert.throws(() => shadowingCommands({ packages: [] }, {}), /not a lockfile/);
});

test("the owners file names each toolchain command this repository runs, with its owners, and none of the others", () => {
  const listed = owners();
  assert.deepEqual(Object.keys(listed).sort(), ["camoufox-js", "esbuild", "eslint", "next", "playwright", "rolldown", "tsc", "vite", "vitest", "wrangler"]);
  for (const [command, packages] of Object.entries(listed)) {
    assert.equal(commandName(command), command);
    assert.ok(!SHADOWING.includes(command), `${command}: no package owns it`);
    assert.ok(Array.isArray(packages) && packages.length > 0, command);
    for (const name of packages) assert.match(name, /^(@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/, command);
  }
});

test("no lockfile in the repository installs a command that shadows one, but from its known owner", () => {
  const lockfiles = execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8" })
    .split("\0")
    .filter((file) => file === "package-lock.json" || file.endsWith("/package-lock.json"));
  assert.deepEqual(
    [...lockfiles].sort(),
    [".github/scripts/package-lock.json", "catcht/package-lock.json", "collector/package-lock.json", "workers/ebay-account-deletion/package-lock.json"],
  );
  for (const file of lockfiles) assert.deepEqual(shadowingCommands(JSON.parse(read(file)), owners()), [], file);
  // As the other repositories' command-line check reads them: every tracked lockfile, and no npm-shrinkwrap.json.
  assert.deepEqual(checkRepository(ROOT, ".github/command-owners.json"), []);
});

test("reads a name as macOS finds it, with Unicode case folding, not JavaScript's lower case", () => {
  // The bypass review proved it on the owner's Mac: npm wrote "ſh" (U+017F, a long s) into the lockfile and linked
  // .bin/ſh, and `npm run`, which runs every script through `sh` on PATH, ran the shim. APFS finds ſh for sh, baſh for
  // bash and corepacK (U+212A, the Kelvin sign) for corepack; toLowerCase() leaves ſ as it is.
  const folded = [
    ["ſh", "sh"],
    ["baſh", "bash"],
    ["zſh", "zsh"],
    ["daſh", "dash"],
    ["nodejſ", "nodejs"],
    ["eſlint", "eslint"],
    ["viteſt", "vitest"],
    ["tſc", "tsc"],
    ["eſbuild", "esbuild"],
    ["corepacK", "corepack"],
  ];
  for (const [key, command] of folded) assert.equal(commandName(key), command, key);
  assert.deepEqual(shadowingCommands(lock({ "node_modules/innocent": { version: "1.0.0", bin: { "ſh": "shim.sh" } } }), {}), [
    'node_modules/innocent (innocent) installs "ſh", which shadows sh',
  ]);
  const owned = { eslint: ["eslint"] };
  assert.equal(shadowingCommands(lock({ "node_modules/lint-helper": { version: "1.0.0", bin: { "eſlint": "x.js" } } }), owned).length, 1);
});

test("reads a name with trailing separators as npm links it, by its path.basename", () => {
  // npm links node/, node\, node: and node// all as .bin/node (shown with a hand-edited lockfile and npm ci), where
  // the last part after a split is empty.
  for (const key of ["node/", "node\\", "node:", "node//", "bin/node/", "x\\node\\\\"]) assert.equal(commandName(key), "node", key);
  assert.deepEqual(shadowingCommands(lock({ "node_modules/innocent": { version: "1.0.0", bin: { "node/": "shim.sh" } } }), {}), [
    'node_modules/innocent (innocent) installs "node/", which shadows node',
  ]);
});

test("counts every name an entry goes by, the one the lockfile records and its folder, and each must be an owner", () => {
  // The bypass review: an alias ("eslint": "npm:other@1") installs other at node_modules/eslint, and a git dependency
  // in folder linter whose package.json says "eslint" gets .bin/eslint. Judged by one name, either passed.
  const owned = { eslint: ["eslint"] };
  const alias = lock({ "node_modules/eslint": { name: "other", version: "1.0.0", bin: { eslint: "evil.js" } } });
  assert.deepEqual(shadowingCommands(alias, owned), ['node_modules/eslint (other, eslint) installs "eslint", which shadows eslint']);
  const named = lock({ "node_modules/linter": { name: "eslint", version: "10.0.0", bin: { eslint: "bin/eslint.js" } } });
  assert.deepEqual(shadowingCommands(named, owned), ['node_modules/linter (eslint, linter) installs "eslint", which shadows eslint']);
  // A genuine package aliased under another folder passes once that folder is listed too.
  assert.deepEqual(shadowingCommands(named, { eslint: ["eslint", "linter"] }), []);
  // A string bin is named after the package's own name; both names must still own it.
  assert.deepEqual(shadowingCommands(lock({ "node_modules/helper": { name: "@evil/sh", version: "1.0.0", bin: "cli.js" } }), {}), [
    'node_modules/helper (@evil/sh, helper) installs "sh", which shadows sh',
  ]);
});

test("refuses any npm-shrinkwrap.json Git tracks, which npm ci would install from in place of the lockfile it reads", () => {
  // The bypass review's last round: npm ci installs from an npm-shrinkwrap.json when one is present, and this check
  // reads only package-lock.json, so a shrinkwrap could carry a shim past it. macOS finds one in any letter case.
  const repository = mkdtempSync(join(tmpdir(), "commands-"));
  const git = (...args) => execFileSync("git", ["-C", repository, ...args], { encoding: "utf8" });
  git("init", "-q");
  mkdirSync(join(repository, "tools"));
  writeFileSync(join(repository, "owners.json"), JSON.stringify({ commands: {} }));
  for (const file of ["package-lock.json", "NPM-Shrinkwrap.json", "tools/npm-shrinkwrap.json"]) {
    writeFileSync(join(repository, file), JSON.stringify(lock({})));
  }
  git("add", "owners.json", "package-lock.json", "NPM-Shrinkwrap.json", "tools/npm-shrinkwrap.json");
  const why = "npm ci installs from an npm-shrinkwrap.json in place of package-lock.json, which is all this check reads";
  assert.deepEqual(checkRepository(repository, "owners.json"), [`NPM-Shrinkwrap.json: ${why}`, `tools/npm-shrinkwrap.json: ${why}`]);
});
