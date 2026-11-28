/**
 * Vercel reads `catcht/vercel.json` (the project's Root Directory) from each pushed commit. The project is
 * connected to GitHub: a push to `main` deploys production, and every other pushed branch builds a preview
 * with the project's Preview variables. A Dependabot branch carries third-party code nobody has reviewed
 * yet, so Vercel never builds it; CI checks it instead (docs/DELIVERY.md). Before this rule, Vercel built
 * Dependabot pull requests 41 and 42 as previews.
 *
 * Vercel's documented rules for `git.deploymentEnabled`: patterns are minimatch globs, which Node's
 * `path.matchesGlob` reads the same way; a branch no pattern matches deploys; and a branch deploys when
 * any pattern it matches is `true`. `*` stops at a slash, and Dependabot's branch names have two or more
 * parts after "dependabot/", so the pattern needs `**`.
 */
import { readFileSync } from "node:fs";
import { matchesGlob } from "node:path";
import { describe, expect, it } from "vitest";

type VercelConfig = {
  $schema?: string;
  git?: { deploymentEnabled?: boolean | Record<string, boolean> };
};

const config = JSON.parse(readFileSync(new URL("../../vercel.json", import.meta.url), "utf8")) as VercelConfig;

/** Whether Vercel builds a push to this branch, by its documented rules. */
function deploys(branch: string): boolean {
  const rule = config.git?.deploymentEnabled;
  if (rule === undefined) return true;
  if (typeof rule === "boolean") return rule;
  const matched = Object.entries(rule).filter(([pattern]) => matchesGlob(branch, pattern));
  return matched.length === 0 || matched.some(([, enabled]) => enabled);
}

describe("vercel.json", () => {
  it("never builds a Dependabot branch", () => {
    for (const branch of [
      "dependabot/npm_and_yarn/catcht/next-16.4.5", // pull request 42, built as a preview on 2026-11-27
      "dependabot/npm_and_yarn/collector/fast-xml-parser-5.12.0", // pull request 41, built as a preview
      "dependabot/npm_and_yarn/catcht/multi-456d42d8d4", // a security update of several packages
      "dependabot/npm_and_yarn/catcht/minor-and-patch-3f2a1b9c0d", // a grouped version update
      "dependabot/npm_and_yarn/workers/ebay-account-deletion/wrangler-4.170.0",
      "dependabot/github_actions/actions/setup-node-7.2.0",
    ]) {
      expect(deploys(branch), branch).toBe(false);
    }
  });

  it("still deploys main to production and previews every other branch", () => {
    for (const branch of [
      "main",
      "chore/full-update",
      "tomstetson/autohunter-security-hardening-20261103",
      "maintenance/autohunter-backup-prerequisite-20261109",
      "dependabot", // only Dependabot's own prefix, with its slash, is skipped
      "dependabot-notes",
    ]) {
      expect(deploys(branch), branch).toBe(true);
    }
  });

  it("turns off Dependabot branches and nothing else", () => {
    expect(config).toEqual({
      $schema: "https://openapi.vercel.sh/vercel.json",
      git: { deploymentEnabled: { "dependabot/**": false } },
    });
  });
});
