import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";

vi.mock("@/lib/dal", () => ({
  getSourceHealth: vi.fn(() => {
    throw new Error("GET /api/health must not read the database or any source");
  }),
}));

const SHA = "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678";

afterEach(() => vi.unstubAllEnvs());

describe("GET /api/health", () => {
  it("answers 200 with ok and the first 12 characters of the build commit, uncached", async () => {
    vi.stubEnv("VERCEL_GIT_COMMIT_SHA", SHA);

    const response = await GET();

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ ok: true, commit: "a1b2c3d4e5f6" });
  });

  it("answers commit null when the variable is unset, empty or not a commit hash", async () => {
    for (const value of [undefined, "", "not a sha"]) {
      if (value === undefined) vi.stubEnv("VERCEL_GIT_COMMIT_SHA", undefined as unknown as string);
      else vi.stubEnv("VERCEL_GIT_COMMIT_SHA", value);
      const response = await GET();
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ ok: true, commit: null });
    }
  });
});
