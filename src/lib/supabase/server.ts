import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cookies, headers } from "next/headers";
import { SUPABASE_ANON_KEY, SUPABASE_URL, supabaseConfigured } from "./config";
import { IDENTITY_DEADLINE_MS, UNREACHABLE_HEADER, withDeadline } from "./deadline";

/**
 * The server's Supabase client, reading the session from the request cookies.
 *
 * It uses the same publishable key the browser does, NOT a service role key.
 * That is deliberate: every query then runs as the signed-in user and row level
 * security decides what they can see. A service role key bypasses RLS
 * entirely, so one bug in a route handler would expose every account's rows —
 * and there is nothing here that needs that power.
 */

export async function serverSupabase(): Promise<SupabaseClient | null> {
  if (!supabaseConfigured()) return null;
  const store = await cookies();

  return createServerClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    cookies: {
      getAll() {
        return store.getAll();
      },
      setAll(items) {
        try {
          for (const { name, value, options } of items) store.set(name, value, options);
        } catch {
          // Called from a Server Component, where cookies are read-only. The
          // middleware refreshes the session, so nothing is lost by ignoring it.
        }
      },
    },
  });
}

export interface AccountUser {
  id: string;
  email: string;
}

/**
 * Who is signed in.
 *
 * THREE ANSWERS, NOT TWO. "Nobody is signed in" and "the account server could
 * not be reached" look identical to a caller that only gets `null`, and the
 * page then renders a sign-in box at somebody who is perfectly well signed in.
 * That is the app telling the user something untrue about their own account,
 * so the two cases are kept apart and the caller decides what to say.
 */
export type Identity =
  | { state: "signed-in"; user: AccountUser }
  | { state: "signed-out" }
  /** Supabase did not answer in time. Says nothing about whether there is a session. */
  | { state: "unreachable" };

export async function identify(): Promise<Identity> {
  const supabase = await serverSupabase();
  if (!supabase) return { state: "signed-out" };

  // The proxy already tried, on this same request, and got nowhere. Waiting
  // out a second deadline against the same host only doubles the blank screen.
  const fromProxy = await headers();
  if (fromProxy.get(UNREACHABLE_HEADER) === "1") return { state: "unreachable" };

  // getUser() re-validates the token with Supabase. getSession() only decodes
  // the cookie, which a client could have written, so it must not be trusted
  // on the server.
  const settled = await withDeadline(supabase.auth.getUser(), IDENTITY_DEADLINE_MS);
  if (!settled.ok) return { state: "unreachable" };

  const { data, error } = settled.value;
  if (error || !data.user) return { state: "signed-out" };
  return {
    state: "signed-in",
    user: { id: data.user.id, email: data.user.email ?? "" },
  };
}

/**
 * The signed-in user, or null. Every route that touches account data starts here.
 *
 * Route handlers want the strict reading: unreachable is not signed in, and a
 * request for account data must fail rather than guess. Only the page, which
 * has somewhere to put an explanation, uses `identify()` directly.
 */
export async function currentUser(): Promise<AccountUser | null> {
  const who = await identify();
  return who.state === "signed-in" ? who.user : null;
}

export const SIGNED_OUT_MESSAGE = "Your session has ended. Sign in again to carry on.";

export const UNREACHABLE_MESSAGE =
  "Could not reach the account server just now, so we cannot tell whether you are signed in. " +
  "This is usually a network block on supabase.co rather than anything wrong with your account — " +
  "reload in a moment, and if it persists try a different network.";
