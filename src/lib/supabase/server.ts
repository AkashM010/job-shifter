import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { SUPABASE_ANON_KEY, SUPABASE_URL, supabaseConfigured } from "./config";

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

/** The signed-in user, or null. Every route that touches account data starts here. */
export async function currentUser(): Promise<{ id: string; email: string } | null> {
  const supabase = await serverSupabase();
  if (!supabase) return null;
  // getUser() re-validates the token with Supabase. getSession() only decodes
  // the cookie, which a client could have written, so it must not be trusted
  // on the server.
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  return { id: data.user.id, email: data.user.email ?? "" };
}

export const SIGNED_OUT_MESSAGE = "Your session has ended. Sign in again to carry on.";
