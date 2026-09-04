import { NextResponse } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { serverSupabase } from "@/lib/supabase/server";

/**
 * Where a sign-in link lands.
 *
 * It accepts BOTH shapes a Supabase email can arrive in, because which one you
 * get depends on the email template and getting that wrong is invisible until
 * somebody tries to sign in:
 *
 *   ?token_hash=…&type=magiclink   the template uses {{ .TokenHash }} and points
 *                                  here. Verified on the SERVER. This is the one
 *                                  a server-rendered app must use.
 *   ?code=…                        the PKCE code exchange, as used by OAuth.
 *
 * WHY NOT {{ .ConfirmationURL }}, WHICH IS THE DEFAULT. That link goes to
 * Supabase's own /auth/v1/verify, which answers by putting the result in the URL
 * FRAGMENT — `#access_token=…` on success, `#error=…` on failure. A fragment is
 * never sent to a server, so a server-rendered app sees an empty query string
 * and renders the signed-out page while the browser holds a perfectly good
 * session in a part of the URL nothing is reading. The first sign-in attempt on
 * this project failed exactly that way, and the only visible symptom was the
 * sign-in screen appearing again with no error.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The link types this app can produce. Anything else is not ours. */
const TYPES = new Set<EmailOtpType>(["magiclink", "email", "invite", "recovery", "email_change"]);

function back(url: URL, message: string) {
  return NextResponse.redirect(new URL(`/?authError=${encodeURIComponent(message)}`, url));
}

export async function GET(request: Request) {
  const url = new URL(request.url);

  // Supabase reports its own failures here — an expired or already-used link
  // arrives as error_description rather than as a missing token.
  const reported = url.searchParams.get("error_description");
  if (reported) return back(url, reported);

  const supabase = await serverSupabase();
  if (!supabase) return back(url, "Sign-in is not configured on this deployment.");

  const tokenHash = url.searchParams.get("token_hash");
  const rawType = url.searchParams.get("type");
  const code = url.searchParams.get("code");

  if (tokenHash) {
    const type = (rawType ?? "magiclink") as EmailOtpType;
    if (!TYPES.has(type)) return back(url, "That sign-in link was not one we recognise.");
    const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
    if (error) {
      return back(
        url,
        "That link has already been used or has expired. Ask for a new one — each link works once and lasts an hour.",
      );
    }
    return NextResponse.redirect(new URL("/", url));
  }

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) {
      return back(
        url,
        "That link has already been used or has expired. Ask for a new one — each link works once and lasts an hour.",
      );
    }
    return NextResponse.redirect(new URL("/", url));
  }

  return back(url, "That sign-in link was incomplete. Ask for a new one.");
}
