"use client";

import { DEGREE_SHORT, type DegreeVerdict } from "@/lib/degree";
import type { FormState } from "@/lib/form";
import { plural } from "@/lib/format";
import { describeFilters } from "@/lib/noop";
import type { Job, RejectedJob } from "@/lib/types";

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

export default function SearchQuality({ jobs, rejected, form }: Props) {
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

