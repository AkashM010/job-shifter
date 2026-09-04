"use client";

import { useCallback, useState } from "react";
import { browserSupabase } from "@/lib/supabase/client";
import { clearGeminiKey, clearSyncedLocalData } from "@/lib/storage";

/**
 * Who is signed in, where their things are kept, and the way out.
 *
 * The device line is not decoration. Two things deliberately do not follow an
 * account — the Gemini key (PRD §08) and the contact block (PRD §07) — and a
 * user who does not know that reads a fresh phone as a broken sign-in.
 */
export default function AccountBar({
  email,
  syncError,
  ownAdzunaKey,
}: {
  email: string;
  syncError: string | null;
  ownAdzunaKey: boolean;
}) {
  const [busy, setBusy] = useState(false);

  const signOut = useCallback(async () => {
    const supabase = browserSupabase();
    if (!supabase) return;
    setBusy(true);

    /**
     * Empty this browser before ending the session.
     *
     * Signing out used to end the session and leave everything else: the
     * profile, the resume text, the job lists, the scores and the key all sat
     * in localStorage waiting. Sign in as somebody else on that browser and the
     * carry-over prompt would offer to upload the PREVIOUS person's profile and
     * resume into the new account — one press from a genuine leak between two
     * accounts.
     *
     * The key goes too. It is per device by design, but a Google credential
     * left behind on a browser somebody has just signed out of is the wrong
     * default; pasting it again is a small price for a deliberate sign-out.
     */
    clearSyncedLocalData();
    clearGeminiKey();

    /**
     * `scope: "local"` — sign out THIS device only.
     *
     * Supabase defaults to `global`, which revokes the refresh token for every
     * device the account is signed in on. Pressing Sign out on a phone would
     * therefore sign the same person out of their laptop mid-search, with no
     * warning and no obvious cause. Nobody expects a sign-out button to reach
     * across devices, and this app has no reason to offer it.
     */
    await supabase.auth.signOut({ scope: "local" });
    // A full reload rather than a router refresh: signing out should leave no
    // account data in memory, and throwing the page away is the only way to be
    // sure of that. The server then renders the sign-in screen, because the
    // session cookie is gone.
    window.location.reload();
  }, []);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface-2 px-4 py-3">
        <p className="min-w-0 text-sm leading-relaxed text-muted">
          Signed in as <strong className="text-text">{email}</strong> &middot; your profile, saved
          jobs and history follow you.{" "}
          <span className="text-faint">
            Your Google AI key and your contact details stay on this device.
          </span>
          {ownAdzunaKey && (
            <>
              {" "}
              <span className="text-faint">Searches spend your own Adzuna allowance.</span>
            </>
          )}
        </p>
        <button
          type="button"
          disabled={busy}
          onClick={() => void signOut()}
          className="btn shrink-0 hover:border-bad hover:text-bad"
        >
          Sign out
        </button>
      </div>

      {syncError && (
        <p className="rounded-xl border border-warn bg-warn-soft px-4 py-3 text-sm leading-relaxed text-muted">
          <strong className="text-text">Not saved to your account.</strong> {syncError} Everything
          is still here in this browser, and the next change will try again.
        </p>
      )}
    </div>
  );
}
