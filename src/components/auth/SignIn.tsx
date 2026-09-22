"use client";

import { useCallback, useState, useSyncExternalStore } from "react";
import { browserSupabase } from "@/lib/supabase/client";

/**
 * A failure Supabase returned in the URL fragment.
 *
 * Read through useSyncExternalStore rather than in an effect: the fragment is a
 * browser-only fact, so a lazy useState initialiser would render text on the
 * client that the server never rendered, and an effect that calls setState is
 * the render-then-correct flicker the compiler rejects. The server snapshot is
 * simply null, which is the truth — a fragment never reaches a server. That is
 * the whole reason this exists.
 *
 * Supabase's default `{{ .ConfirmationURL }}` template answers with
 * `#error=access_denied&error_description=…`, so the page rendered a plain
 * sign-in screen while the reason sat unread in the address bar. The templates
 * now point at /auth/callback with a token hash and fail visibly instead, but a
 * link already sitting in somebody's inbox will still come back this way.
 */
let cachedHashError: string | null | undefined;

function readHashError(): string | null {
  if (cachedHashError !== undefined) return cachedHashError;
  const hash = typeof window === "undefined" ? "" : window.location.hash.replace(/^#/, "");
  const description = hash ? new URLSearchParams(hash).get("error_description") : null;
  cachedHashError = description
    ? /expired|invalid/i.test(description)
      ? "That link has already been used or has expired. Ask for a new one below — each one works once and lasts an hour."
      : description
    : null;
  return cachedHashError;
}

/** Nothing ever changes it, so there is nothing to subscribe to. */
const noop = () => () => {};

/**
 * The whole of access control (PRD §16).
 *
 * Public signup is off in the Supabase dashboard, so this box IS the gate:
 * a stranger who finds the URL types an email and gets nothing back, because
 * no account exists for it. There is no allowlist table, no invite code and no
 * gating code — nothing to write and nothing to get wrong.
 *
 * WHY THE SAME MESSAGE EITHER WAY. Supabase reports "sent" whether or not the
 * address has an account, and this repeats that rather than correcting it. A
 * screen that said "no account for that address" would let anyone test whether
 * a given person uses the tool, one address at a time. Nothing is lost: the
 * five people who do have accounts get their link.
 */
export default function SignIn({ error }: { error: string | null }) {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const hashError = useSyncExternalStore(noop, readHashError, () => null);

  const send = useCallback(async () => {
    const address = email.trim();
    if (!address) return;
    const supabase = browserSupabase();
    if (!supabase) {
      setFailure("Sign-in is not configured on this deployment yet.");
      return;
    }

    setBusy(true);
    setFailure(null);
    // Tidy a dead link out of the address bar now that it has been acted on.
    // Not state, so it needs no render — the panel is about to be replaced.
    if (window.location.hash) {
      window.history.replaceState(null, "", window.location.pathname);
    }
    try {
      const { error: sendError } = await supabase.auth.signInWithOtp({
        email: address,
        options: {
          emailRedirectTo: `${window.location.origin}/auth/callback`,
          // Belt and braces: signup is off in the dashboard, and this stops a
          // client ever asking for an account to be created.
          shouldCreateUser: false,
        },
      });
      if (sendError) {
        // A rate limit is worth saying out loud — it is the one failure a real
        // user hits, and "check your email" would leave them waiting for nothing.
        if (/rate|too many|seconds/i.test(sendError.message)) {
          setFailure("That was a lot of links at once. Wait a minute and try again.");
          return;
        }

        /**
         * No account for that address.
         *
         * With signup off and `shouldCreateUser: false`, Supabase answers an
         * unknown address with `otp_disabled` / "Signups not allowed for otp".
         * This is the ONE error that must stay invisible: showing it would let
         * a stranger discover who uses this tool, one address at a time. So it
         * falls through to the same "check your email" screen a real send gets.
         */
        const noAccount =
          sendError.code === "otp_disabled" ||
          /signups? not allowed|user not found/i.test(sendError.message);

        if (!noAccount) {
          /**
           * EVERYTHING ELSE IS A REAL FAULT AND MUST BE SEEN.
           *
           * This branch did not exist. Every error that was not a rate limit
           * fell through to `setSent(true)`, so a refused send — bad SMTP
           * credentials, a provider outage, a project misconfiguration —
           * rendered as "a sign-in link is on its way" and the person waited
           * for an email that was never sent. It cost an evening of looking in
           * the wrong places, because the app was reporting success.
           *
           * The console line matters as much as the message: the message has
           * to stay vague enough not to leak, so the detail has to go
           * somewhere a person debugging can find it.
           */
          console.error("[sign-in] Supabase refused to send the link:", sendError);
          setFailure(
            "Something went wrong sending the link, and it was not your address. Try again in a moment — if it keeps happening the sign-in email is misconfigured, and the browser console has the reason.",
          );
          return;
        }
      }
      setSent(true);
    } catch {
      setFailure("Could not reach the sign-in service. Check your connection.");
    } finally {
      setBusy(false);
    }
  }, [email]);

  if (sent) {
    return (
      <section className="rounded-xl border border-border bg-surface p-5 sm:p-6">
        <h2 className="text-base font-semibold">Check your email</h2>
        <p className="mt-1.5 text-sm leading-relaxed text-muted">
          If <strong className="text-text">{email.trim()}</strong> has an account, a sign-in link
          is on its way. It works once and expires after an hour.
        </p>
        <p className="mt-3 text-sm leading-relaxed text-faint">
          Nothing arrives if there is no account for that address — this tool is private, and
          accounts are created by hand. Open the link{" "}
          <strong className="text-muted">in this browser</strong>: part of the sign-in is held
          here, so a link opened somewhere else will not work. Ask for a fresh one there instead.
        </p>
        <button
          type="button"
          onClick={() => {
            setSent(false);
            setFailure(null);
          }}
          className="btn mt-4 hover:border-accent hover:text-accent"
        >
          Use a different address
        </button>
      </section>
    );
  }

  return (
    <section className="rounded-xl border border-border bg-surface p-5 sm:p-6">
      <h2 className="text-base font-semibold">Sign in</h2>
      <p className="mt-1.5 text-sm leading-relaxed text-muted">
        Enter your email and we will send a sign-in link. There is no password to remember, and
        none to lose.
      </p>

      {(error || hashError) && (
        <p className="mt-3 rounded-lg border border-warn bg-warn-soft px-3 py-2 text-sm leading-relaxed text-muted">
          {error ?? hashError}
        </p>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        <input
          type="email"
          className="field min-w-64 flex-1"
          placeholder="you@example.com"
          value={email}
          autoComplete="email"
          aria-label="Email address"
          onChange={(e) => setEmail(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void send();
            }
          }}
        />
        <button
          type="button"
          disabled={busy || !email.trim()}
          onClick={() => void send()}
          className="rounded-lg bg-accent px-5 py-2.5 text-sm font-semibold text-accent-fg transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-45"
        >
          {busy ? "Sending, this takes a moment..." : "Send link"}
        </button>
      </div>

      {busy && (
        <p className="mt-3 text-sm leading-relaxed text-muted">
          Your email provider is being asked to send it now, which takes a few seconds. Please
          do not press the button again &mdash; a second link cancels the first.
        </p>
      )}

      {failure && (
        <p className="mt-3 rounded-lg bg-bad-soft px-3 py-2 text-sm text-bad">{failure}</p>
      )}

      <p className="mt-4 text-xs leading-relaxed text-faint">
        Private tool, shared between a few people. Your profile and saved jobs live in your
        account; your name, phone number and Google AI key stay on the device you are using and
        are never sent to our server.
      </p>
    </section>
  );
}
