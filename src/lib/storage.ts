"use client";

import { useSyncExternalStore } from "react";
import { DEFAULT_FORM, type FormState } from "./form";
import type { StoredProfile } from "./profile/types";
import type { Job } from "./types";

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
  hidden: "jobsifter.hidden.v1",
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
} as const;

export const DAILY_CALL_ESTIMATE = 33;

export interface StoreSnapshot {
  /** Job ids surfaced by an earlier search. */
  seen: Set<string>;
  hidden: Set<string>;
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
  const log = read<CallLog>(KEYS.calls, { day: today(), count: 0 });
  const gemini = read<CallLog>(KEYS.geminiRequests, { day: today(), count: 0 });
  return {
    seen: new Set(Object.keys(read<Record<string, number>>(KEYS.seen, {}))),
    hidden: new Set(read<string[]>(KEYS.hidden, [])),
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

export function toggleHidden(id: string): void {
  const hidden = new Set(read<string[]>(KEYS.hidden, []));
  if (hidden.has(id)) hidden.delete(id);
  else hidden.add(id);
  write(KEYS.hidden, [...hidden]);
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
