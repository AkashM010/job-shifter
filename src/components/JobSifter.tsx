"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import JobCard from "./JobCard";
import RejectedPile from "./RejectedPile";
import ScreeningStatus from "./ScreeningStatus";
import SearchForm from "./SearchForm";
import SearchQuality from "./SearchQuality";
import SetupNotice from "./SetupNotice";
import KeyPanel from "./gemini/KeyPanel";
import ProfilePanel from "./profile/ProfilePanel";
import { FILTERABLE_VERDICT } from "@/lib/degree";
import { screenAll, type RunOutcome, type RunProgress } from "@/lib/gemini/run";
import type { ScreenResult } from "@/lib/gemini/screen";
import { buildMaskedProfile, isUsable } from "@/lib/profile/masked";
import { toRequest, type FormState } from "@/lib/form";
import { plural } from "@/lib/format";
import {
  clearSeen,
  currentSeenIds,
  markSeen,
  recordCalls,
  recordGeminiRequests,
  saveForm,
  saveGeminiKey,
  toggleHidden,
  toggleSaved,
  useJobStore,
} from "@/lib/storage";
import type { ApiError, Job, RejectedJob, SearchResponse } from "@/lib/types";

type Status = "idle" | "searching" | "done";
type View = "results" | "saved";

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

export default function JobSifter() {
  const store = useJobStore();
  const { form, seen, hidden, saved, callsToday, geminiKey, geminiModel, profile } = store;

  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [response, setResponse] = useState<SearchResponse | null>(null);
  const [view, setView] = useState<View>("results");
  const [screening, setScreening] = useState<ScreeningState>(IDLE_SCREENING);
  const abortRef = useRef<AbortController | null>(null);
  /**
   * The history as it stood when these results arrived. Filtering against a
   * frozen snapshot stops the list dissolving under the user as the very jobs
   * they are reading get recorded as seen.
   */
  const [seenSnapshot, setSeenSnapshot] = useState<Set<string>>(new Set());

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

  const runScreening = useCallback(
    async (jobs: Job[]) => {
      if (!canScreen || !masked || jobs.length === 0) return;

      const controller = new AbortController();
      abortRef.current = controller;
      setScreening({
        running: true,
        progress: { done: 0, total: jobs.length },
        results: new Map(),
        outcome: null,
      });

      const outcome = await screenAll({
        jobs,
        apiKey: geminiKey,
        maskedProfile: masked.text,
        startingModel: geminiModel || undefined,
        signal: controller.signal,
        onProgress: (progress) => setScreening((s) => ({ ...s, progress })),
        onResult: (result) =>
          setScreening((s) => ({ ...s, results: new Map(s.results).set(result.jobId, result) })),
      });

      recordGeminiRequests(outcome.requestsSpent);
      // A model swapped mid-run is remembered, so the next search does not
      // rediscover the missing one job at a time.
      if (outcome.switchedModel) saveGeminiKey(geminiKey, outcome.switchedModel);
      setScreening({ running: false, progress: null, results: outcome.results, outcome });
      abortRef.current = null;
    },
    [canScreen, masked, geminiKey, geminiModel],
  );

  const search = useCallback(async () => {
    abortRef.current?.abort();
    setStatus("searching");
    setError(null);
    setNeedsSetup(false);
    setView("results");
    setScreening(IDLE_SCREENING);

    let data: SearchResponse | null = null;
    try {
      const res = await fetch("/api/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(toRequest(form)),
      });
      const body = (await res.json()) as SearchResponse | ApiError;

      if (!res.ok) {
        const err = body as ApiError;
        setError(err.error ?? "The search could not be completed.");
        setNeedsSetup(err.needsSetup === true);
        setResponse(null);
        return;
      }

      data = body as SearchResponse;
      setSeenSnapshot(currentSeenIds());
      setResponse(data);
      markSeen(data.kept.map((job) => job.id));
      recordCalls(data.callsUsed);
    } catch {
      setError("Could not reach the search service. Check your connection and try again.");
      setResponse(null);
    } finally {
      setStatus("done");
    }

    // Only what survived the free filters is worth spending the AI on — that
    // ordering is the whole trick (PRD §05).
    if (data) {
      const worth = data.kept.filter(
        (job) =>
          !hidden.has(job.id) &&
          !(form.hideDegreeRequired && job.degree === FILTERABLE_VERDICT),
      );
      void runScreening(worth);
    }
  }, [form, hidden, runScreening]);

  const cancelScreening = useCallback(() => abortRef.current?.abort(), []);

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
      const fa = screening.results.get(a.id)?.fit;
      const fb = screening.results.get(b.id)?.fit;
      if (fa === undefined && fb === undefined) return 0;
      if (fa === undefined) return 1;
      if (fb === undefined) return -1;
      return fb - fa;
    });

    return { visible: ordered, allRejected: [...response.rejected, ...cut] };
  })();

  const savedJobs = Object.values(saved);
  const listed = view === "saved" ? savedJobs : visible;

  const showSeenAnyway = useCallback(() => saveForm({ ...form, excludeSeen: false }), [form]);

  const handleClearHistory = useCallback(() => {
    clearSeen();
    setSeenSnapshot(new Set());
  }, []);

  return (
    <div className="space-y-5">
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
        <div className="rounded-xl border border-bad bg-bad-soft p-4">
          <p className="text-sm font-medium text-text">{error}</p>
          <p className="mt-1 text-sm text-muted">
            Nothing was lost &mdash; adjust the search and try again.
          </p>
        </div>
      )}

      {status === "searching" && (
        <p className="rounded-xl border border-border bg-surface px-4 py-8 text-center text-sm text-muted">
          Asking {plural(form.countries.length, "job board")} for listings...
        </p>
      )}

      {response && status !== "searching" && (
        <>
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
              <button
                type="button"
                onClick={() => setView("results")}
                aria-pressed={view === "results"}
                className={
                  view === "results"
                    ? "rounded-md bg-accent px-3 py-1 text-sm font-medium text-accent-fg"
                    : "rounded-md px-3 py-1 text-sm text-muted hover:text-text"
                }
              >
                Matches ({visible.length})
              </button>
              <button
                type="button"
                onClick={() => setView("saved")}
                aria-pressed={view === "saved"}
                className={
                  view === "saved"
                    ? "rounded-md bg-accent px-3 py-1 text-sm font-medium text-accent-fg"
                    : "rounded-md px-3 py-1 text-sm text-muted hover:text-text"
                }
              >
                Saved ({savedJobs.length})
              </button>
            </div>
            <p className="text-sm text-muted">
              {plural(response.fetched, "posting")} fetched &middot;{" "}
              {plural(response.callsUsed, "API call")} spent
            </p>
          </div>

          {view === "results" && (
            <>
              <ScreeningStatus state={screening} onCancel={cancelScreening} />
              <SearchQuality
                jobs={[...visible, ...allRejected.map((r) => r.job)]}
                rejected={allRejected}
                form={form}
              />
              <RejectedPile rejected={allRejected} onShowSeen={showSeenAnyway} />
            </>
          )}

          {listed.length > 0 ? (
            <div className="space-y-3">
              {listed.map((job) => (
                <JobCard
                  key={job.id}
                  job={job}
                  screen={screening.results.get(job.id)}
                  saved={Boolean(saved[job.id])}
                  onToggleSave={toggleSaved}
                  onHide={toggleHidden}
                />
              ))}
            </div>
          ) : (
            <EmptyState view={view} rejectedCount={allRejected.length} fetched={response.fetched} />
          )}
        </>
      )}
    </div>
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
  if (view === "saved") {
    return (
      <p className="rounded-xl border border-border bg-surface px-4 py-8 text-center text-sm text-muted">
        Nothing saved yet. Press <strong className="text-text">Save</strong> on a job to keep it
        here.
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
