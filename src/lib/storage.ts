"use client";

import { useSyncExternalStore } from "react";
import { DEFAULT_FORM, type FormState } from "./form";
import type { ScreenResult } from "./gemini/screen";
import type { StoredProfile } from "./profile/types";
import type { Job, SearchResponse } from "./types";

/**
 * Everything the user accumulates lives in their own browser. Phase 1 has no
 * accounts and no server-side history — that arrives in phase 3 (PRD §12).
 *
 * localStorage is an external store, so it is read through
 * useSyncExternalStore rather than copied into state on mount. That buys three
 * things: no cascading render on load, no hydration mismatch (the server
 * snapshot is simply the defaults), and cross-tab sync for free.
 *
 * Every access is wrapped, because private windows and blocked site data throw
 * on localStorage and a job search is not worth crashing over.
 */

const KEYS = {
  seen: "jobsifter.seen.v1",
  // v1 held ids only, which meant a hidden job could never be listed — only
  // filtered. v2 keeps the posting, the way saved and applied always have.
  hidden: "jobsifter.hidden.v2",
  hiddenLegacy: "jobsifter.hidden.v1",
  saved: "jobsifter.saved.v1",
  prefs: "jobsifter.prefs.v1",
  calls: "jobsifter.calls.v1",
  // PRD §08: the key is saved in the user's own browser and never sent to our
  // server. PRD §16: so is the profile, contact block included. Both are here,
  // deliberately, and there is no code path that puts either anywhere else.
  geminiKey: "jobsifter.gemini.key.v1",
  geminiModel: "jobsifter.gemini.model.v1",
  profile: "jobsifter.profile.v2",
  geminiRequests: "jobsifter.gemini.requests.v1",
  // Which jobs you actually applied to, and WHEN. The timestamp is the point:
  // "did I apply to this" is answered by a flag, but "where did I stop last
  // night" is only answered by an order.
  applied: "jobsifter.applied.v1",
  // The last search and its fit scores. Kept apart from each other on purpose
  // — see StoredRun.
  lastRun: "jobsifter.lastrun.v1",
  lastScores: "jobsifter.lastscores.v1",
} as const;

export const DAILY_CALL_ESTIMATE = 33;

export interface StoreSnapshot {
  /** Job ids surfaced by an earlier search. */
  seen: Set<string>;
  /** Every hidden id, including ones stored before the posting was kept. This
   *  is what the filters test, so nothing hidden stops being hidden. */
  hidden: Set<string>;
  /** The hidden postings themselves, for the Hidden tab. A legacy id with no
   *  posting behind it filters but cannot be listed until it comes back in a
   *  search, at which point it is upgraded. */
  hiddenJobs: Record<string, HiddenJob>;
  saved: Record<string, Job>;
  form: FormState;
  /** Adzuna calls spent from this browser today. */
  callsToday: number;
  /** The user's own Google AI key. Never leaves this browser. */
  geminiKey: string;
  /** The model that actually answered when the key was tested — may be the
   *  fallback, if the configured screening model was unavailable. */
  geminiModel: string;
  /** Gemini requests spent from this browser today. A count, not a budget:
   *  no ceiling is assumed anywhere (PRD §14). */
  geminiRequestsToday: number;
  /** The editable profile, with the contact block that never leaves here. */
  profile: StoredProfile | null;
  /** Applied jobs, keyed by id. Stores the whole posting so the Applied list
   *  works without re-running the search that found it. */
  applied: Record<string, AppliedJob>;
}

export interface AppliedJob {
  job: Job;
  /** Epoch ms. Sorting by this is what tells you where you left off. */
  at: number;
}

export interface HiddenJob {
  job: Job;
  /** Epoch ms, so the Hidden tab reads newest-first like Applied does. */
  at: number;
}

/* ---------- raw access ---------- */

function read<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or unavailable. The search still works; history just will
    // not survive a reload.
  }
  invalidate();
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

interface CallLog {
  day: string;
  count: number;
}

/* ---------- snapshot, cached so the identity stays stable ---------- */

const SERVER_SNAPSHOT: StoreSnapshot = {
  seen: new Set(),
  hidden: new Set(),
  hiddenJobs: {},
  saved: {},
  form: DEFAULT_FORM,
  callsToday: 0,
  geminiKey: "",
  geminiModel: "",
  geminiRequestsToday: 0,
  profile: null,
  applied: {},
};

