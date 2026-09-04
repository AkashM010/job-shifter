import { NextResponse } from "next/server";
import { currentUser, serverSupabase, SIGNED_OUT_MESSAGE } from "@/lib/supabase/server";
import { supabaseConfigured, SUPABASE_MISSING_MESSAGE } from "@/lib/supabase/config";
import type { Account, AccountJob, AccountProfile, AccountSettings } from "@/lib/account/types";
import type { Job } from "@/lib/types";

/**
 * The whole account, read and written as one object.
 *
 * Deliberately not a REST surface per table. This data is small — a profile, a
 * settings blob and a few hundred job rows — it is only ever read on load and
 * written on change by a single client, and a per-table API would mean six
 * round trips and six chances to end up half-saved.
 *
 * Adzuna credentials are the one thing GET never returns. Whether a user has
 * their own is reported as a boolean; the values themselves are used by the
 * search route on the server and have no business in a browser.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface ProfileRow {
  summary: string;
  years_experience: number;
  seniority: string;
  job_titles: string[];
  skills: string[];
  locations: string[];
  remote_preference: string;
  source: string;
  resume_text: string;
}

interface JobRow {
  job_id: string;
  job: Job;
  created_at?: string;
  applied_at?: string;
  hidden_at?: string;
}

function unauthorised() {
  return NextResponse.json({ error: SIGNED_OUT_MESSAGE, signedOut: true }, { status: 401 });
}

function toJobs(rows: JobRow[] | null, stamp: keyof JobRow): AccountJob[] {
  return (rows ?? []).map((row) => ({
    jobId: row.job_id,
    job: row.job,
    at: Date.parse(String(row[stamp] ?? "")) || 0,
  }));
}

export async function GET() {
  if (!supabaseConfigured()) {
    return NextResponse.json({ error: SUPABASE_MISSING_MESSAGE, needsSetup: true }, { status: 503 });
  }
  const user = await currentUser();
  if (!user) return unauthorised();
  const supabase = await serverSupabase();
  if (!supabase) return unauthorised();

  const [profile, settings, saved, applied, hidden, seen, scores, lastRun] = await Promise.all([
    supabase.from("profiles").select("*").eq("user_id", user.id).maybeSingle(),
    supabase.from("settings").select("*").eq("user_id", user.id).maybeSingle(),
    supabase.from("saved_jobs").select("job_id, job, created_at").eq("user_id", user.id),
    supabase.from("applied_jobs").select("job_id, job, applied_at").eq("user_id", user.id),
    supabase.from("hidden_jobs").select("job_id, job, hidden_at").eq("user_id", user.id),
    supabase.from("seen_jobs").select("job_id").eq("user_id", user.id),
    // Newest first and capped: a fit score is small, but two years of them is
    // not, and the client keeps a bounded cache anyway.
    supabase
      .from("job_scores")
      .select("job_id, score, profile_fingerprint, scored_at")
      .eq("user_id", user.id)
      .order("scored_at", { ascending: false })
      .limit(3_000),
    supabase.from("last_run").select("run, ran_at").eq("user_id", user.id).maybeSingle(),
  ]);

  const row = profile.data as ProfileRow | null;
  const settingsRow = settings.data as
    | { form: Partial<AccountSettings["form"]>; adzuna_app_id: string | null; adzuna_app_key: string | null }
    | null;

  const account: Account & { email: string; hasOwnAdzunaKey: boolean } = {
    email: user.email,
    profile: row
      ? ({
          summary: row.summary,
          yearsExperience: row.years_experience,
          seniority: row.seniority,
          jobTitles: row.job_titles ?? [],
          skills: row.skills ?? [],
          locations: row.locations ?? [],
          remotePreference: row.remote_preference,
          source: row.source,
          resumeText: row.resume_text,
        } as AccountProfile)
      : null,
    settings: { form: settingsRow?.form ?? {}, adzuna: null },
    // Never sent to a browser — only whether one exists, so the UI can say
    // whose allowance a search will spend.
    hasOwnAdzunaKey: Boolean(settingsRow?.adzuna_app_id && settingsRow?.adzuna_app_key),
    saved: toJobs(saved.data as JobRow[] | null, "created_at"),
    applied: toJobs(applied.data as JobRow[] | null, "applied_at"),
    hidden: toJobs(hidden.data as JobRow[] | null, "hidden_at"),
    seen: ((seen.data as { job_id: string }[] | null) ?? []).map((r) => r.job_id),
    scores: (
      (scores.data as
        | { job_id: string; score: unknown; profile_fingerprint: string; scored_at: string }[]
        | null) ?? []
    ).map((row) => ({
      jobId: row.job_id,
      result: row.score,
      fingerprint: row.profile_fingerprint ?? "",
      at: Date.parse(row.scored_at) || 0,
    })),
    // The last search itself, so another device shows the same page rather
    // than an empty one with the same marks waiting on it.
    lastRun: (lastRun.data as { run: unknown } | null)?.run ?? null,
  };

  return NextResponse.json(account);
}

/** Field names this route will write to `profiles`. A contact detail arriving
 *  in the body — from an older client, or a bug — is dropped here rather than
 *  stored, because the guard has to be at the boundary as well as at the
 *  sender (see `toAccountProfile`). */
