import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { signOutAction } from "./actions";

vi.mock("next/navigation", () => ({
  redirect: vi.fn((path: string) => {
    throw new Error(`NEXT_REDIRECT ${path}`);
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requireUser: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: vi.fn() }));
vi.mock("@/lib/dal", () => ({
  addSavedSearch: vi.fn(),
  inviteUserProfile: vi.fn(),
  setDisposition: vi.fn(),
  setReportPreferences: vi.fn(),
  setSavedSearchActive: vi.fn(),
  setSavedSearchOwner: vi.fn(),
  updateSavedSearch: vi.fn(),
}));

function clientWithSignOut(signOut: ReturnType<typeof vi.fn>) {
  vi.mocked(createSupabaseServerClient).mockResolvedValue(
    { auth: { signOut } } as unknown as Awaited<ReturnType<typeof createSupabaseServerClient>>,
  );
}

describe("signOutAction", () => {
  beforeEach(() => vi.clearAllMocks());

  it("signs out locally when Supabase Auth cannot revoke the session, then goes to the login page", async () => {
    const signOut = vi.fn()
      .mockResolvedValueOnce({ error: new Error("Supabase Auth answered 503") })
      .mockResolvedValueOnce({ error: null });
    clientWithSignOut(signOut);

    await expect(signOutAction()).rejects.toThrow("NEXT_REDIRECT /login");
    expect(signOut.mock.calls).toEqual([[], [{ scope: "local" }]]);
  });

  it("signs out once when Supabase Auth revokes the session", async () => {
    const signOut = vi.fn().mockResolvedValue({ error: null });
    clientWithSignOut(signOut);

    await expect(signOutAction()).rejects.toThrow("NEXT_REDIRECT /login");
    expect(signOut.mock.calls).toEqual([[]]);
  });
});
