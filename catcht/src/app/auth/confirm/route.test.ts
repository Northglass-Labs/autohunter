import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { claimUserProfile } from "@/lib/dal";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { GET } from "./route";

vi.mock("@/lib/dal", () => ({ claimUserProfile: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: vi.fn() }));
vi.mock("@/lib/env", () => ({ getCoreEnv: () => ({ APP_URL: "https://autohunter.example.test" }) }));

const confirmLink = "https://autohunter.example.test/auth/confirm?token_hash=link-token&type=magiclink";

function emailLinkSession(signOut: ReturnType<typeof vi.fn>) {
  const auth = {
    verifyOtp: vi.fn().mockResolvedValue({ error: null }),
    getUser: vi.fn().mockResolvedValue({ data: { user: { id: "55555555-5555-4555-8555-555555555555", email: "stranger@example.test" } } }),
    signOut,
  };
  vi.mocked(createSupabaseServerClient).mockResolvedValue(
    { auth } as unknown as Awaited<ReturnType<typeof createSupabaseServerClient>>,
  );
}

describe("GET /auth/confirm", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // An email link for an address no active invitation matches.
    vi.mocked(claimUserProfile).mockResolvedValue(null);
  });

  it("signs an unclaimed session out locally when Supabase Auth cannot revoke it", async () => {
    const signOut = vi.fn()
      .mockResolvedValueOnce({ error: new Error("Supabase Auth answered 429") })
      .mockResolvedValueOnce({ error: null });
    emailLinkSession(signOut);

    const response = await GET(new NextRequest(confirmLink));

    expect(response.headers.get("location")).toBe("https://autohunter.example.test/auth/error");
    expect(signOut.mock.calls).toEqual([[], [{ scope: "local" }]]);
  });

  it("signs an unclaimed session out once when Supabase Auth revokes it", async () => {
    const signOut = vi.fn().mockResolvedValue({ error: null });
    emailLinkSession(signOut);

    const response = await GET(new NextRequest(confirmLink));

    expect(response.headers.get("location")).toBe("https://autohunter.example.test/auth/error");
    expect(signOut.mock.calls).toEqual([[]]);
  });
});
