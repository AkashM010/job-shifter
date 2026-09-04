import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { SUPABASE_ANON_KEY, SUPABASE_URL, supabaseConfigured } from "@/lib/supabase/config";

/**
 * Keeps the session alive.
 *
 * Supabase access tokens are short-lived. Without something refreshing them on
 * each request, a friend who leaves the tab open comes back signed out with no
 * explanation. This runs before every page, refreshes the token when it is due,
 * and writes the rotated cookies onto the response.
 *
 * It does NOT gate anything. Authorisation lives in two places that cannot be
 * bypassed by a request that skips this file: the route handlers, which call
 * currentUser(), and row level security in the database itself.
 *
 * `proxy.ts`, not `middleware.ts` — Next 16 deprecated that convention and
 * renamed both the file and the export. Same behaviour, new name.
 */

export async function proxy(request: NextRequest) {
  if (!supabaseConfigured()) return NextResponse.next({ request });

  let response = NextResponse.next({ request });

  const supabase = createServerClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(items) {
        for (const { name, value } of items) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of items) response.cookies.set(name, value, options);
      },
    },
  });

  // Touching getUser() is what triggers the refresh. Nothing is done with the
  // answer here on purpose.
  await supabase.auth.getUser();

  return response;
}

export const config = {
  matcher: [
    // Everything except static assets and the favicon — those need no session
    // and refreshing on each of them would be wasted work.
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
