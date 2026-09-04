"use client";

import { browserSupabase } from "../supabase/client";

/**
 * One search at a time, per account.
 *
 * An account holds ONE last search and the scores belonging to it, so two
 * devices searching at once fight: the second overwrites the first's run and
 * prunes its scores, while the first carries on showing a page that has already
 * been replaced. That cost a real run of 129 scored postings, with no warning
 * and nothing on screen to explain it afterwards.
 *
 * So a search takes a lock and the other device is told what is running.
 *
 * NOT A SECURITY BOUNDARY. It coordinates one person's two devices. Accounts
 * are kept apart by row level security; this is only about not tripping over
 * yourself.
 */

const DEVICE_KEY = "jobsifter.device.v1";

/**
 * A stable id for this browser.
 *
 * Per device rather than per tab, so reloading mid-scoring reclaims your own
 * lock instead of locking yourself out of it.
 */
export function deviceId(): string {
  try {
    const existing = window.localStorage.getItem(DEVICE_KEY);
    if (existing) return existing;
    const fresh = crypto.randomUUID();
    window.localStorage.setItem(DEVICE_KEY, fresh);
    return fresh;
  } catch {
    // Storage blocked. A per-session id still coordinates within this tab, and
    // the heartbeat means a lock it leaves behind expires on its own.
    return "ephemeral";
  }
}

export type LockPhase = "fetching" | "scoring";

export interface LockRow {
  device_id: string;
  phase: LockPhase;
  done: number;
  total: number;
  started_at: string;
  beat_at: string;
}

export type LockResult =
  | { status: "granted" }
  /** Somebody else's device is mid-search. `held` says what it is doing. */
  | { status: "busy"; held: LockRow }
  /** No accounts on this deployment, or the call failed — never block on it. */
  | { status: "unavailable" };

/**
 * Takes the lock, or reports who has it.
 *
 * Failure returns "unavailable" rather than "busy" on purpose: a lock that
 * cannot be reached must not stop somebody searching. The worst case without it
 * is the clash this prevents; the worst case with a fail-closed lock is an app
 * that refuses to work because one table is unhappy.
 */
export async function acquireSearchLock(total = 0): Promise<LockResult> {
  const supabase = browserSupabase();
  if (!supabase) return { status: "unavailable" };

  const mine = deviceId();
  const { data, error } = await supabase.rpc("acquire_search_lock", {
    p_device: mine,
    p_phase: "fetching",
    p_total: total,
  });
  if (error || !data) return { status: "unavailable" };

  const row = data as LockRow;
  return row.device_id === mine ? { status: "granted" } : { status: "busy", held: row };
}

/** Says this device is still alive, and how far it has got. */
export async function beatSearchLock(
  phase: LockPhase,
  done: number,
  total: number,
): Promise<void> {
  const supabase = browserSupabase();
  if (!supabase) return;
  await supabase.rpc("beat_search_lock", {
    p_device: deviceId(),
    p_phase: phase,
    p_done: done,
    p_total: total,
  });
}

/** Gives the lock up. Only removes it if this device still holds it. */
export async function releaseSearchLock(): Promise<void> {
  const supabase = browserSupabase();
  if (!supabase) return;
  await supabase.rpc("release_search_lock", { p_device: deviceId() });
}

/** How long the other device has been at it, in plain words. */
export function describeLock(held: LockRow): string {
  const started = Date.parse(held.started_at);
  const minutes = Number.isFinite(started)
    ? Math.max(1, Math.round((Date.now() - started) / 60_000))
    : 1;

  if (held.phase === "scoring") {
    const progress =
      held.total > 0 ? ` — ${held.done} of ${held.total} scored so far` : "";
    return `Another device signed in to this account is scoring jobs with your Google AI key${progress}. It started ${minutes} minute${minutes === 1 ? "" : "s"} ago.`;
  }
  return `Another device signed in to this account is fetching listings from Adzuna. It started ${minutes} minute${minutes === 1 ? "" : "s"} ago.`;
}
