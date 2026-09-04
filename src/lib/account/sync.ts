"use client";

import { accountSnapshot, hydrateFromAccount, lastRunForAccount } from "../storage";
import type { AppliedJob, HiddenJob, StoredRun, StoredScore } from "../storage";
import type { FormState } from "../form";
import type { Job } from "../types";

/**
 * Moving the account between this browser and the server.
 *
 * The whole account is one object in both directions. It is small — a profile,
 * a settings blob and a few hundred job rows — it is read once on load and
 * written by a single client, and per-table calls would mean six round trips
 * and six ways to end up half-saved.
 *
 * WHAT NEVER TRAVELS: the contact block and the Gemini key. Neither appears in
 * `accountSnapshot`, so there is no line here to delete by mistake, and the
 * server has no column to put them in either (see the migration).
 */

export interface LoadedAccount {
  email: string;
  profile: {
    summary: string;
    yearsExperience: number;
    seniority: string;
    jobTitles: string[];
    skills: string[];
    locations: string[];
    remotePreference: string;
    source: string;
    resumeText: string;
  } | null;
  settings: { form: Partial<FormState> };
  hasOwnAdzunaKey: boolean;
  saved: { jobId: string; job: Job; at: number }[];
  applied: { jobId: string; job: Job; at: number }[];
  hidden: { jobId: string; job: Job; at: number }[];
  seen: string[];
  /**
   * Fit scores, keyed by posting.
   *
   * These sync where the search results themselves do not, because they are the
   * expensive half: two hundred postings is two hundred Gemini requests and a
   * quarter of an hour, and unlike a listing the answer does not go stale on
   * its own. A phone that had to re-score would be paying twice for the same
   * question.
   */
  scores: StoredScore[];
  /**
   * The last search, so another device shows the same page rather than an empty
   * one — the same postings in the same order, with the same rejected pile
   * explaining what was filtered out.
   */
  lastRun: StoredRun | null;
}

/**
 * How large a run may be before we decline to sync it.
 *
 * A serverless request body is capped a little above 4 MB, and a search can
 * legitimately return nine hundred postings. Rather than let the save fail
 * somewhere in the platform with an error nobody can act on, this refuses
 * first and says so — the run is still in this browser and still on screen.
 */
const MAX_RUN_BYTES = 3_000_000;

export type LoadResult =
  | { status: "ok"; account: LoadedAccount }
  | { status: "signed_out" }
  | { status: "unconfigured" }
  | { status: "error"; message: string };

export async function loadAccount(signal?: AbortSignal): Promise<LoadResult> {
  let res: Response;
  try {
    res = await fetch("/api/account", { signal, cache: "no-store" });
  } catch {
    return { status: "error", message: "Could not reach your account. Check your connection." };
  }
  if (res.status === 401) return { status: "signed_out" };
  if (res.status === 503) return { status: "unconfigured" };
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    return { status: "error", message: body.error ?? "Your account could not be loaded." };
  }
  return { status: "ok", account: (await res.json()) as LoadedAccount };
}

/** True when the account has enough of a profile to greet somebody with. */
export function accountHasProfile(account: LoadedAccount): boolean {
  const profile = account.profile;
  if (!profile) return false;
  return (
    profile.summary.trim().length > 0 ||
    profile.skills.length > 0 ||
    profile.jobTitles.length > 0
  );
}

/** Writes a loaded account into this browser, contact block and key untouched. */
export function applyAccount(account: LoadedAccount): void {
  const byId = <T extends { jobId: string }>(items: T[]) =>
    Object.fromEntries(items.map((item) => [item.jobId, item]));

  hydrateFromAccount({
    profile: account.profile
      ? {
          summary: account.profile.summary,
          yearsExperience: account.profile.yearsExperience,
          seniority: account.profile.seniority,
          jobTitles: account.profile.jobTitles,
          skills: account.profile.skills,
          locations: account.profile.locations,
          remotePreference: account.profile
            .remotePreference as StoredRemote,
          source: account.profile.source === "ai" ? "ai" : "manual",
          maskedResumeText: account.profile.resumeText,
        }
      : null,
    form: account.settings.form,
    saved: Object.fromEntries(account.saved.map((item) => [item.jobId, item.job])),
    applied: byId(account.applied) as unknown as Record<string, AppliedJob>,
    hidden: byId(account.hidden) as unknown as Record<string, HiddenJob>,
    seen: account.seen,
    scores: account.scores ?? [],
    lastRun: account.lastRun ?? null,
  });
}

