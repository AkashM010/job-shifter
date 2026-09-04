"use client";

import { useCallback, useState } from "react";
import { saveAdzunaKeys } from "@/lib/account/sync";

/**
 * A user's own Adzuna credentials. Optional, and kept off the main path on
 * purpose.
 *
 * WHY THIS IS COLLAPSED AND WORDED THE WAY IT IS. Adzuna's developer signup has
 * an invisible reCAPTCHA that fails without saying so, and asks for an
 * "organisation website" that a person looking for a job does not have. A
 * friend who believes this is a step they are SUPPOSED to complete gets stuck
 * on somebody else's form and stops using the tool. Nobody is ever blocked by
 * skipping it, and the copy has to say so before it says anything else.
 *
 * Unlike the Gemini key, these cannot live in the browser: Adzuna is called
 * from the server, so the server needs them. They are stored on the account,
 * readable only by their owner, and the values are never sent back down — the
 * account route reports only whether a key exists.
 */
export default function AdvancedKeys({
  hasOwnKey,
  onChanged,
}: {
  hasOwnKey: boolean;
  onChanged: () => void;
}) {
  const [appId, setAppId] = useState("");
  const [appKey, setAppKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const save = useCallback(async () => {
    if (!appId.trim() || !appKey.trim()) return;
    setBusy(true);
    setMessage(null);
    const result = await saveAdzunaKeys({ appId: appId.trim(), appKey: appKey.trim() });
    setBusy(false);
    if (result.ok) {
      setAppId("");
      setAppKey("");
      setMessage({ ok: true, text: "Saved. Your searches now spend your own allowance." });
      onChanged();
    } else {
      setMessage({ ok: false, text: result.message ?? "Those keys could not be saved." });
    }
  }, [appId, appKey, onChanged]);

  const clear = useCallback(async () => {
    setBusy(true);
    setMessage(null);
    const result = await saveAdzunaKeys(null);
    setBusy(false);
    if (result.ok) {
      setMessage({ ok: true, text: "Removed. You are back on the shared allowance." });
      onChanged();
    } else {
      setMessage({ ok: false, text: result.message ?? "Those keys could not be removed." });
    }
  }, [onChanged]);

  return (
    <details className="rounded-xl border border-border bg-surface-2">
      <summary className="cursor-pointer list-none px-4 py-3 text-sm text-muted marker:content-['']">
        <span className="mr-1.5 text-faint">&#9656;</span>
        <strong className="font-semibold text-text">Advanced</strong>
        {hasOwnKey ? " — using your own Adzuna allowance" : " — you almost certainly don't need this"}
      </summary>

      <div className="border-t border-border px-4 pb-4 pt-3">
        <p className="text-sm leading-relaxed text-muted">
          Job listings come from Adzuna on a shared allowance of about 33 searches a day between
          everyone using this tool.{" "}
          <strong className="text-text">You do not need to do anything here.</strong> If that
          allowance keeps running out before you are done, you can register your own with Adzuna
          and use it instead.
        </p>
        <p className="mt-2 text-sm leading-relaxed text-faint">
          Fair warning: their signup asks for an &ldquo;organisation website&rdquo; and has a
          robot check that fails without telling you. It is a fiddly ten minutes for a slightly
          bigger allowance, and skipping it costs you nothing.
        </p>

        {hasOwnKey ? (
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <p className="text-sm text-muted">
              <span className="rounded bg-good-soft px-1.5 py-0.5 text-xs font-medium text-good">
                Your own key is in use
              </span>{" "}
              Searches no longer draw on the shared allowance.
            </p>
            <button
              type="button"
              disabled={busy}
              onClick={() => void clear()}
              className="btn hover:border-bad hover:text-bad"
            >
              Remove it
            </button>
          </div>
        ) : (
          <div className="mt-4 space-y-2">
            <div className="flex flex-wrap gap-2">
              <input
                className="field min-w-48 flex-1 font-mono text-sm"
                placeholder="Application ID"
                value={appId}
                autoComplete="off"
                spellCheck={false}
                aria-label="Adzuna application ID"
                onChange={(e) => setAppId(e.target.value)}
              />
              <input
                type="password"
                className="field min-w-48 flex-1 font-mono text-sm"
                placeholder="Application key"
                value={appKey}
                autoComplete="off"
                spellCheck={false}
                aria-label="Adzuna application key"
                onChange={(e) => setAppKey(e.target.value)}
              />
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={busy || !appId.trim() || !appKey.trim()}
                onClick={() => void save()}
                className="btn hover:border-accent hover:text-accent"
              >
                {busy ? "Saving..." : "Use my own key"}
              </button>
              <a
                href="https://developer.adzuna.com/signup"
                target="_blank"
                rel="noopener noreferrer"
                className="text-sm font-medium text-accent underline underline-offset-2"
              >
                Adzuna signup
              </a>
            </div>
          </div>
        )}

        {message && (
          <p
            className={`mt-3 rounded-lg px-3 py-2 text-sm ${
              message.ok ? "bg-good-soft text-good" : "bg-bad-soft text-bad"
            }`}
          >
            {message.text}
          </p>
        )}

        <p className="mt-3 text-xs leading-relaxed text-faint">
          Stored on your account, not in this browser, because Adzuna is called from our server.
          Only you can read it back &mdash; and the app never sends the value to a page, only
          whether one exists.
        </p>
      </div>
    </details>
  );
}