let cache: StoreSnapshot | null = null;
const listeners = new Set<() => void>();

function build(): StoreSnapshot {
  const hiddenJobs = read<Record<string, HiddenJob>>(KEYS.hidden, {});
  const log = read<CallLog>(KEYS.calls, { day: today(), count: 0 });
  const gemini = read<CallLog>(KEYS.geminiRequests, { day: today(), count: 0 });
  return {
    seen: new Set(Object.keys(read<Record<string, number>>(KEYS.seen, {}))),
    hidden: new Set([
      ...Object.keys(hiddenJobs),
      ...read<string[]>(KEYS.hiddenLegacy, []),
    ]),
    hiddenJobs,
    saved: read<Record<string, Job>>(KEYS.saved, {}),
    form: { ...DEFAULT_FORM, ...read<Partial<FormState>>(KEYS.prefs, {}) },
    callsToday: log.day === today() ? log.count : 0,
    geminiKey: read<string>(KEYS.geminiKey, ""),
    geminiModel: read<string>(KEYS.geminiModel, ""),
    geminiRequestsToday: gemini.day === today() ? gemini.count : 0,
    profile: read<StoredProfile | null>(KEYS.profile, null),
    applied: read<Record<string, AppliedJob>>(KEYS.applied, {}),
  };
}

function invalidate(): void {
  cache = null;
  for (const listener of listeners) listener();
}

function getSnapshot(): StoreSnapshot {
  if (cache === null) cache = build();
  return cache;
}

function getServerSnapshot(): StoreSnapshot {
  return SERVER_SNAPSHOT;
}

function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);
  // Another tab writing the same keys should update this one too.
  window.addEventListener("storage", invalidate);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", invalidate);
  };
}