function profileRow(input: Record<string, unknown>) {
  const list = (value: unknown) =>
    Array.isArray(value) ? value.filter((v): v is string => typeof v === "string").slice(0, 60) : [];
  const text = (value: unknown, max: number) =>
    typeof value === "string" ? value.slice(0, max) : "";
  return {
    summary: text(input.summary, 4_000),
    years_experience: Number.isFinite(Number(input.yearsExperience))
      ? Math.min(Math.max(Math.trunc(Number(input.yearsExperience)), 0), 70)
      : 0,
    seniority: text(input.seniority, 120),
    job_titles: list(input.jobTitles),
    skills: list(input.skills),
    locations: list(input.locations),
    remote_preference: text(input.remotePreference, 20) || "unstated",
    source: input.source === "ai" ? "ai" : "manual",
    resume_text: text(input.resumeText, 60_000),
    updated_at: new Date().toISOString(),
  };
}

/** Splits a list so no single request carries an unbounded number of rows. */
function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

function jobRows(user: string, items: unknown, stamp: string) {
  if (!Array.isArray(items)) return [];
  return items
    .filter((item): item is AccountJob => Boolean(item) && typeof item === "object")
    .filter((item) => typeof item.jobId === "string" && item.job)
    .slice(0, 2_000)
    .map((item) => ({
      user_id: user,
      job_id: item.jobId,
      job: item.job,
      [stamp]: new Date(Number(item.at) || Date.now()).toISOString(),
    }));
}

/**
 * Writes whichever parts of the account the body carries.
 *
 * Every section is optional, so a client that only changed its saved list does
 * not have to send a whole profile back and cannot blank one by omission.
 */