type StoredRemote = "remote" | "hybrid" | "onsite" | "unstated";

/**
 * Sends this browser's account state up.
 *
 * Fire and forget from the caller's point of view — a failed save must never
 * block a search or lose what is on screen, because everything is still in
 * localStorage and the next change will try again. The one thing it does not do
 * is fail silently forever: the caller is told, and says so once.
 */
export async function pushAccount(signal?: AbortSignal): Promise<{ ok: boolean; message?: string }> {
  const snapshot = accountSnapshot();
  const body = {
    profile: snapshot.profile
      ? {
          summary: snapshot.profile.summary,
          yearsExperience: snapshot.profile.yearsExperience,
          seniority: snapshot.profile.seniority,
          jobTitles: snapshot.profile.jobTitles,
          skills: snapshot.profile.skills,
          locations: snapshot.profile.locations,
          remotePreference: snapshot.profile.remotePreference,
          source: snapshot.profile.source,
          resumeText: snapshot.profile.maskedResumeText,
        }
      : undefined,
    settings: { form: snapshot.form },
    saved: snapshot.saved.map((job) => ({ jobId: job.id, job, at: Date.now() })),
    applied: snapshot.applied.map((entry) => ({ jobId: entry.job.id, job: entry.job, at: entry.at })),
    hidden: snapshot.hidden.map((entry) => ({ jobId: entry.job.id, job: entry.job, at: entry.at })),
    seen: snapshot.seen,
    scores: snapshot.scores,
    /**
     * "I have read this account, so an empty list from me is a real deletion."
     *
     * pushAccount is only ever called once the client has hydrated, so this is
     * always true here. It exists so the server can refuse a request that does
     * NOT say it — a future client, a replayed request, a bug — rather than
     * silently emptying somebody's saved jobs.
     */
    hydrated: true,
  };

  try {
    const res = await fetch("/api/account", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
    if (res.ok) return { ok: true };
    const failure = (await res.json().catch(() => ({}))) as { error?: string };
    return { ok: false, message: failure.error ?? "Your account could not be saved." };
  } catch {
    return { ok: false, message: "Could not reach your account to save changes." };
  }
}

/**
 * Sends the last search up, or clears it.
 *
 * Called when a search finishes and when the results are cleared — never on the
 * debounced save, because this is the only part of an account measured in
 * megabytes. Pass null to clear: pressing "Clear results" is a decision about
 * the account, not a local tidy-up on one device.
 */
export async function pushLastRun(
  run: StoredRun | null | "current",
  /**
   * The scores that survived pruning, sent as a REPLACEMENT rather than a
   * merge. Passing them here is what deletes the previous search's scores from
   * the account — without it they would accumulate, because the normal save
   * path only ever adds.
   */
  scores?: StoredScore[],
): Promise<{ ok: boolean; message?: string }> {
  const payload = run === "current" ? lastRunForAccount() : run;

  if (payload) {
    const size = JSON.stringify(payload).length;
    if (size > MAX_RUN_BYTES) {
      return {
        ok: false,
        message: `That search is too large to sync to your account (${Math.round(size / 1_000_000)} MB). It is still here on this device. A smaller "Results per country" would fit.`,
      };
    }
  }

  try {
    const res = await fetch("/api/account", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        scores === undefined
          ? { lastRun: payload }
          : { lastRun: payload, scores, replaceScores: true },
      ),
    });
    if (res.ok) return { ok: true };
    const failure = (await res.json().catch(() => ({}))) as { error?: string };
    return { ok: false, message: failure.error ?? "That search could not be saved to your account." };
  } catch {
    return { ok: false, message: "Could not reach your account to save that search." };
  }
}

/** Stores a user's own Adzuna credentials, or clears them with null. */
export async function saveAdzunaKeys(
  keys: { appId: string; appKey: string } | null,
): Promise<{ ok: boolean; message?: string }> {
  try {
    const res = await fetch("/api/account", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ settings: { adzuna: keys } }),
    });
    if (res.ok) return { ok: true };
    const failure = (await res.json().catch(() => ({}))) as { error?: string };
    return { ok: false, message: failure.error ?? "Those keys could not be saved." };
  } catch {
    return { ok: false, message: "Could not reach your account." };
  }
}