export function useJobStore(): StoreSnapshot {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

/* ---------- mutators ---------- */

export function markSeen(ids: string[]): void {
  if (ids.length === 0) return;
  const store = read<Record<string, number>>(KEYS.seen, {});
  const now = Date.now();
  for (const id of ids) store[id] = now;
  write(KEYS.seen, store);
}

export function clearSeen(): void {
  write(KEYS.seen, {});
}

/**
 * Hides a posting, or unhides it if it is already hidden.
 *
 * Takes the whole posting rather than an id because hiding used to be a
 * one-way trip into a set of ids: the job could be filtered out for good but
 * never listed, so there was nowhere to go and undo it. Saved and applied have
 * always kept the posting; this now matches them.
 */
export function toggleHidden(job: Job): void {
  const hiddenJobs = read<Record<string, HiddenJob>>(KEYS.hidden, {});
  if (hiddenJobs[job.id]) {
    unhide(job.id);
    return;
  }
  hiddenJobs[job.id] = { job, at: Date.now() };
  write(KEYS.hidden, hiddenJobs);
  dropLegacyHidden(job.id);
}

/** Puts a posting back. Only the id is needed, so this works from the rejected
 *  list, where the posting itself is not to hand. */
export function unhide(id: string): void {
  const hiddenJobs = read<Record<string, HiddenJob>>(KEYS.hidden, {});
  delete hiddenJobs[id];
  write(KEYS.hidden, hiddenJobs);
  dropLegacyHidden(id);
}

/** Whether a posting is hidden right now, read fresh rather than from a render. */
export function currentlyHidden(id: string): boolean {
  return Boolean(read<Record<string, HiddenJob>>(KEYS.hidden, {})[id]);
}

export function clearHidden(): void {
  write(KEYS.hidden, {});
  write(KEYS.hiddenLegacy, []);
}

/** Ids hidden before v2 kept the posting. They still filter, so they are only
 *  removed when the same job is hidden or unhidden through the new store. */
function dropLegacyHidden(id: string): void {
  const legacy = read<string[]>(KEYS.hiddenLegacy, []);
  if (!legacy.includes(id)) return;
  write(KEYS.hiddenLegacy, legacy.filter((value) => value !== id));
}

export function toggleSaved(job: Job): void {
  const saved = read<Record<string, Job>>(KEYS.saved, {});
  if (saved[job.id]) delete saved[job.id];
  else saved[job.id] = job;
  write(KEYS.saved, saved);
}

export function saveForm(form: FormState): void {
  write(KEYS.prefs, form);
}

/**
 * A local tally of Adzuna calls spent from this browser today. The real
 * allowance (~1,000/month, roughly 33/day) is one shared pool across everyone
 * using the tool, so this is a personal estimate rather than the whole truth —
 * the UI says as much.
 */
export function recordCalls(count: number): void {
  const log = read<CallLog>(KEYS.calls, { day: today(), count: 0 });
  const current = log.day === today() ? log.count : 0;
  write(KEYS.calls, { day: today(), count: current + count });
}

/** The history as it stands right now, for freezing before results render. */
export function currentSeenIds(): Set<string> {
  return new Set(getSnapshot().seen);
}

/* ---------- Gemini key and resume, browser-only by design ---------- */

export function saveGeminiKey(key: string, model: string): void {
  write(KEYS.geminiKey, key.trim());
  write(KEYS.geminiModel, model);
}

export function clearGeminiKey(): void {
  write(KEYS.geminiKey, "");
  write(KEYS.geminiModel, "");
}

/** A tally, never compared against a ceiling — see GEMINI config. */
export function recordGeminiRequests(count: number): void {
  if (count <= 0) return;
  const log = read<CallLog>(KEYS.geminiRequests, { day: today(), count: 0 });
  const current = log.day === today() ? log.count : 0;
  write(KEYS.geminiRequests, { day: today(), count: current + count });
}

export function saveProfile(profile: StoredProfile): void {
  write(KEYS.profile, profile);
}

export function clearProfile(): void {
  write(KEYS.profile, null);
}

/* ---------- applied ---------- */

/**
 * Marks or unmarks a job as applied to.
 *
 * The timestamp is not decoration. The problem this solves is coming back after
 * a break and not knowing which one you stopped on — a flag cannot answer that,
 * an order can.
 */
export function toggleApplied(job: Job): void {
  const applied = read<Record<string, AppliedJob>>(KEYS.applied, {});
  if (applied[job.id]) delete applied[job.id];
  else applied[job.id] = { job, at: Date.now() };
  write(KEYS.applied, applied);
}

export function clearApplied(): void {
  write(KEYS.applied, {});
}

/* ---------- the last search, so a refresh does not throw it away ---------- */

/**
 * The last search and everything derived from it.
 *
 * Results used to live in React state alone, so a refresh discarded postings
 * that cost part of a shared ~33-a-day Adzuna allowance to fetch and, once
 * scored, a quarter of an hour of AI time to judge. Nothing on screen said so.
 *
 * PHASE 3 REPLACES THIS with the server-side history of PRD §16, which also
 * survives clearing browser data and works across devices. The shape here is
 * deliberately the shape that moves: a run, its scores, and the fingerprint
 * that says whether those scores still describe the person reading them.
 *
 * Scores are stored under a SEPARATE key rather than inside the run. The run
 * is written once and can be a megabyte; the scores are written repeatedly as
 * they arrive and are a few tens of kilobytes. Together they would mean
 * re-serialising the whole posting list every few seconds.
 */
export interface StoredRun {
  response: SearchResponse;
  /** The titles that produced it. */
  whats: string[];
  /** Epoch ms, so the restored view can say how old it is. */
  at: number;
  /**
   * The masked profile text the scores were computed against (lib/profile/masked).
   * Different text means the scores judged a different candidate — a fit of 78
   * against a two-year profile is not a fit of 78 once you say you have five.
   * Stored so a restored run can SAY it is stale rather than quietly showing
   * old numbers as current ones.
   */
  profileFingerprint: string;
  /**
   * The history as it stood when this run landed. Restoring it means the list
   * filters exactly as it did before the refresh, instead of dissolving as the
   * postings being read get recorded as seen.
   */
  seen: string[];
}

/**
 * One fit score, and what it was judged against.
 *
 * Kept per POSTING rather than per search: the answer to "how well does this
 * job fit you" does not depend on which search surfaced it, so a later search
 * for a different title still shows a score already paid for, and the model is
 * never asked the same question twice.
 *
 * The fingerprint is per score for the same reason it is per row in the
 * database: after editing a profile you re-score some postings and not others,
 * and one shared fingerprint would have to call the new ones stale or the old
 * ones current. Each score answers for itself.
 */
export interface StoredScore {
  jobId: string;
  result: ScreenResult;
  /** The masked profile text the model was given. */
  fingerprint: string;
  /** Epoch ms. Used to decide what to drop when the cap is reached. */
  at: number;
}

export interface LastRun {
  run: StoredRun | null;
  /** Every score this browser knows, not only the current search's. */
  scores: StoredScore[];
}

/** Stable identity for the server render and for "nothing stored". */
const NO_RUN: LastRun = { run: null, scores: [] };

/**
 * How many scores to keep. Roughly a fortnight of heavy use at a few hundred
 * postings a day, and about a megabyte — comfortably inside a storage quota
 * while still meaning you almost never pay for the same posting twice.
 */
const MAX_SCORES = 3_000;

let runCache: LastRun | null = null;
const runListeners = new Set<() => void>();

function buildLastRun(): LastRun {
  const run = read<StoredRun | null>(KEYS.lastRun, null);
  const scores = read<StoredScore[]>(KEYS.lastScores, []);
  // Scores outlive the run that produced them, so they are read even when
  // there is no run to show — a fresh search should find them waiting.
  if (run === null && scores.length === 0) return NO_RUN;
  return { run, scores };
}

function invalidateRun(): void {
  runCache = null;
  for (const listener of runListeners) listener();
}

function getRunSnapshot(): LastRun {
  if (runCache === null) runCache = buildLastRun();
  return runCache;
}

function subscribeRun(onChange: () => void): () => void {
  runListeners.add(onChange);
  window.addEventListener("storage", invalidateRun);
  return () => {
    runListeners.delete(onChange);
    window.removeEventListener("storage", invalidateRun);
  };
}

export function useLastRun(): LastRun {
  return useSyncExternalStore(subscribeRun, getRunSnapshot, () => NO_RUN);
}

/**
 * Whether one stored score still describes the person now using the app.
 *
 * Pure, and exported for its test. The comparison is on the masked profile
 * text itself rather than a hash, because that text IS what the model was
 * given — if it differs by a character, the model saw something else.
 */
export function isScoreStale(score: StoredScore, currentFingerprint: string): boolean {
  // A score made before any profile existed, or judged against a profile that
  // has since been deleted, has nothing to be stale against. Warning there
  // would be a false alarm the reader cannot act on.
  if (score.fingerprint === "" || currentFingerprint === "") return false;
  return score.fingerprint !== currentFingerprint;
}

/** How many of these were judged against a different profile. */
export function staleScoreCount(scores: StoredScore[], currentFingerprint: string): number {
  return scores.filter((score) => isScoreStale(score, currentFingerprint)).length;
}

/** Whether saving worked. A run too big for the quota is a fact the user has
 *  to be told, not one to swallow — see saveLastRun. */
export type SaveOutcome = "saved" | "too_large";

/**
 * Stores a run, and reports honestly when it could not.
 *
 * The size is not guessed at in advance. Browsers disagree about the quota and
 * about what counts against it, so this asks the browser by trying, and on
 * refusal DELETES any previous run rather than leaving it behind — a stale run
 * restored after a newer search would show yesterday's postings as if they
 * were today's, which is the exact failure this whole feature exists to avoid.
 */
export function saveLastRun(run: StoredRun): SaveOutcome {
  try {
    window.localStorage.setItem(KEYS.lastRun, JSON.stringify(run));
    // Scores are NOT cleared here. They are keyed by posting, not by search, so
    // a new search that turns up a job you already paid to have judged should
    // show that judgement rather than buying it again.
    invalidateRun();
    return "saved";
  } catch {
    try {
      window.localStorage.removeItem(KEYS.lastRun);
    } catch {
      // Storage is unavailable entirely. Nothing to clean up.
    }
    invalidateRun();
    return "too_large";
  }
}

/**
 * Merges scores in. Called repeatedly during a run, so it stays cheap — which
 * is why scores live under their own key rather than inside the run.
 *
 * A merge rather than a replace: these accumulate across searches, and the
 * newest answer for a posting wins because a re-score is the user deciding the
 * old one no longer applies.
 */
export function saveLastScores(incoming: StoredScore[]): void {
  const merged = new Map<string, StoredScore>();
  for (const score of read<StoredScore[]>(KEYS.lastScores, [])) merged.set(score.jobId, score);
  for (const score of incoming) merged.set(score.jobId, score);

  const kept = [...merged.values()]
    .sort((a, b) => b.at - a.at)
    .slice(0, MAX_SCORES);

  try {
    window.localStorage.setItem(KEYS.lastScores, JSON.stringify(kept));
  } catch {
    // The cap should prevent this, but a browser with almost no quota left can
    // still refuse. The scores are then lost on reload, which is a smaller
    // failure than losing the run, and the run's own message already covers it.
  }
  invalidateRun();
}

/**
 * Drops every score except the ones still worth holding.
 *
 * Scores used to accumulate across searches, which meant the account slowly
 * filled with judgements about postings nobody would ever see again. Now each
 * search keeps only what it can still show: the postings in front of you, plus
 * anything you saved, applied to or hid — those live in their own tabs and
 * would look broken without their scores.
 *
 * Returns what survived, so the caller can send exactly that to the server
 * rather than working it out twice.
 */
/**
 * The stored scores, read fresh.
 *
 * A screening run must seed itself from this rather than from a render-time
 * snapshot: a search prunes the previous run's scores milliseconds earlier, and
 * React has not re-rendered yet, so anything captured in a closure is already
 * wrong. Seeding from a stale map wrote every pruned score straight back on the
 * first flush, which is exactly the accumulation the prune exists to stop.
 */
export function currentScores(): StoredScore[] {
  return read<StoredScore[]>(KEYS.lastScores, []);
}

export function pruneScores(keep: Set<string>): StoredScore[] {
  const kept = read<StoredScore[]>(KEYS.lastScores, []).filter((score) =>
    keep.has(score.jobId),
  );
  try {
    window.localStorage.setItem(KEYS.lastScores, JSON.stringify(kept));
  } catch {
    // Strictly smaller than what was already there, so this should not fail.
  }
  invalidateRun();
  return kept;
}

export function clearLastRun(): void {
  try {
    window.localStorage.removeItem(KEYS.lastRun);
    window.localStorage.removeItem(KEYS.lastScores);
  } catch {
    // Nothing stored, nothing to remove.
  }
  invalidateRun();
}

/**
 * Forgets the history the stored run was filtered against, so clearing your
 * search history un-hides the postings it was hiding without needing a new
 * search. Without this, "Clear history" would empty the store and change
 * nothing on screen.
 */
export function clearRunSeen(): void {
  const run = read<StoredRun | null>(KEYS.lastRun, null);
  if (run === null) return;
  try {
    window.localStorage.setItem(KEYS.lastRun, JSON.stringify({ ...run, seen: [] }));
  } catch {
    // The run fit a moment ago and this is strictly smaller.
  }
  invalidateRun();
}

/* ---------- the account, from phase 3 on ---------- */

/**
 * Writes an account fetched from the server into this browser.
 *
 * The contact block is NOT part of an account and is never touched here: it
 * lives in this browser and nowhere else (PRD §07), so on a second device it is
 * simply empty. That is a device fact, not an incomplete profile — the profile
 * panel says as much rather than showing a gap.
 *
 * The Gemini key is likewise untouched, for the same reason and by the same
 * rule. Signing in on a new phone means pasting it once.
 */
export function hydrateFromAccount(account: {
  profile: Omit<StoredProfile, "contact"> | null;
  form: Partial<FormState>;
  saved: Record<string, Job>;
  applied: Record<string, AppliedJob>;
  hidden: Record<string, HiddenJob>;
  seen: string[];
  scores: StoredScore[];
  /** The account's last search, or null when it has none. */
  lastRun: StoredRun | null;
}): void {
  if (account.profile) {
    const contact = read<StoredProfile | null>(KEYS.profile, null)?.contact ?? {
      name: "",
      email: "",
      phone: "",
      location: "",
      links: [],
    };
    writeQuiet(KEYS.profile, { ...account.profile, contact });
  }
  writeQuiet(KEYS.prefs, { ...DEFAULT_FORM, ...account.form });
  writeQuiet(KEYS.saved, account.saved);
  writeQuiet(KEYS.applied, account.applied);
  writeQuiet(KEYS.hidden, account.hidden);
  writeQuiet(KEYS.hiddenLegacy, []);
  writeQuiet(
    KEYS.seen,
    Object.fromEntries(account.seen.map((id) => [id, Date.now()])),
  );
  // Scores MERGE rather than replace. A device may have scored postings the
  // account has not heard about yet — a run interrupted before its flush, or a
  // save that failed — and overwriting would throw away work already paid for.
  const merged = new Map<string, StoredScore>();
  for (const score of account.scores) merged.set(score.jobId, score);
  for (const score of read<StoredScore[]>(KEYS.lastScores, [])) {
    const incoming = merged.get(score.jobId);
    if (!incoming || score.at > incoming.at) merged.set(score.jobId, score);
  }
  writeQuiet(
    KEYS.lastScores,
    [...merged.values()].sort((a, b) => b.at - a.at).slice(0, MAX_SCORES),
  );

  /**
   * The last search, newest wins.
   *
   * Compared by age rather than taken on faith: this device may have searched
   * since the account was last written — a push that failed, or one still in
   * flight — and overwriting a newer local run with an older stored one would
   * throw away postings the user is looking at.
   */
  if (account.lastRun) {
    const local = read<StoredRun | null>(KEYS.lastRun, null);
    if (!local || account.lastRun.at >= local.at) {
      writeQuiet(KEYS.lastRun, account.lastRun);
    }
  }

  invalidate();
  invalidateRun();
}

/** Writes without notifying, so hydrating six keys is one render, not six. */
function writeQuiet(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Same trade as `write`: the app works, this browser just will not remember.
  }
}

