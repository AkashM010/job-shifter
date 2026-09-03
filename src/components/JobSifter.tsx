"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import RejectedPile from "./RejectedPile";
import RestoredRun from "./RestoredRun";
import ResultsList from "./ResultsList";
import ScrollNav from "./ScrollNav";
import ScreeningGate from "./ScreeningGate";
import ScreeningStatus from "./ScreeningStatus";
import SearchForm from "./SearchForm";
import SearchQuality from "./SearchQuality";
import SetupNotice from "./SetupNotice";
import KeyPanel from "./gemini/KeyPanel";
import ProfilePanel from "./profile/ProfilePanel";
import { FILTERABLE_VERDICT } from "@/lib/degree";
import {
  ASK_BEFORE_SCREENING,
  screenAll,
  type RunOutcome,
  type RunProgress,
} from "@/lib/gemini/run";
import type { ScreenResult } from "@/lib/gemini/screen";
import { buildMaskedProfile, isUsable } from "@/lib/profile/masked";
import { toRequest, type FormState } from "@/lib/form";
import { plural } from "@/lib/format";
import {
  clearHidden,
  clearLastRun,
  clearRunSeen,
  clearSeen,
  currentSeenIds,
  markSeen,
  recordCalls,
  recordGeminiRequests,
  saveForm,
  saveGeminiKey,
  saveLastRun,
  saveLastScores,
  scoresAreStale,
  setUnlocked,
  toggleApplied,
  toggleHidden,
  toggleSaved,
  unhide,
  useJobStore,
  useLastRun,
} from "@/lib/storage";
import type { ApiError, Job, RejectedJob, SearchResponse } from "@/lib/types";

type Status = "idle" | "searching" | "done";
type View = "results" | "saved" | "applied" | "hidden";

export interface ScreeningState {
  running: boolean;
  progress: RunProgress | null;
  results: Map<string, ScreenResult>;
  outcome: RunOutcome | null;
}

const IDLE_SCREENING: ScreeningState = {
  running: false,
  progress: null,
  results: new Map(),
  outcome: null,
};

/**
 * How often scores are written to storage while a run is in flight.
 *
 * Writing every result would re-serialise the whole score list two hundred
 * times; writing only at the end would mean a refresh at minute fifteen of a
 * sixteen-minute run threw all of it away. Ten is the compromise, and the
 * beforeunload prompt covers the remainder.
 */
const SCORE_FLUSH_EVERY = 10;

