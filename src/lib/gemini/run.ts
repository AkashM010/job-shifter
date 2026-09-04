import { GEMINI } from "./config";
import { GeminiError } from "./client";
import { isWorthScreening, screenJob, type ScreenResult } from "./screen";
import type { Job } from "../types";

/**
 * Screens a search's worth of postings.
 *
 * Two things this deliberately does NOT do:
 *
 * - It does not predict when the allowance runs out. There is no daily ceiling
 *   in this code, because Google no longer publishes a fixed table and any
 *   number we hardcoded would be wrong within months (PRD §14). Running out is
 *   detected from the API's own answer and reported plainly — "checked 60 of
 *   140, the rest resume tomorrow" (§07) — rather than guessed at in advance.
 *
 * - It does not spend a request on a posting too short to judge. That is the
 *   narrowing: a guaranteed "cannot tell" is not worth part of an allowance.
 */

/** A little under the ~15 RPM free-tier limit, spread evenly. */
const SPACING_MS = Math.ceil(60_000 / GEMINI.requestsPerMinute);

/**
 * How long scoring this many postings will take, and how many requests it will
 * spend. The rate limit is the wall, not our concurrency — 15 requests a minute
 * is the free tier's ceiling, so 200 postings is inescapably a quarter of an
 * hour. Callers show this BEFORE starting: a five-title search can produce two
 * hundred postings from a button whose label only mentioned Adzuna calls.
 */
export function estimateScreening(count: number): { minutes: number; requests: number } {
  return { minutes: Math.max(1, Math.round((count * SPACING_MS) / 60_000)), requests: count };
}

/**
 * How much longer a run has, using the pace it is ACTUALLY managing.
 *
 * Falls back to the planned pace only before the first posting finishes, when
 * there is nothing measured to go on. A countdown built on an assumption the
 * run is not meeting keeps promising a finish that never arrives, which is
 * worse than admitting it does not know — measured on a real key, this model
 * answered a one-word prompt in 66.8 seconds, five times the planned pace.
 *
 * Pure and exported for its test.
 */
export function minutesLeft(
  left: number,
  secondsPerJob: number | undefined,
): number {
  if (left <= 0) return 0;
  const seconds = secondsPerJob && secondsPerJob > 0
    ? left * secondsPerJob
    : (left * SPACING_MS) / 1000;
  return Math.max(1, Math.round(seconds / 60));
}

/**
 * Well above the pace the app aims for. Past this the reader is told the model
 * is slow, rather than left watching a counter that has apparently stopped.
 */
export const SLOW_SECONDS_PER_JOB = 15;

/** Above this, ask before spending. Roughly four minutes of waiting. */
export const ASK_BEFORE_SCREENING = 40;
/** How long to wait when the API says we are going too fast and gives no hint. */
const DEFAULT_BACKOFF_MS = 5_000;
const MAX_RETRIES_PER_JOB = 2;

export type RunStopReason = "finished" | "quota_exhausted" | "cancelled" | "failed";

export interface RunProgress {
  done: number;
  total: number;
  /** Set while waiting out a rate limit, so the UI can say why it paused. */
  waitingSeconds?: number;
  /**
   * Set while a posting is being retried, with the reason in plain words.
   *
   * A retry used to be invisible: the counter stopped and nothing said why,
   * which reads as a hang. Google faulting and recovering is normal and worth
   * showing rather than hiding.
   */
  retrying?: string;
  /**
   * Seconds per posting, MEASURED rather than assumed.
   *
   * The estimate used to come from the pacing constant — twelve a minute — on
   * the assumption a call takes a moment. Measured on a real key, this model
   * answered a ONE WORD prompt in 66.8 seconds. Against that, a countdown built
   * on the assumption is not merely wrong, it keeps promising a finish time
   * that never arrives, which is worse than admitting the truth.
   */
  secondsPerJob?: number;
}

export interface RunOutcome {
  results: Map<string, ScreenResult>;
  /** Postings skipped without spending a request, and why. */
  skipped: { job: Job; reason: string }[];
  stopReason: RunStopReason;
  /** Populated when stopReason is quota_exhausted or failed. */
  message?: string;
  requestsSpent: number;
  /** Set if the run had to switch models mid-flight. */
  switchedModel?: string;
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(new DOMException("Aborted", "AbortError"));
      },
      { once: true },
    );
  });

export interface RunOptions {
  jobs: Job[];
  apiKey: string;
  maskedProfile: string;
  /** From the profile, so the seniority cap can be enforced in code. */
  candidateYears: number;
  onProgress?: (progress: RunProgress) => void;
  onResult?: (result: ScreenResult) => void;
  signal?: AbortSignal;
  startingModel?: string;
}

