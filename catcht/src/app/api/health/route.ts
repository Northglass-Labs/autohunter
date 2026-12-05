export const dynamic = "force-dynamic";

// Public revision probe for the estate's status page. It touches no database or source, so it
// answers the same whenever the app is up, and it reveals only a commit prefix (as a deploy's
// public URL already implies): the first 12 characters of the commit this build came from, which
// Vercel sets as VERCEL_GIT_COMMIT_SHA, or null where it is unknown (local development, tests).
// `/api/health/sources` is the separate uptime contract for scheduled collection.
function buildCommit(): string | null {
  const sha = process.env.VERCEL_GIT_COMMIT_SHA?.trim().toLowerCase();
  return sha && /^[0-9a-f]{12,64}$/.test(sha) ? sha.slice(0, 12) : null;
}

export function GET() {
  return Response.json({ ok: true, commit: buildCommit() }, { headers: { "cache-control": "no-store" } });
}
