import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Ends the signed-in session. supabase-js first asks Supabase Auth to revoke it and, since 2.119,
 * keeps the session and its cookie when that request fails (a 5xx, a 429, a network error), so a
 * person pressing Sign out during an Auth outage would stay signed in. A failed revocation
 * therefore falls back to ending the session locally: that removes the session and its cookie first,
 * then makes one best-effort request to revoke the refresh token, whose outcome no longer matters.
 */
export async function endSession(supabase: Pick<SupabaseClient, "auth">): Promise<void> {
  const { error } = await supabase.auth.signOut();
  if (error) await supabase.auth.signOut({ scope: "local" });
}