export async function screenAll(options: RunOptions): Promise<RunOutcome> {
  const results = new Map<string, ScreenResult>();
  const skipped: { job: Job; reason: string }[] = [];
  let requestsSpent = 0;
  // Measured pace, so the estimate reflects what is happening rather than what
  // the pacing constant hoped for.
  const runStarted = Date.now();
  const measuredPace = (completed: number) =>
    completed > 0 ? (Date.now() - runStarted) / 1000 / completed : undefined;
  let model = options.startingModel;
  let switchedModel: string | undefined;

  const worthIt: Job[] = [];
  for (const job of options.jobs) {
    if (isWorthScreening(job)) worthIt.push(job);
    else skipped.push({ job, reason: "too little posting text to judge anything from" });
  }

  const total = worthIt.length;
  let lastCallAt = 0;

  for (let index = 0; index < worthIt.length; index++) {
    const job = worthIt[index];
    if (options.signal?.aborted) {
      return { results, skipped, stopReason: "cancelled", requestsSpent, switchedModel };
    }

    // Pace ourselves rather than discovering the limit by tripping it.
    const since = Date.now() - lastCallAt;
    if (lastCallAt > 0 && since < SPACING_MS) {
      try {
        await sleep(SPACING_MS - since, options.signal);
      } catch {
        return { results, skipped, stopReason: "cancelled", requestsSpent, switchedModel };
      }
    }

    let attempt = 0;
    for (;;) {
      try {
        lastCallAt = Date.now();
        requestsSpent += 1;
        const outcome = await screenJob({
          apiKey: options.apiKey,
          maskedProfile: options.maskedProfile,
          candidateYears: options.candidateYears,
          job,
          signal: options.signal,
          preferredModel: model,
        });
        if (outcome.switchedTo) {
          model = outcome.switchedTo;
          switchedModel = outcome.switchedTo;
        }
        results.set(job.id, outcome.result);
        options.onResult?.(outcome.result);
        options.onProgress?.({
          done: index + 1,
          total,
          secondsPerJob: measuredPace(index + 1),
        });
        break;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          return { results, skipped, stopReason: "cancelled", requestsSpent, switchedModel };
        }
        if (!(error instanceof GeminiError)) {
          skipped.push({ job, reason: "an unexpected error while reading this one" });
          break;
        }

        // Out of allowance: stop the whole run and say how far it got. There is
        // nothing to retry, and burning through the rest would only produce the
        // same answer.
        if (error.kind === "quota_exhausted" || error.kind === "invalid_key" || error.kind === "no_access") {
          return {
            results,
            skipped,
            stopReason: "quota_exhausted",
            message:
              error.kind === "quota_exhausted"
                ? `Checked ${results.size} of ${total} postings before your free allowance ran out. The rest can resume once it resets — check the live figure in AI Studio.`
                : error.message,
            requestsSpent,
            switchedModel,
          };
        }

        if (error.kind === "rate_limited" && attempt < MAX_RETRIES_PER_JOB) {
          attempt += 1;
          const waitMs = (error.retryAfter ? error.retryAfter * 1000 : DEFAULT_BACKOFF_MS) * attempt;
          options.onProgress?.({
            done: index,
            total,
            waitingSeconds: Math.ceil(waitMs / 1000),
          });
          try {
            await sleep(waitMs, options.signal);
          } catch {
            return { results, skipped, stopReason: "cancelled", requestsSpent, switchedModel };
          }
          continue;
        }

        /**
         * A timeout is retried like a server fault, not treated as fatal.
         *
         * The model's speed varies enormously — a one-word prompt was measured
         * at 66.8 seconds on a real key — so one slow answer says nothing about
         * the next. Dropping the posting on the first timeout would silently
         * lose jobs from a run for a reason that often clears by itself.
         */
        if ((error.kind === "server" || error.kind === "timeout") && attempt < MAX_RETRIES_PER_JOB) {
          options.onProgress?.({
            done: index,
            total,
            secondsPerJob: measuredPace(index),
            retrying:
              error.kind === "timeout"
                ? "Google did not answer that one in time. Trying it again."
                : "Google faulted on that one. Trying it again.",
          });
          attempt += 1;
          try {
            await sleep(DEFAULT_BACKOFF_MS, options.signal);
          } catch {
            return { results, skipped, stopReason: "cancelled", requestsSpent, switchedModel };
          }
          continue;
        }

        // One posting failing is one posting's problem.
        skipped.push({ job, reason: error.message });
        options.onProgress?.({
          done: index + 1,
          total,
          secondsPerJob: measuredPace(index + 1),
        });
        break;
      }
    }
  }

  return { results, skipped, stopReason: "finished", requestsSpent, switchedModel };
}
