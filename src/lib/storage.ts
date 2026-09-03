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
  // Remembers that this device has entered the shared passphrase, so a friend
  // is asked once rather than on every visit. The real check is a httpOnly
  // cookie the server sets; this only stops the gate re-rendering.
  unlocked: "jobsifter.unlocked.v1",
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
  /** This device has passed the shared passphrase gate before. */
  unlocked: boolean;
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
  unlocked: false,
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
    unlocked: read<boolean>(KEYS.unlocked, false),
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

/* ---------- the shared passphrase gate ---------- */

export function setUnlocked(value: boolean): void {
  write(KEYS.unlocked, value);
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

export interface LastRun {
  run: StoredRun | null;
  scores: ScreenResult[];
}

/** Stable identity for the server render and for "nothing stored". */
const NO_RUN: LastRun = { run: null, scores: [] };

let runCache: LastRun | null = null;
const runListeners = new Set<() => void>();

function buildLastRun(): LastRun {
  const run = read<StoredRun | null>(KEYS.lastRun, null);
  if (run === null) return NO_RUN;
  return { run, scores: read<ScreenResult[]>(KEYS.lastScores, []) };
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
 * Whether stored scores still describe the person now using the app.
 *
 * Pure, and exported for its test. The comparison is on the masked profile
 * text itself rather than a hash, because that text IS what the model was
 * given — if it differs by a character, the model saw something else.
 */
export function scoresAreStale(run: StoredRun | null, currentFingerprint: string): boolean {
  if (run === null) return false;
  // A run scored before any profile existed has nothing to be stale against.
  if (run.profileFingerprint === "" || currentFingerprint === "") return false;
  return run.profileFingerprint !== currentFingerprint;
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
    window.localStorage.removeItem(KEYS.lastScores);
    invalidateRun();
    return "saved";
  } catch {
    try {
      window.localStorage.removeItem(KEYS.lastRun);
      window.localStorage.removeItem(KEYS.lastScores);
    } catch {
      // Storage is unavailable entirely. Nothing to clean up.
    }
    invalidateRun();
    return "too_large";
  }
}

/** Scores as they accumulate. Called repeatedly during a run, so it must stay
 *  cheap — hence the separate key. */
export function saveLastScores(results: ScreenResult[]): void {
  // No run stored means nothing to attach these to, and writing them would
  // leave scores that outlive their postings.
  if (read<StoredRun | null>(KEYS.lastRun, null) === null) return;
  try {
    window.localStorage.setItem(KEYS.lastScores, JSON.stringify(results));
  } catch {
    // Scores are the small half; if even these will not fit, the run is
    // already gone and the UI has said so.
  }
  invalidateRun();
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
