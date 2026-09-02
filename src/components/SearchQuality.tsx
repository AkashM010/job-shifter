"use client";

import { DEGREE_SHORT, type DegreeVerdict } from "@/lib/degree";
import type { FormState } from "@/lib/form";
import { plural } from "@/lib/format";
import { describeFilters } from "@/lib/noop";
import type { Job, RejectedJob, SearchResponse } from "@/lib/types";

/**
 * What this search could actually tell you — the degree breakdown, and where
 * the feed left us guessing.
 *
 * This panel is the real deliverable of phase 1. The PRD asks one question of
 * this phase: is the job data good enough to build on (§12)? Answering it means
 * measuring what the feed omits, not just listing what it returned. A filter
 * that silently does nothing is worse than no filter, so it says so.
 */

interface Props {
  jobs: Job[];
  rejected: RejectedJob[];
  form: FormState;
  response: SearchResponse;
}

const ORDER: DegreeVerdict[] = [
  "not_required",
  "equivalent",
  "unmentioned",
  "unclear",
  "preferred",
  "required",
];

const TONE: Record<DegreeVerdict, string> = {
  not_required: "text-good",
  equivalent: "text-good",
  unmentioned: "text-muted",
  unclear: "text-warn",
  preferred: "text-warn",
  required: "text-bad",
};

/** Below this a posting is a teaser, not a description. Adzuna caps at 500. */
const SNIPPET_THRESHOLD = 600;
/** Above this share of unreadable verdicts, the degree read is not telling you
 *  anything and should say so rather than look authoritative. */
const UNINFORMATIVE_SHARE = 0.8;

export default function SearchQuality({ jobs, rejected, form, response }: Props) {
  if (jobs.length === 0) return null;

  const counts = new Map<DegreeVerdict, number>();
  let totalChars = 0;
  for (const job of jobs) {
    counts.set(job.degree, (counts.get(job.degree) ?? 0) + 1);
    totalChars += job.description.length;
  }

  const averageChars = Math.round(totalChars / jobs.length);
  const present = ORDER.filter((verdict) => (counts.get(verdict) ?? 0) > 0);
  const unreadable = (counts.get("unmentioned") ?? 0) + (counts.get("unclear") ?? 0);
  const mostlyUnreadable = unreadable / jobs.length >= UNINFORMATIVE_SHARE;

  const filterNotes = describeFilters(jobs, rejected, form);

  return (
    <div className="rounded-xl border border-border bg-surface px-4 py-3">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-faint">
        Degree requirement across {plural(jobs.length, "posting")}
      </h3>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
        {present.map((verdict) => (
          <li key={verdict} className="text-sm">
            <span className={`font-semibold ${TONE[verdict]}`}>{counts.get(verdict)}</span>{" "}
            <span className="text-muted">{DEGREE_SHORT[verdict]}</span>
          </li>
        ))}
      </ul>

      {response.perTitle.length > 1 && <MergeReport response={response} rejected={rejected} />}

      <div className="mt-2.5 space-y-1.5 text-xs leading-relaxed text-faint">
        {averageChars < SNIPPET_THRESHOLD ? (
          <p>
            <strong className="text-warn">The text runs out before the requirements do.</strong>{" "}
            Adzuna returned about {averageChars} characters per posting &mdash; an opening
            paragraph, cut off mid-sentence. Education is normally stated further down, so{" "}
            <em>not stated</em> here means <em>not in the part we can see</em>, never{" "}
            <em>no degree needed</em>. Open the posting before trusting it.
          </p>
        ) : (
          <p>Read from about {averageChars} characters of posting text each, by pattern match.</p>
        )}

        {mostlyUnreadable && (
          <p>
            {Math.round((unreadable / jobs.length) * 100)}% of these could not be judged either
            way, so the degree read is doing little on this feed. Only{" "}
            <em>degree required</em> is filtered on, because it is the one verdict that comes
            from the text saying something rather than from it stopping early.
          </p>
        )}

        {filterNotes.map((note) => (
          <p key={note.id}>
            {note.inert && <strong className="text-warn">Did nothing: </strong>}
            {note.text}
          </p>
        ))}
      </div>
    </div>
  );
}


/**
 * What the multi-title merge did, split by how much you should trust it.
 *
 * Two tiers, deliberately reported differently. Merging the same Adzuna id
 * found under several titles is exact — one posting stays one posting, nothing
 * is lost, no judgement was made. Setting aside DIFFERENT ids that share a
 * title, employer and city is a guess that two records describe one job, and on
 * a live search that guess touched 5 of 97. Guesses get listed where they can
 * be checked; facts do not need to be.
 */
function MergeReport({
  response,
  rejected,
}: {
  response: SearchResponse;
  rejected: RejectedJob[];
}) {
  const nearDuplicates = rejected.filter((r) => r.reason === "duplicate").length;
  const failed = response.perTitle.filter((t) => t.error);

  return (
    <div className="mt-2.5 rounded-lg bg-surface-2 px-3 py-2">
      <p className="text-xs font-semibold uppercase tracking-wide text-faint">
        {plural(response.perTitle.length, "title")} searched
      </p>
      <ul className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs">
        {response.perTitle.map((t) => (
          <li key={t.title} className={t.error ? "text-bad" : "text-muted"}>
            <span className="font-medium">{t.title}</span>{" "}
            {t.error ? "failed" : `${t.fetched}`}
          </li>
        ))}
      </ul>
      <div className="mt-1.5 space-y-1 text-xs leading-relaxed text-faint">
        {response.mergedExact > 0 && (
          <p>
            {plural(response.mergedExact, "posting")} came back under more than one title and{" "}
            {response.mergedExact === 1 ? "was" : "were"} merged. Same job, same Adzuna id &mdash;
            nothing was lost.
          </p>
        )}
        {nearDuplicates > 0 && (
          <p>
            <strong className="text-warn">{plural(nearDuplicates, "posting")} set aside</strong> as
            {nearDuplicates === 1 ? " a likely repost" : " likely reposts"} &mdash; separate
            listings sharing a title, employer and city. That is a judgement, not a fact, so{" "}
            {nearDuplicates === 1 ? "it is" : "each one is"} listed below where you can check it.
          </p>
        )}
        {failed.length > 0 && (
          <p className="text-bad">
            {failed.map((t) => t.title).join(", ")} failed, so these results are incomplete.
          </p>
        )}
      </div>
    </div>
  );
}