/**
 * This browser's account-shaped state, for sending to the server.
 *
 * The contact block is absent by construction rather than by filtering — it is
 * never read here — which is the point: there is no line to delete by accident.
 */
export function accountSnapshot(): {
  profile: Omit<StoredProfile, "contact"> | null;
  form: FormState;
  saved: Job[];
  applied: AppliedJob[];
  hidden: HiddenJob[];
  seen: string[];
  scores: StoredScore[];
} {
  const snapshot = getSnapshot();
  const stored = snapshot.profile;
  return {
    profile: stored
      ? {
          summary: stored.summary,
          yearsExperience: stored.yearsExperience,
          seniority: stored.seniority,
          jobTitles: stored.jobTitles,
          skills: stored.skills,
          locations: stored.locations,
          remotePreference: stored.remotePreference,
          source: stored.source,
          maskedResumeText: stored.maskedResumeText,
        }
      : null,
    form: snapshot.form,
    saved: Object.values(snapshot.saved),
    applied: Object.values(snapshot.applied),
    hidden: Object.values(snapshot.hiddenJobs),
    seen: [...snapshot.seen],
    scores: read<StoredScore[]>(KEYS.lastScores, []),
  };
}

/**
 * The last search as the account should hold it, or null when there is none.
 *
 * Separate from `accountSnapshot` on purpose. This is the one large thing —
 * nine hundred postings and their rejected pile is megabytes — and it changes
 * only when a search runs, so it must not ride along on the debounced save that
 * follows every Save, Hide or profile edit.
 */
