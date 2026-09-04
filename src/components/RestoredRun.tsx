"use client";

import { formatAgo, plural } from "@/lib/format";

/**
 * Says that what is on screen came out of storage rather than off the wire,
 * and — separately — whether the fit scores on it still describe the person
 * reading them.
 *
 * Both exist for the same reason as the grey "Not stated — check posting"
 * badge (PRD §09): old data presented without a date reads as current data.
 * A restored list is genuinely useful — it saved the Adzuna calls and the
 * minutes of scoring — but only if nobody mistakes it for a fresh search.
 *
 * The scores are still SHOWN when they are stale. Hiding them would throw away
 * work that was paid for; the answer is to label them, not to delete them.
 */
export default function RestoredRun({
  at,
  whats,
  restored,
  staleCount,
  scoredCount,
  onDiscard,
}: {
  at: number;
  whats: string[];
  restored: boolean;
  /** How many stored scores were judged against an earlier profile. */
  staleCount: number;
  scoredCount: number;
  onDiscard: () => void;
}) {
  const titles = whats.length > 0 ? whats.join(", ") : "your last search";

  return (
    <div className="space-y-2">
      {restored && (
        <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-border bg-surface-2 px-4 py-3">
          <p className="min-w-0 text-sm leading-relaxed text-muted">
            Showing <strong className="text-text">{titles}</strong> from {formatAgo(at)} — kept so
            a refresh does not spend the API calls or the scoring time again. Search again for
            newer postings.
          </p>
          <button
            type="button"
            onClick={onDiscard}
            className="btn shrink-0 hover:border-accent hover:text-accent"
          >
            Clear results
          </button>
        </div>
      )}

      {staleCount > 0 && (
        <div className="rounded-xl border border-warn bg-warn-soft px-4 py-3">
          <p className="text-sm font-medium text-text">
            Your profile has changed since {staleCount === 1 ? "one of these was" : "some of these were"} scored.
          </p>
          <p className="mt-1 text-sm leading-relaxed text-muted">
            {plural(staleCount, "fit score")} {staleCount === 1 ? "was" : "were"} judged against an
            earlier version of your profile, so {staleCount === 1 ? "it is" : "they are"} out of
            date. Score again to refresh {staleCount === 1 ? "it" : "them"}
            {scoredCount > staleCount
              ? ` — the other ${plural(scoredCount - staleCount, "score")} still match.`
              : "."}
          </p>
        </div>
      )}
    </div>
  );
}
