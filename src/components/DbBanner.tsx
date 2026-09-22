import { DB_LABEL, projectRef, supabaseConfigured } from "@/lib/supabase/config";

/**
 * Says which database this build is pointed at.
 *
 * A browser on the development project and a browser on the live project are
 * pixel-identical, and that is how a run of 129 scored postings came to be
 * destroyed by searches somebody believed were harmless. The fix is not more
 * care; it is being able to see the answer without asking.
 *
 * THE REF IS THE FACT, THE LABEL IS ONLY A CLAIM, AND THE WORDING SAYS SO.
 *   An earlier version led with the label and announced "not the live
 *   project". It could not know that. The label comes from `.env.local` and
 *   the URL comes from `.env.local`, so anyone who sets the first and forgets
 *   the second gets a banner promising safety while pointed at production —
 *   worse than no banner, because it is believed. Caught by rendering it with
 *   the label set and the live URL still in place, where it read
 *   "DEVELOPMENT DATABASE · <the live ref> · Not the live project".
 *
 *   So the project ref is what the banner asserts, because that is genuinely
 *   where the queries go. The label is reported as something the env file
 *   says, and the reader is asked to check the two agree.
 *
 * Renders nothing unless `NEXT_PUBLIC_DB_LABEL` is set, which only `.env.local`
 * should do. Silence therefore means "assume live", which is the cautious
 * reading and the safe way for this to fail.
 */
export default function DbBanner() {
  if (!supabaseConfigured() || !DB_LABEL) return null;

  const ref = projectRef();

  return (
    <div
      role="status"
      className="mb-5 rounded-md border border-warn bg-warn-soft px-3.5 py-2.5 text-sm leading-relaxed text-warn"
    >
      <p>
        Database{" "}
        <span className="font-semibold">{ref || "on a non-Supabase host"}</span>
      </p>
      <p className="mt-1 text-xs">
        Your <code>.env.local</code> calls this the <strong>{DB_LABEL}</strong> database.{" "}
        <strong>Check that ref is the one you meant</strong> — this notice repeats the label it
        was given and cannot tell whether it is true.
      </p>
    </div>
  );
}