export function lastRunForAccount(): StoredRun | null {
  return read<StoredRun | null>(KEYS.lastRun, null);
}

/** True when this browser holds anything worth carrying into an account. */
export function hasLocalData(): boolean {
  const snapshot = getSnapshot();
  return Boolean(
    snapshot.profile ||
      Object.keys(snapshot.saved).length > 0 ||
      Object.keys(snapshot.applied).length > 0 ||
      Object.keys(snapshot.hiddenJobs).length > 0 ||
      snapshot.seen.size > 0,
  );
}

/**
 * Clears everything that syncs to an account, and nothing else.
 *
 * This exists for the "Start fresh" answer to the carry-over question. It has
 * to genuinely clear, because sync sends the whole snapshot: leaving the data
 * in place and merely declining to push it would upload it anyway on the next
 * change, which would make the button a lie.
 *
 * The Google AI key is NOT touched — it is per device, never part of an
 * account, and losing it would mean pasting it again for no reason.
 */
export function clearSyncedLocalData(): void {
  writeQuiet(KEYS.profile, null);
  writeQuiet(KEYS.saved, {});
  writeQuiet(KEYS.applied, {});
  writeQuiet(KEYS.hidden, {});
  writeQuiet(KEYS.hiddenLegacy, []);
  writeQuiet(KEYS.seen, {});
  writeQuiet(KEYS.prefs, DEFAULT_FORM);
  writeQuiet(KEYS.lastScores, []);
  clearLastRun();
}