export default function JobSifter() {
  const store = useJobStore();
  const {
    form,
    seen,
    hidden,
    hiddenJobs,
    saved,
    applied,
    callsToday,
    geminiKey,
    geminiModel,
    profile,
  } = store;

  /**
   * The last search, from browser storage rather than component state.
   *
   * Results used to live in useState alone, so a refresh discarded postings
   * that cost part of a shared allowance to fetch and minutes of AI time to
   * score — with nothing on screen saying so. Phase 3 moves this to the server
   * (PRD §16); the shape is already the shape that moves.
   */
  const lastRun = useLastRun();
  const response = lastRun.run?.response ?? null;

  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [allowanceGone, setAllowanceGone] = useState(false);
  const [storageFull, setStorageFull] = useState(false);
  const [view, setView] = useState<View>("results");
  const [screening, setScreening] = useState<ScreeningState>(IDLE_SCREENING);
  const abortRef = useRef<AbortController | null>(null);
  /**
   * True until this session runs its own search, so a run loaded from storage
   * is labelled as restored and a fresh one is not. Starting true is safe on
   * the server too: with no stored run there is nothing to label.
   */
  const [restored, setRestored] = useState(true);
  /** Bumped per search so the results list remounts: page 1, density re-chosen. */
  const [searchNonce, setSearchNonce] = useState(0);
  /**
   * Postings waiting on the user's say-so. A five-title search can return two
   * hundred, which is ~16 minutes and 200 AI requests — far too much to start
   * on its own from a button that only mentioned Adzuna calls.
   */
  const [pendingScreening, setPendingScreening] = useState<Job[]>([]);

  const updateForm = useCallback((next: FormState) => saveForm(next), []);

  /**
   * The masked profile — the only thing about the user that ever reaches
   * Gemini (PRD §07). If the anonymiser reports a leak, screening is refused
   * rather than sent: the guard lives in code, not in a prompt.
   */
  const masked = useMemo(
    () => (profile ? buildMaskedProfile(profile, profile.contact) : null),
    [profile],
  );
  const canScreen = Boolean(
    geminiKey && profile && isUsable(profile) && masked && masked.leaks.length === 0,
  );

  /**
   * Scores from storage, joined with anything scored since this render.
   *
   * Live results win on a tie: during a run they arrive one at a time and are
   * only flushed to storage every SCORE_FLUSH_EVERY, so storage is behind by
   * design.
   */
  const storedScores = useMemo(
    () => new Map(lastRun.scores.map((result) => [result.jobId, result])),
    [lastRun.scores],
  );
  const scores = useMemo(
    () =>
      screening.results.size === 0
        ? storedScores
        : new Map([...storedScores, ...screening.results]),
    [storedScores, screening.results],
  );

  /**
   * Whether the stored scores were computed against the profile in front of
   * the user now. A fit of 78 judged against two years of experience is not a
   * fit of 78 once the profile says five, and showing the old number unlabelled
   * would be the same mistake as a green "no degree mentioned".
   */
  const scoresStale = scoresAreStale(lastRun.run, masked?.text ?? "");

  const runScreening = useCallback(
    async (jobs: Job[]) => {
      if (!canScreen || !masked || jobs.length === 0) return;

      const controller = new AbortController();
      abortRef.current = controller;
      // Keep whatever is already scored. Scoring happens in batches now, and
      // starting the second one must not blank the first one's fit scores.
      setScreening((s) => ({
        ...s,
        running: true,
        progress: { done: 0, total: jobs.length },
        outcome: null,
      }));

      // Everything known so far, so a periodic flush writes the whole picture
      // rather than only this batch.
      const flushed = new Map(scores);

      const outcome = await screenAll({
        jobs,
        apiKey: geminiKey,
        maskedProfile: masked.text,
        candidateYears: profile?.yearsExperience ?? 0,
        startingModel: geminiModel || undefined,
        signal: controller.signal,
        onProgress: (progress) => setScreening((s) => ({ ...s, progress })),
        onResult: (result) => {
          flushed.set(result.jobId, result);
          if (flushed.size % SCORE_FLUSH_EVERY === 0) saveLastScores([...flushed.values()]);
          setScreening((s) => ({ ...s, results: new Map(s.results).set(result.jobId, result) }));
        },
      });

      // Cancelled, exhausted or finished — whatever was paid for is kept.
      for (const [id, result] of outcome.results) flushed.set(id, result);
      saveLastScores([...flushed.values()]);

      recordGeminiRequests(outcome.requestsSpent);
      // A model swapped mid-run is remembered, so the next search does not
      // rediscover the missing one job at a time.
      if (outcome.switchedModel) saveGeminiKey(geminiKey, outcome.switchedModel);
      setScreening((s) => ({
        running: false,
        progress: null,
        results: new Map([...s.results, ...outcome.results]),
        outcome,
      }));
      abortRef.current = null;
    },
    [canScreen, masked, geminiKey, geminiModel, profile, scores],
  );

  const search = useCallback(
    async (whats: string[]) => {
      abortRef.current?.abort();
      setStatus("searching");
      setError(null);
      setNeedsSetup(false);
      setAllowanceGone(false);
      setStorageFull(false);
      setRestored(false);
      setView("results");
      setScreening(IDLE_SCREENING);
      setPendingScreening([]);
      setSearchNonce((n) => n + 1);

      /**
       * A run becomes "an earlier search" when the NEXT one starts, not when
       * it lands. Marking on arrival put postings into history before they had
       * been read, so a refresh followed by the same search came back empty —
       * every posting filtered as already seen, with the Adzuna calls spent
       * anyway and nothing on screen explaining it.
       */
      const previous = lastRun.run;
      if (previous) markSeen(previous.response.kept.map((job) => job.id));

      let data: SearchResponse | null = null;
      try {
        const res = await fetch("/api/search", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(toRequest(form, whats)),
        });
        const body = (await res.json()) as SearchResponse | ApiError;

        if (!res.ok) {
          const err = body as ApiError;
          // A stale gate cookie sends the user back to the passphrase screen
          // rather than showing a search error they cannot act on.
          if (err.locked) setUnlocked(false);
          setError(err.error ?? "The search could not be completed.");
          setNeedsSetup(err.needsSetup === true);
          setAllowanceGone(err.allowanceExhausted === true);
          // The previous run is deliberately left in place. "Nothing was lost"
          // is only true if nothing was lost.
          setRestored(true);
          return;
        }

        data = body as SearchResponse;
        const outcome = saveLastRun({
          response: data,
          whats,
          at: Date.now(),
          profileFingerprint: masked?.text ?? "",
          // Frozen here, after the previous run went into history and before
          // these postings do, so the list does not dissolve as it is read.
          seen: [...currentSeenIds()],
        });
        setStorageFull(outcome === "too_large");
        recordCalls(data.callsUsed);
      } catch {
        setError("Could not reach the search service. Check your connection and try again.");
        setRestored(true);
        return;
      } finally {
        setStatus("done");
      }

      // Only what survived the free filters is worth spending the AI on — that
      // ordering is the whole trick (PRD §05).
      const worth = data.kept.filter(
        (job) =>
          !hidden.has(job.id) &&
          !(form.hideDegreeRequired && job.degree === FILTERABLE_VERDICT),
      );
      // Small piles just run. Big ones ask first — the cost is the user's.
      if (worth.length > ASK_BEFORE_SCREENING) setPendingScreening(worth);
      else void runScreening(worth);
    },
    [form, hidden, runScreening, lastRun.run, masked],
  );

  const cancelScreening = useCallback(() => abortRef.current?.abort(), []);

  /**
   * Scores flush every SCORE_FLUSH_EVERY results, so a refresh mid-run loses
   * at most that many — but it also abandons the run, and the remaining
   * minutes have to be spent over. Worth one prompt.
   */
  useEffect(() => {
    if (!screening.running) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [screening.running]);

  const startPending = useCallback(
    (howMany?: number) => {
      // The list arrives newest-first — sort_by=date at the feed, sortByDate
      // after merging titles — so a subset is the most RECENT n, not the best
      // n. The gate says so; nothing knows which are best before scoring.
      const jobs = howMany ? pendingScreening.slice(0, howMany) : pendingScreening;
      // Whatever is left stays pending, so the gate comes back offering the
      // remainder rather than stranding the user with no way to score on.
      setPendingScreening(howMany ? pendingScreening.slice(howMany) : []);
      void runScreening(jobs);
    },
    [pendingScreening, runScreening],
  );

  /**
   * The history as it stood when these results arrived, stored alongside them.
   * Filtering against a frozen snapshot stops the list dissolving under the
   * user as the very jobs they are reading get recorded as seen — and keeping
   * it in storage means that holds across a refresh too.
   */
  const seenSnapshot = useMemo(() => new Set(lastRun.run?.seen ?? []), [lastRun.run]);

  /**
   * The last cheap filters run here rather than on the server, because what you
   * have hidden and what you have already seen live in this browser and nowhere
   * else (PRD §16). Flipping any of them re-derives instantly, no API calls.
   */
  const { visible, allRejected } = (() => {
    if (!response) return { visible: [] as Job[], allRejected: [] as RejectedJob[] };

    const shown: Job[] = [];
    const cut: RejectedJob[] = [];

    for (const job of response.kept) {
      if (hidden.has(job.id)) {
        cut.push({ job, reason: "hidden_by_you" });
      } else if (form.excludeSeen && seenSnapshot.has(job.id)) {
        cut.push({ job, reason: "already_seen" });
      } else if (form.hideDegreeRequired && job.degree === FILTERABLE_VERDICT) {
        cut.push({ job, reason: "degree_required" });
      } else {
        shown.push(job);
      }
    }

    // Once scored, fit decides the order. Before that, newest first.
    const ordered = [...shown].sort((a, b) => {
      const fa = scores.get(a.id)?.fit;
      const fb = scores.get(b.id)?.fit;
      if (fa === undefined && fb === undefined) return 0;
      if (fa === undefined) return 1;
      if (fb === undefined) return -1;
      return fb - fa;
    });

    return { visible: ordered, allRejected: [...response.rejected, ...cut] };
  })();

  const savedJobs = Object.values(saved);
  // Most recent first: the top row is literally where you stopped last time.
  const appliedJobs = Object.values(applied)
    .sort((a, b) => b.at - a.at)
    .map((entry) => entry.job);
  /**
   * Everything hidden, newest first — not only what the last search happened to
   * return. Hidden used to be the one per-job action with no list behind it, so
   * a posting hidden last week was gone with no way to look at it again.
   */
  const hiddenList = Object.values(hiddenJobs)
    .sort((a, b) => b.at - a.at)
    .map((entry) => entry.job);
  const listed =
    view === "saved"
      ? savedJobs
      : view === "applied"
        ? appliedJobs
        : view === "hidden"
          ? hiddenList
          : visible;

  const showSeenAnyway = useCallback(() => saveForm({ ...form, excludeSeen: false }), [form]);

  const handleClearHistory = useCallback(() => {
    clearSeen();
    // Also forget what the stored run was filtered against, or clearing your
    // history would change nothing on screen until the next search.
    clearRunSeen();
  }, []);

  const handleDiscardRun = useCallback(() => {
    clearLastRun();
    setScreening(IDLE_SCREENING);
    setPendingScreening([]);
    setStatus("idle");
  }, []);

  // ScreeningStatus counts what has been scored, which includes anything
  // restored from storage — not only what this session paid for.
  const screeningView = useMemo(
    () => ({ ...screening, results: scores }),
    [screening, scores],
  );

  return (
    <div className="space-y-5">
      <ScrollNav />
      <ProfilePanel />
      <KeyPanel />

      <SearchForm
        form={form}
        onChange={updateForm}
        onSubmit={search}
        busy={status === "searching"}
        callsUsedToday={callsToday}
        seenCount={seen.size}
        onClearHistory={handleClearHistory}
        suggestedTitles={profile?.jobTitles ?? []}
      />

      {!canScreen && (
        <p className="rounded-xl border border-border bg-surface-2 px-4 py-3 text-sm text-muted">
          {!profile
            ? "Add your profile above and results will also be scored for how well they fit you."
            : masked && masked.leaks.length > 0
              ? "Scoring is off until the identifying details are out of your profile — see the warning above."
              : !isUsable(profile)
                ? "Add a summary or a few skills to your profile and results will be scored for fit."
                : "Connect a Google AI key above and results will also be scored for fit."}
        </p>
      )}

      {needsSetup && <SetupNotice />}

      {error && !needsSetup && (
        <div
          className={`rounded-xl border p-4 ${
            allowanceGone ? "border-warn bg-warn-soft" : "border-bad bg-bad-soft"
          }`}
        >
          <p className="text-sm font-medium text-text">{error}</p>
          <p className="mt-1 text-sm leading-relaxed text-muted">
            {allowanceGone
              ? "Nothing to fix, and nothing to retry today. Your profile, saved jobs and history are all still here."
              : "Nothing was lost — your last search is still below. Adjust it and try again."}
          </p>
        </div>
      )}

      {status === "searching" && (
        <p className="rounded-xl border border-border bg-surface px-4 py-8 text-center text-sm text-muted">
          Asking {plural(form.countries.length, "job board")} for listings...
        </p>
      )}

      {storageFull && (
        <p className="rounded-xl border border-warn bg-warn-soft px-4 py-3 text-sm leading-relaxed text-muted">
          This search was too large for your browser to keep, so a refresh will lose it and the
          fit scores with it. Everything works normally otherwise. A smaller{" "}
          <strong className="text-text">Results per country</strong> next time will fit.
        </p>
      )}

      {response && status !== "searching" && (
        <>
          {lastRun.run && (restored || scoresStale) && (
            <RestoredRun
              at={lastRun.run.at}
              whats={lastRun.run.whats}
              restored={restored}
              scoresStale={scoresStale}
              scoredCount={scores.size}
              onDiscard={handleDiscardRun}
            />
          )}

          {response.notes.length > 0 && (
            <div className="rounded-xl border border-warn bg-warn-soft px-4 py-3">
              {response.notes.map((note) => (
                <p key={note} className="text-sm text-muted">
                  {note}
                </p>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <div className="flex gap-1 rounded-lg border border-border bg-surface p-1">
              <Tab now={view} to="results" onGo={setView} count={visible.length}>
                Matches
              </Tab>
              <Tab now={view} to="saved" onGo={setView} count={savedJobs.length}>
                Saved
              </Tab>
              <Tab now={view} to="applied" onGo={setView} count={appliedJobs.length}>
                Applied
              </Tab>
              <Tab now={view} to="hidden" onGo={setView} count={hiddenList.length}>
                Hidden
              </Tab>
            </div>
            <p className="text-sm text-muted">
              {plural(response.fetched, "posting")} fetched &middot;{" "}
              {plural(response.callsUsed, "API call")} spent
            </p>
          </div>

          {view === "applied" && appliedJobs.length > 0 && (
            <p className="rounded-xl border border-border bg-surface-2 px-4 py-3 text-sm leading-relaxed text-muted">
              Newest first &mdash; the top one is where you left off. These survive new searches
              and browser restarts, and live in this browser like everything else.
            </p>
          )}

          {view === "hidden" && hiddenList.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface-2 px-4 py-3">
              <p className="min-w-0 text-sm leading-relaxed text-muted">
                Newest first. These are kept out of your matches in every search, including
                future ones &mdash; press <strong className="text-text">Unhide</strong> on any of
                them to put it back.
              </p>
              <button
                type="button"
                onClick={clearHidden}
                className="btn shrink-0 hover:border-accent hover:text-accent"
              >
                Unhide all
              </button>
            </div>
          )}

          {view === "results" && (
            <>
              {pendingScreening.length > 0 && !screening.running && (
                <ScreeningGate
                  count={pendingScreening.length}
                  alreadyScored={scores.size}
                  defaultSome={ASK_BEFORE_SCREENING}
                  onScoreSome={startPending}
                  onScoreAll={() => startPending()}
                  onSkip={() => setPendingScreening([])}
                />
              )}
              <ScreeningStatus state={screeningView} onCancel={cancelScreening} />
              <SearchQuality
                jobs={[...visible, ...allRejected.map((r) => r.job)]}
                rejected={allRejected}
                form={form}
                response={response}
              />
              <RejectedPile
                rejected={allRejected}
                onShowSeen={showSeenAnyway}
                onUnhide={unhide}
              />
            </>
          )}

          {listed.length > 0 ? (
            <ResultsList
              key={`${view}-${searchNonce}`}
              jobs={listed}
              screening={scores}
              saved={saved}
              applied={applied}
              hidden={hidden}
              onToggleSave={toggleSaved}
              onToggleApplied={toggleApplied}
              onHide={toggleHidden}
            />
          ) : (
            <EmptyState view={view} rejectedCount={allRejected.length} fetched={response.fetched} />
          )}
        </>
      )}
    </div>
  );
}

/** One tab. Written once because a fourth copy of the same ternary is how the
 *  three existing ones would have drifted apart. */
function Tab({
  now,
  to,
  count,
  onGo,
  children,
}: {
  now: View;
  to: View;
  count: number;
  onGo: (view: View) => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={() => onGo(to)}
      aria-pressed={now === to}
      className={
        now === to
          ? "rounded-md bg-accent px-3 py-1 text-sm font-medium text-accent-fg"
          : "rounded-md px-3 py-1 text-sm text-muted hover:text-text"
      }
    >
      {children} ({count})
    </button>
  );
}

function EmptyState({
  view,
  rejectedCount,
  fetched,
}: {
  view: View;
  rejectedCount: number;
  fetched: number;
}) {
  if (view === "hidden") {
    return (
      <p className="rounded-xl border border-border bg-surface px-4 py-8 text-center text-sm text-muted">
        Nothing hidden. Press <strong className="text-text">Hide</strong> on a job you never want
        to see again and it will be listed here, so hiding is never a one-way door.
      </p>
    );
  }

  if (view === "saved") {
    return (
      <p className="rounded-xl border border-border bg-surface px-4 py-8 text-center text-sm text-muted">
        Nothing saved yet. Press <strong className="text-text">Save</strong> on a job to keep it
        here.
      </p>
    );
  }

  if (view === "applied") {
    return (
      <p className="rounded-xl border border-border bg-surface px-4 py-8 text-center text-sm text-muted">
        Nothing marked applied yet. Press <strong className="text-text">Mark applied</strong> on a
        job after you send it off, and it will be listed here newest-first so you can see where
        you got to.
      </p>
    );
  }

  return (
    <div className="rounded-xl border border-border bg-surface px-4 py-8 text-center">
      <p className="text-sm font-medium text-text">No jobs left after your filters.</p>
      <p className="mx-auto mt-1 max-w-md text-sm leading-relaxed text-muted">
        {fetched === 0
          ? "The job board returned nothing for that title. Try broader wording, a longer time window, or another country."
          : `All ${rejectedCount.toLocaleString()} postings were filtered out. Open the list above to see which rule did it — then loosen that one.`}
      </p>
    </div>
  );
}
