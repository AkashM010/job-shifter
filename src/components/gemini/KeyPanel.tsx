"use client";

import { useCallback, useState } from "react";
import { testKey } from "@/lib/gemini/client";
import { GEMINI } from "@/lib/gemini/config";
import { clearGeminiKey, saveGeminiKey, useJobStore } from "@/lib/storage";

/**
 * Step two of phase 2 (PRD §08).
 *
 * "This screen is the single point where a non-technical person can give up, so
 * it gets more care than any other part of the tool." Hence: say what is about
 * to happen, one paste box, a Test key button that answers immediately, and a
 * plain sentence about where the key went.
 *
 * The test makes a REAL call to the exact model screening will use, so a
 * retired or unavailable model surfaces here rather than halfway through
 * someone's first search.
 */
export default function KeyPanel() {
  const { geminiKey, geminiModel, geminiRequestsToday } = useJobStore();
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [open, setOpen] = useState(false);

  const runTest = useCallback(async () => {
    const key = draft.trim();
    if (!key) return;
    setBusy(true);
    setMessage(null);
    try {
      const result = await testKey(key);
      setMessage({ ok: result.ok, text: result.message });
      if (result.ok && result.model) {
        saveGeminiKey(key, result.model);
        setDraft("");
        setOpen(false);
      }
    } catch {
      setMessage({ ok: false, text: "Could not reach Google. Check your connection." });
    } finally {
      setBusy(false);
    }
  }, [draft]);

  /* ---------- connected ---------- */
  if (geminiKey && !open) {
    return (
      <section className="rounded-xl border border-border bg-surface p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">
              Your Google AI key{" "}
              <span className="ml-1 rounded bg-good-soft px-1.5 py-0.5 text-xs font-medium text-good">
                Connected
              </span>
            </h2>
            <p className="mt-1 text-sm text-muted">
              Screening with <span className="font-mono text-xs">{geminiModel}</span> &middot;{" "}
              {geminiRequestsToday} request{geminiRequestsToday === 1 ? "" : "s"} from this browser
              today.{" "}
              <a
                href={GEMINI.studioUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="underline underline-offset-2 hover:text-text"
              >
                Check your live quota
              </a>
              .
            </p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="rounded-lg border border-border-strong px-3 py-1.5 text-sm text-muted hover:border-accent hover:text-accent"
            >
              Replace
            </button>
            <button
              type="button"
              onClick={() => {
                clearGeminiKey();
                setMessage(null);
              }}
              className="rounded-lg px-3 py-1.5 text-sm text-faint hover:text-bad"
            >
              Disconnect
            </button>
          </div>
        </div>
      </section>
    );
  }

  /* ---------- setup ---------- */
  return (
    <section className="rounded-xl border border-border bg-surface p-5 sm:p-6">
      <h2 className="text-base font-semibold">Connect your Google AI key</h2>
      <p className="mt-1.5 text-sm leading-relaxed text-muted">
        You will need a free key from Google. It takes about two minutes and costs nothing &mdash;
        no card required. It is yours, it stays in this browser, and it spends only your own
        allowance.
      </p>

      <ol className="mt-4 space-y-2 text-sm leading-relaxed text-muted">
        <li>
          <strong className="text-text">1.</strong> Open{" "}
          <a
            href={GEMINI.studioUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-accent underline underline-offset-2"
          >
            Google AI Studio
          </a>{" "}
          and sign in with a Google account.
        </li>
        <li>
          <strong className="text-text">2.</strong> Press{" "}
          <span className="font-medium text-text">Create API key</span>, then copy the key it
          shows you.
        </li>
        <li>
          <strong className="text-text">3.</strong> Paste it below and press{" "}
          <span className="font-medium text-text">Test key</span>.
        </li>
      </ol>

      <div className="mt-4 flex flex-wrap gap-2">
        <input
          type="password"
          className="field flex-1 min-w-64 font-mono text-sm"
          placeholder="Paste your key here"
          value={draft}
          autoComplete="off"
          spellCheck={false}
          aria-label="Google AI API key"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void runTest();
            }
          }}
        />
        <button
          type="button"
          disabled={busy || !draft.trim()}
          onClick={() => void runTest()}
          className="rounded-lg bg-accent px-5 py-2.5 text-sm font-semibold text-accent-fg transition-colors hover:bg-accent-hover disabled:opacity-45"
        >
          {busy ? "Checking..." : "Test key"}
        </button>
        {geminiKey && (
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              setDraft("");
              setMessage(null);
            }}
            className="rounded-lg px-3 py-2.5 text-sm text-faint hover:text-text"
          >
            Cancel
          </button>
        )}
      </div>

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
        Saved in this browser only &mdash; we never see it, and it is never sent to our server. If
        you clear your browser data you will paste it again. The test makes one real call to{" "}
        <span className="font-mono">{GEMINI.screeningModel}</span>, the same model your searches
        will use.
      </p>
    </section>
  );
}