export async function PUT(request: Request) {
  if (!supabaseConfigured()) {
    return NextResponse.json({ error: SUPABASE_MISSING_MESSAGE, needsSetup: true }, { status: 503 });
  }
  const user = await currentUser();
  if (!user) return unauthorised();
  const supabase = await serverSupabase();
  if (!supabase) return unauthorised();

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "That request was malformed." }, { status: 400 });
  }

  const errors: string[] = [];
  const fail = (label: string, error: { message: string } | null) => {
    if (error) errors.push(`${label}: ${error.message}`);
  };

  if (body.profile && typeof body.profile === "object") {
    const { error } = await supabase
      .from("profiles")
      .upsert({ user_id: user.id, ...profileRow(body.profile as Record<string, unknown>) });
    fail("profile", error);
  }

  if (body.settings && typeof body.settings === "object") {
    const settings = body.settings as { form?: unknown; adzuna?: unknown };
    const row: Record<string, unknown> = { user_id: user.id, updated_at: new Date().toISOString() };
    if (settings.form && typeof settings.form === "object") row.form = settings.form;
    // null clears their own key and puts them back on the shared pool; absent
    // leaves whatever is stored alone.
    if (settings.adzuna === null) {
      row.adzuna_app_id = null;
      row.adzuna_app_key = null;
    } else if (settings.adzuna && typeof settings.adzuna === "object") {
      const keys = settings.adzuna as { appId?: unknown; appKey?: unknown };
      if (typeof keys.appId === "string" && typeof keys.appKey === "string") {
        row.adzuna_app_id = keys.appId.trim().slice(0, 200) || null;
        row.adzuna_app_key = keys.appKey.trim().slice(0, 200) || null;
      }
    }
    const { error } = await supabase.from("settings").upsert(row);
    fail("settings", error);
  }

  /**
   * Replace each list, because unsaving a job is a change the server has to
   * see and a merge would only ever add.
   *
   * "Replace" is done by DIFFERENCE, not by deleting everything and writing it
   * back, and not by a `not in (…)` filter over the ids being kept. Both of
   * those looked simpler and are wrong:
   *
   *   - PostgREST filters travel in the QUERY STRING. Five hundred saved jobs
   *     is an eleven-kilobyte URL and a 414 from the proxy, so the delete would
   *     start failing silently once somebody actually used the tool for a while.
   *     It would also break on any id containing a quote or a comma.
   *   - Delete-all-then-insert leaves a window where the list is empty, and if
   *     the insert fails after the delete succeeded, the account has lost its
   *     saved jobs for good.
   *
   * Reading the ids first costs one cheap query and makes the delete tiny —
   * usually nothing, occasionally one row.
   */
  for (const [key, table, stamp] of [
    ["saved", "saved_jobs", "created_at"],
    ["applied", "applied_jobs", "applied_at"],
    ["hidden", "hidden_jobs", "hidden_at"],
  ] as const) {
    if (!Array.isArray(body[key])) continue;
    const rows = jobRows(user.id, body[key], stamp);
    const keep = new Set(rows.map((r) => r.job_id));

    const { data: existing, error: readError } = await supabase
      .from(table)
      .select("job_id")
      .eq("user_id", user.id);
    fail(`${key} (reading)`, readError);

    const gone = ((existing as { job_id: string }[] | null) ?? [])
      .map((row) => row.job_id)
      .filter((id) => !keep.has(id));

    /**
     * Refuse to empty a list on the word of a client that never read it.
     *
     * These lists are REPLACED, not merged, because unsaving a job has to be
     * able to delete a row. That makes an empty incoming list a destructive
     * instruction — and a browser that has just cleared its storage, or failed
     * to load the account, sends exactly the same thing for a completely
     * different reason. It happened during testing: two saved and two applied
     * jobs were deleted from an account by a browser that had wiped itself.
     *
     * `hydrated` is the client saying "I have your data and this is a real
     * change". The client only sets it after a successful load. Without it, a
     * request may add rows but may not remove them all.
     */
    const wouldEmpty = keep.size === 0 && gone.length > 0;
    if (wouldEmpty && body.hydrated !== true) {
      errors.push(
        `${key}: refused to delete all ${gone.length} of them, because this device has not loaded your account yet`,
      );
      continue;
    }

    if (gone.length > 0) {
      // Chunked for the same reason: these ids are in the URL too, and a user
      // clearing a long list at once would otherwise build one enormous filter.
      for (const batch of chunk(gone, 100)) {
        const { error } = await supabase
          .from(table)
          .delete()
          .eq("user_id", user.id)
          .in("job_id", batch);
        fail(`${key} (removals)`, error);
      }
    }

    for (const batch of chunk(rows, 500)) {
      const { error } = await supabase.from(table).upsert(batch);
      fail(key, error);
    }
  }

  /**
   * Fit scores. Merged, never replaced.
   *
   * Unlike saved or hidden, a score is not something a user takes back — it is
   * a paid-for answer about one posting. So there is no diff and no delete: the
   * newest answer for a job wins, and everything else stays. That also means a
   * device syncing an old cache cannot erase scores another device has since
   * paid for.
   */
  if (Array.isArray(body.scores)) {
    /**
     * `replaceScores` turns this from a merge into a replacement.
     *
     * Scores accumulate during a run — each flush adds a few more — so the
     * normal path only ever adds. But a NEW SEARCH means the previous search's
     * scores are dead weight: judgements about postings that are no longer on
     * screen and will not come back, because the already-seen filter keeps them
     * out. The client works out what still deserves to live (the current
     * search, plus anything saved, applied to or hidden) and sends exactly
     * that; anything else is deleted here.
     *
     * The removals are worked out by difference and chunked, for the same
     * reason as the job lists: PostgREST filters travel in the query string, so
     * a thousand ids in one `not in (…)` is an eleven-kilobyte URL and a 414.
     */
    const rows = body.scores
      .filter(
        (item): item is { jobId: string; result: unknown; fingerprint?: string; at?: number } =>
          Boolean(item) && typeof item === "object" && typeof item.jobId === "string" && Boolean(item.result),
      )
      .slice(0, 3_000)
      .map((item) => ({
        user_id: user.id,
        job_id: item.jobId,
        score: item.result,
        profile_fingerprint: typeof item.fingerprint === "string" ? item.fingerprint.slice(0, 8_000) : "",
        scored_at: new Date(Number(item.at) || Date.now()).toISOString(),
      }));
    if (body.replaceScores === true) {
      const keep = new Set(rows.map((r) => r.job_id));
      const { data: existing, error: readError } = await supabase
        .from("job_scores")
        .select("job_id")
        .eq("user_id", user.id);
      fail("fit scores (reading)", readError);

      const gone = ((existing as { job_id: string }[] | null) ?? [])
        .map((row) => row.job_id)
        .filter((id) => !keep.has(id));

      for (const batch of chunk(gone, 100)) {
        const { error } = await supabase
          .from("job_scores")
          .delete()
          .eq("user_id", user.id)
          .in("job_id", batch);
        fail("fit scores (removals)", error);
      }
    }

    for (const batch of chunk(rows, 500)) {
      const { error } = await supabase.from("job_scores").upsert(batch);
      fail("fit scores", error);
    }
  }

  /**
   * The last search.
   *
   * Written only when a search actually runs, never on the debounced save that
   * follows every small change. It is by far the largest thing here — nine
   * hundred postings with their rejected pile is megabytes — and re-sending it
   * because somebody pressed Save on one job would be absurd. Absent from the
   * body therefore means "leave it alone", the same as every other section.
   */
  if (body.lastRun && typeof body.lastRun === "object") {
    const run = body.lastRun as { at?: unknown };
    const ranAt = new Date(Number(run.at) || Date.now()).toISOString();
    const { error } = await supabase.from("last_run").upsert({
      user_id: user.id,
      run: body.lastRun,
      ran_at: ranAt,
      saved_at: new Date().toISOString(),
    });
    fail("last search", error);
  } else if (body.lastRun === null) {
    // Clearing the results on one device clears them everywhere, because
    // "Clear results" is a decision, not a local tidy-up.
    const { error } = await supabase.from("last_run").delete().eq("user_id", user.id);
    fail("last search (clearing)", error);
  }

  if (Array.isArray(body.seen)) {
    const rows = body.seen
      .filter((id): id is string => typeof id === "string")
      .slice(0, 20_000)
      .map((job_id) => ({ user_id: user.id, job_id }));
    // Seen only ever grows within a session, so this one merges rather than
    // replacing. Chunked because a five-title search can add nine hundred ids
    // at once and the whole history is re-sent on every save.
    for (const batch of chunk(rows, 1_000)) {
      const { error } = await supabase.from("seen_jobs").upsert(batch, { ignoreDuplicates: true });
      fail("history", error);
    }
  }

  if (errors.length > 0) {
    return NextResponse.json(
      { error: `Some of your account could not be saved — ${errors.join("; ")}` },
      { status: 502 },
    );
  }

  return NextResponse.json({ ok: true });
}
