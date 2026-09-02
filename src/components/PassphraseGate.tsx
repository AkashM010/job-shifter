"use client";

import { useCallback, useState, type ReactNode } from "react";
import { setUnlocked, useJobStore } from "@/lib/storage";

/**
 * The shared-passphrase screen.
 *
 * Deliberately plain, and deliberately honest about what it is: one word
 * everybody shares, so a link handed to a friend is not a link open to whoever
 * finds it. It is not a login and there are no accounts behind it.
 *
 * `required` is decided on the server and passed in, so there is no fetch on
 * load and no flash of the wrong screen. When no passphrase is configured — as
 * in local development — this renders nothing and gets out of the way.
 */
export default function PassphraseGate({
  required,
  children,
}: {
  required: boolean;
  children: ReactNode;
}) {
  const { unlocked } = useJobStore();
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = useCallback(async () => {
    if (!value.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/unlock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ passphrase: value }),
      });
      const body = (await res.json()) as { ok?: boolean; error?: string };
      if (res.ok && body.ok) {
        setUnlocked(true);
        setValue("");
        return;
      }
      setError(body.error ?? "That didn't work. Try again.");
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }, [value]);

  if (!required || unlocked) return <>{children}</>;

  return (
    <div className="mx-auto w-full max-w-md px-4 py-20">
      <h1 className="text-2xl font-semibold tracking-tight">Job Sifter</h1>
      <p className="mt-2 text-sm leading-relaxed text-muted">
        This is a private tool shared between a few people. Enter the passphrase you were given.
      </p>

      <form
        className="mt-5"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <label className="label" htmlFor="passphrase">
          Passphrase
        </label>
        <div className="flex gap-2">
          <input
            id="passphrase"
            type="password"
            className="field flex-1"
            value={value}
            autoComplete="current-password"
            autoFocus
            onChange={(e) => setValue(e.target.value)}
          />
          <button
            type="submit"
            disabled={busy || !value.trim()}
            className="shrink-0 rounded-lg bg-accent px-5 py-2.5 text-sm font-semibold text-accent-fg transition-colors hover:bg-accent-hover disabled:opacity-45"
          >
            {busy ? "Checking..." : "Enter"}
          </button>
        </div>
        {error && <p className="mt-3 rounded-lg bg-bad-soft px-3 py-2 text-sm text-bad">{error}</p>}
      </form>

      <p className="mt-6 text-xs leading-relaxed text-faint">
        Asked once per device, then remembered. This keeps the link from being usable by anyone
        who stumbles on it &mdash; it is not a login, and there are no accounts. Everything you do
        here stays in this browser.
      </p>
    </div>
  );
}
