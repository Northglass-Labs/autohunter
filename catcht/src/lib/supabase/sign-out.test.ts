import { createServerClient } from "@supabase/ssr";
import { describe, expect, it } from "vitest";
import { endSession } from "./sign-out";

// A real @supabase/ssr server client over a cookie jar that holds a signed-in session. Only the
// network is faked: Supabase Auth's logout endpoint answers as each test says.
const projectUrl = "https://abcdefghijklmnopqrst.supabase.co";
const sessionCookie = "sb-abcdefghijklmnopqrst-auth-token";
const userId = "44444444-4444-4444-8444-444444444444";

function encodedSession() {
  const base64url = (text: string) => Buffer.from(text).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const accessToken = [
    base64url(JSON.stringify({ alg: "HS256", typ: "JWT" })),
    base64url(JSON.stringify({ sub: userId, email: "member@example.test", role: "authenticated", aud: "authenticated", iat: now, exp: now + 3600, amr: [{ method: "otp", timestamp: now }] })),
    "signature",
  ].join(".");
  const session = {
    access_token: accessToken,
    refresh_token: "refresh-token",
    token_type: "bearer",
    expires_in: 3600,
    expires_at: now + 3600,
    user: { id: userId, email: "member@example.test", aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() },
  };
  return `base64-${base64url(JSON.stringify(session))}`;
}

function signedInClient(logout: () => Promise<Response>) {
  const jar = new Map([[sessionCookie, encodedSession()]]);
  const requests: string[] = [];
  const supabase = createServerClient(projectUrl, "sb_publishable_test_000000000000000000", {
    global: {
      fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(input instanceof Request ? input.url : String(input));
        requests.push(`${init?.method ?? "GET"} ${url.pathname}${url.search}`);
        return url.pathname.endsWith("/logout") ? logout() : Response.json({});
      },
    },
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (cookies) => {
        for (const { name, value } of cookies) {
          if (value) jar.set(name, value);
          else jar.delete(name);
        }
      },
    },
  });
  return { supabase, jar, requests };
}

const answers = (status: number) => () =>
  Promise.resolve(Response.json({ code: status, error_code: "unexpected_failure", msg: "upstream" }, { status }));

describe("endSession", () => {
  // supabase-js 2.119 keeps the session, and its cookie, when the global logout request fails; 2.112
  // cleared it. Signing out must not depend on Supabase Auth answering: the local sign-out removes
  // the session before its own request, which only tries again to revoke the refresh token.
  it.each([
    ["Supabase Auth answers 500", answers(500)],
    ["Supabase Auth answers 429", answers(429)],
    ["the logout request never arrives", () => Promise.reject(new TypeError("fetch failed"))],
  ])("clears the session cookie when %s", async (_case, logout) => {
    const { supabase, jar, requests } = signedInClient(logout);

    await endSession(supabase);

    expect(jar.has(sessionCookie)).toBe(false);
    expect(requests).toEqual(["POST /auth/v1/logout?scope=global", "POST /auth/v1/logout?scope=local"]);
  });

  it("clears the session cookie once Supabase Auth revokes the session", async () => {
    const { supabase, jar, requests } = signedInClient(() => Promise.resolve(new Response(null, { status: 204 })));

    await endSession(supabase);

    expect(jar.has(sessionCookie)).toBe(false);
    expect(requests).toEqual(["POST /auth/v1/logout?scope=global"]);
  });
});
