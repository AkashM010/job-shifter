"use client";

import { useState } from "react";
import { estimateScreening } from "@/lib/gemini/run";
import { plural } from "@/lib/format";

/**
 * Asks before spending a quarter of an hour and a chunk of the day's AI
 * allowance.
 *
 * A five-title search returns two hundred postings from a button whose label
 * only mentioned Adzuna calls. Scoring them all is ~200 AI requests and, at the
 * free tier's 15-a-minute ceiling, about sixteen minutes — a cost forty times
 * larger than the one disclosed, arriving with no warning.
 *
 * The rate limit is the wall, not our concurrency, so this cannot be made fast.
 * It can only be made a choice.
 *
 * The subset is taken from the top of the list, which is ordered newest-first
 * (`sort_by=date` at the feed, `sortByDate` after merging). That is worth
 * saying out loud: it is the most RECENT n, not the best n. Nothing knows which
 * are best until they have been scored, so a strong match posted three weeks
 * ago sits outside any subset the user picks.
 */
export default function ScreeningGate({
  count,
  alreadyScored,
  defaultSome,
  onScoreSome,
  onScoreAll,
  onSkip,
}: {
  count: number;
  /** Scored in an earlier batch of this same search. */
  alreadyScored: number;
  /** Starting value for the editable subset size. */
  defaultSome: number;
  onScoreSome: (howMany: number) => void;
  onScoreAll: () => void;
  onSkip: () => void;
}) {
  const [some, setSome] = useState(Math.min(defaultSome, count));

  const all = estimateScreening(count);
  const clamped = Math.min(Math.max(some || 1, 1), count);
  const subset = estimateScreening(clamped);

  return (
    <div className="rounded-xl border border-warn bg-warn-soft p-4">
      <p className="text-sm font-medium text-text">
        {alreadyScored > 0 ? (
          <>
            {plural(count, "posting")} still unscored, after the {alreadyScored} you have already
            done. Scoring the rest would take about {all.minutes} minutes and{" "}
            {plural(all.requests, "AI request")}.
          </>
        ) : (
          <>
            {plural(count, "posting")} passed the free filters. Scoring them all against your
            resume would take about {all.minutes} minutes and{" "}
            {plural(all.requests, "AI request")}.
          </>
        )}
      </p>
      <p className="mt-1 text-sm leading-relaxed text-muted">
        Google&rsquo;s free tier allows about 15 requests a minute, so this is a waiting time we
        cannot shorten &mdash; only choose. You can score more afterwards.
      </p>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => onScoreSome(clamped)}
          className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accent-fg transition-colors hover:bg-accent-hover"
        >
          Score the newest
          <span className="mx-1.5 opacity-75">{clamped}</span>
          <span className="font-normal opacity-75">~{subset.minutes} min</span>
        </button>
        <input
          className="field w-20 py-2 text-sm"
          inputMode="numeric"
          aria-label="How many of the newest postings to score"
          value={some || ""}
          onChange={(e) => setSome(Number(e.target.value.replace(/[^\d]/g, "")) || 0)}
          onBlur={() => setSome(clamped)}
        />
        <button
          type="button"
          onClick={onScoreAll}
          className="rounded-lg border border-border-strong px-4 py-2 text-sm font-medium text-muted transition-colors hover:border-accent hover:text-accent"
        >
          Score the remaining {count}
          <span className="ml-1.5 text-faint">~{all.minutes} min</span>
        </button>
        <button
          type="button"
          onClick={onSkip}
          className="rounded-lg px-4 py-2 text-sm text-muted transition-colors hover:text-text"
        >
          Don&rsquo;t score &mdash; just show the list
        </button>
      </div>

      <div className="mt-2.5 space-y-1 text-xs leading-relaxed text-faint">
        <p>
          <strong className="text-muted">&ldquo;Newest&rdquo; means most recently posted</strong>{" "}
          &mdash; the list is ordered by date until it is scored. So this is the freshest{" "}
          {clamped}, not the best {clamped}: nothing knows which are the best until they have been
          read. A strong match posted three weeks ago would sit outside it.
        </p>
        <p>
          Narrowing the search is cheaper and cuts more: fewer results per country, one title
          instead of several, a shorter time window, or a city in the location box.
        </p>
      </div>
    </div>
  );
}
