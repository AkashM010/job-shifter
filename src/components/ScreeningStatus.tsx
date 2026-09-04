"use client";

import type { ScreeningState } from "./JobSifter";
import { GEMINI } from "@/lib/gemini/config";
import { minutesLeft, SLOW_SECONDS_PER_JOB, type RunProgress } from "@/lib/gemini/run";
import { plural } from "@/lib/format";

/**
 * What the AI step is doing, and what it did.
 *
 * PRD §07: "the app must count usage and, when someone's daily allowance runs
 * low, say so plainly — 'Checked 60 of 140 jobs; the rest resume tomorrow' —
 * rather than failing silently or crashing."
 *
 * It never predicts the ceiling. Nothing here is derived from a published
 * limit, because Google no longer publishes one; the only source of truth is
 * the live quota in AI Studio, which is linked rather than guessed at.
 */
/**
 * How long is left, from the pace this run is actually managing.
 *
 * Falls back to the planned pace only before the first posting finishes, when
 * there is nothing measured to go on. A countdown built on an assumption that
 * the run is not meeting keeps promising a finish that never arrives — worse
 * than saying nothing.
 */
function remaining(progress: RunProgress | null): string {
  const left = (progress?.total ?? 0) - (progress?.done ?? 0);
  if (left <= 0) return "";
  return ` — about ${minutesLeft(left, progress?.secondsPerJob)} min left`;
}

export default function ScreeningStatus({
  state,
  onCancel,
}: {
  state: ScreeningState;
  onCancel: () => void;
}) {
  const { running, progress, outcome, results } = state;

  if (running) {
    const done = progress?.done ?? 0;
    const total = progress?.total ?? 0;
    const percent = total > 0 ? Math.round((done / total) * 100) : 0;
    /**
     * Well above the pace the app aims for, so the reader is told rather than
     * left watching a counter that has apparently stopped. The number comes
     * from what actually happened in this run, not from an assumption.
     */
    const slow = (progress?.secondsPerJob ?? 0) > SLOW_SECONDS_PER_JOB;

    return (
      <div className="rounded-xl border border-border bg-surface px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-sm leading-relaxed text-muted">
              {progress?.waitingSeconds
                ? `Going a bit quick for the free tier. Pausing ${progress.waitingSeconds}s, then continuing.`
                : progress?.retrying
                  ? progress.retrying
                  : `Scoring ${done} of ${total} against your resume${remaining(progress)}.`}
            </p>
            {slow && !progress?.waitingSeconds && (
              <p className="mt-1 text-sm leading-relaxed text-warn">
                Google is answering slowly right now &mdash; about{" "}
                {Math.round(progress?.secondsPerJob ?? 0)}s per job instead of the usual few.
                Nothing is wrong and nothing is lost; it is their end, not yours. Stopping keeps
                everything scored so far.
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="text-sm text-muted underline underline-offset-2 hover:text-text"
            title="Everything scored so far is kept — the rest simply stay unscored."
          >
            Stop
          </button>
        </div>
        <div className="mt-2 h-1 overflow-hidden rounded bg-surface-2">
          <div
            className="h-full bg-accent transition-[width] duration-300"
            style={{ width: `${percent}%` }}
          />
        </div>
      </div>
    );
  }

  if (!outcome) return null;

  const skippedForText = outcome.skipped.filter((s) => s.reason.includes("too little")).length;
  const skippedOther = outcome.skipped.length - skippedForText;

  const tone =
    outcome.stopReason === "quota_exhausted"
      ? "border-warn bg-warn-soft"
      : "border-border bg-surface";

  return (
    <div className={`rounded-xl border px-4 py-3 ${tone}`}>
      <p className="text-sm text-muted">
        {outcome.stopReason === "cancelled" && (
          <>Stopped early. {plural(results.size, "posting")} scored before you did.</>
        )}
        {outcome.stopReason === "finished" && (
          <>
            <strong className="text-text">{plural(results.size, "posting")} scored</strong> against
            your resume, ranked by fit.
          </>
        )}
        {outcome.stopReason === "quota_exhausted" && (
          <>
            <strong className="text-text">{outcome.message}</strong>
          </>
        )}
      </p>

      <div className="mt-1.5 space-y-1 text-xs leading-relaxed text-faint">
        {skippedForText > 0 && (
          <p>
            {plural(skippedForText, "posting")} skipped without spending a request: too little text
            to judge anything from, so the answer would have been &ldquo;cannot tell&rdquo; either
            way.
          </p>
        )}
        {skippedOther > 0 && (
          <p>{plural(skippedOther, "posting")} could not be read and were left unscored.</p>
        )}
        {outcome.switchedModel && (
          <p>
            The usual screening model was unavailable, so this ran on{" "}
            <span className="font-mono">{outcome.switchedModel}</span> instead.
          </p>
        )}
        <p>
          {plural(outcome.requestsSpent, "request")} spent.{" "}
          <a
            href={GEMINI.studioUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="underline underline-offset-2 hover:text-muted"
          >
            Check your live quota in AI Studio
          </a>{" "}
          &mdash; it is the only accurate figure.
        </p>
      </div>
    </div>
  );
}
