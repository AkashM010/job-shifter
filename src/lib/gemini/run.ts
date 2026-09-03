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
        options.onProgress?.({ done: index + 1, total });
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

        if (error.kind === "server" && attempt < MAX_RETRIES_PER_JOB) {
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
        options.onProgress?.({ done: index + 1, total });
        break;
      }
    }
  }

  return { results, skipped, stopReason: "finished", requestsSpent, switchedModel };
}
