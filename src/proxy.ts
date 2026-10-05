import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { SUPABASE_ANON_KEY, SUPABASE_URL, supabaseConfigured } from "@/lib/supabase/config";
import {
  REFRESH_DEADLINE_MS,
  UNREACHABLE_HEADER,
  withDeadline,
} from "@/lib/supabase/deadline";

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
  // Whatever arrived claiming to be this header is not evidence of anything.
  // Clearing it first means the value the app reads was written below or not
  // at all.
  request.headers.delete(UNREACHABLE_HEADER);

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

  /**
   * Touching getUser() is what triggers the refresh. Nothing is done with the
   * answer here on purpose.
   *
   * ON A DEADLINE, BECAUSE THIS RUNS BEFORE EVERY PAGE. `getUser()` retries
   * internally and never gives up on its own. With `*.supabase.co` blocked,
   * this line held each request for a measured 25.7 seconds before Next
   * rendered anything — a blank browser for half a minute, indistinguishable
   * from a dead server.
   *
   * Letting it lapse costs nothing visible: the existing token keeps working
   * until it expires, and the next request tries again. A page that renders is
   * worth more than a token refreshed on this exact trip.
   */
  const refreshed = await withDeadline(supabase.auth.getUser(), REFRESH_DEADLINE_MS);

  /**
   * Tell the page what was just learnt.
   *
   * Without this the page calls Supabase again and waits out its own deadline
   * against the same unreachable host — 2.5s here plus 6s there, measured at
   * 8.6s of blank browser. One failure is enough to know.
   */
  if (!refreshed.ok) {
    request.headers.set(UNREACHABLE_HEADER, "1");
    response = NextResponse.next({ request });
  }

  return response;
}

export const config = {
  matcher: [
    // Everything except static assets and the favicon — those need no session
    // and refreshing on each of them would be wasted work.
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
