/**
 * A bound on how long a Supabase call may hold up a page.
 *
 * WHY THIS EXISTS. `supabase.auth.getUser()` retries internally and has no
 * timeout of its own. When the network cannot reach `*.supabase.co` — which
 * on this project's network happens intermittently and without warning — every
 * request blocked in `proxy.ts` for **25.7 seconds**, measured, before Next
 * could render a single byte. The browser showed nothing at all for half a
 * minute, which reads exactly like a dead server, and the first three people
 * to hit it concluded the app was broken.
 *
 * The session refresh is a nicety; rendering the page is not. So the refresh
 * gets a deadline and the page goes out either way.
 *
 * NOT AN ERROR PATH. A timeout here means "could not confirm right now", which
 * is different from "failed" and very different from "signed out". Callers get
 * a distinguishable answer so they can say which of the three happened rather
 * than guessing — a page that quietly showed a sign-in box because the network
 * hiccuped would be telling the user something untrue about their account.
 */

export type Settled<T> = { ok: true; value: T } | { ok: false; reason: "timeout" | "error" };

/**
 * Runs `work`, giving up after `ms`.
 *
 * The underlying promise is not cancelled — there is nothing to cancel it with
 * — it is simply no longer waited on. It will settle into the void, which is
 * fine: it has no side effect beyond refreshing a cookie that this request has
 * already stopped caring about.
 */
export async function withDeadline<T>(
  work: Promise<T>,
  ms: number,
): Promise<Settled<T>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expiry = new Promise<Settled<T>>((resolve) => {
    timer = setTimeout(() => resolve({ ok: false, reason: "timeout" }), ms);
  });

  try {
    const finished = await Promise.race([
      work.then((value) => ({ ok: true, value }) as Settled<T>),
      expiry,
    ]);
    return finished;
  } catch {
    return { ok: false, reason: "error" };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * How long each caller waits.
 *
 * The refresh is invisible, so it gets the shorter bound: nothing on screen
 * depends on it and a stale token still works until it expires. Deciding who
 * is signed in does change what renders, so it is given longer before the page
 * gives up on the answer.
 *
 * Both are far below the 25.7s that was measured, and comfortably above the
 * ~300ms a healthy round trip to Mumbai takes.
 */
export const REFRESH_DEADLINE_MS = 2_500;
export const IDENTITY_DEADLINE_MS = 6_000;

/**
 * Set by `proxy.ts` on the forwarded request when its refresh timed out.
 *
 * The proxy and the page both call Supabase, one after the other, so a blocked
 * network was paid for twice: 2.5s in the proxy, then another 6s in the page,
 * for 8.6s of nothing on screen. The proxy already knows the host is not
 * answering, so it says so and the page stops re-asking.
 *
 * ALWAYS WRITTEN OR DELETED, NEVER PASSED THROUGH. An inbound request could
 * set this header itself; the worst it could do is make the app claim it
 * cannot reach the account server, but a value that means "the proxy observed
 * this" must actually come from the proxy or it means nothing at all.
 */
export const UNREACHABLE_HEADER = "x-account-unreachable";
