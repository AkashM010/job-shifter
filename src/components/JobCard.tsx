"use client";

import { useState } from "react";
import { cardOpen, type CardChoice } from "@/lib/expand";
import { country } from "@/lib/countries";
import { DEGREE_LABELS, DEGREE_NOTES, type DegreeVerdict } from "@/lib/degree";
import type { ScreenResult } from "@/lib/gemini/screen";
import { formatPosted, formatSalary } from "@/lib/format";
import type { Job } from "@/lib/types";

interface Props {
  job: Job;
  /** Present once the AI has scored this posting. */
  screen?: ScreenResult;
  saved: boolean;
  /**
   * Hidden from the matches list.
   *
   * The card still renders in Saved and Applied — hiding something you applied
   * to must not erase the record of having applied. So the state is shown
   * rather than acted on, and the button undoes it. Pressing Hide used to do
   * nothing visible at all in those tabs.
   */
  hidden?: boolean;
  /** Collapsed to a scannable line. Long lists default to this. */
  compact?: boolean;
  /**
   * Bumped every time the reader presses the list-wide open/collapse control.
   *
   * A card that has been opened or shut by hand ignores `compact` from then on,
   * which is right for incidental re-renders and wrong for an explicit press of
   * the control that claims to govern the whole page. Comparing against this
   * number retires the per-card choice at exactly that moment and no other.
   */
  generation?: number;
  /** When this job was applied to, if it was. */
  appliedAt?: number;
  onToggleApplied: (job: Job) => void;
  onToggleSave: (job: Job) => void;
  onHide: (job: Job) => void;
}

/**
 * A collapsed card is the identity of the job and nothing else: title,
 * employer, place, fit score, and the badge row — the degree verdict included,
 * because that is the one the tool exists for.
 *
 * Everything that takes vertical space to read — the verdict sentence, the
 * strengths and gaps, the advert itself — is what Show more is for. Two earlier
 * attempts trimmed the description instead, first to 260 characters and then to
 * two clamped lines, and neither made the list scannable: the card is mostly
 * header, so trimming the text saved a fifth of it.
 */

function Badge({
  tone = "neutral",
  title,
  children,
}: {
  tone?: "neutral" | "good" | "warn" | "bad";
  title?: string;
  children: React.ReactNode;
}) {
  const tones = {
    neutral: "bg-surface-2 text-muted",
    good: "bg-good-soft text-good",
    warn: "bg-warn-soft text-warn",
    bad: "bg-bad-soft text-bad",
  } as const;
  return (
    <span
      title={title}
      className={`rounded px-1.5 py-0.5 text-xs font-medium ${tones[tone]}`}
    >
      {children}
    </span>
  );
}

const DEGREE_TONE: Record<DegreeVerdict, "neutral" | "good" | "warn" | "bad"> = {
  not_required: "good",
  equivalent: "good",
  unmentioned: "neutral",
  preferred: "warn",
  unclear: "warn",
  required: "bad",
};

/** The constraint the tool exists for, so it leads the badge row (PRD §09) and
 *  carries its own reasoning on hover rather than asking for blind trust —
 *  including which of the two readers produced it. */
function DegreeBadge({ verdict, fromAi }: { verdict: DegreeVerdict; fromAi: boolean }) {
  const source = fromAi
    ? "Read by the AI from the posting text."
    : "Read from the posting text by pattern match, not by AI.";
  return (
    <Badge tone={DEGREE_TONE[verdict]} title={`${DEGREE_NOTES[verdict]} ${source} Always check the original.`}>
      {DEGREE_LABELS[verdict]}
    </Badge>
  );
}

/** "full_time" reads badly on a card. */
function humanise(value: string): string {
  return value.replace(/_/g, " ").replace(/\b\w/g, (ch) => ch.toUpperCase());
}

/** 0-100, coloured only at the ends — a 61 and a 59 are the same job. */
function FitScore({ fit }: { fit: number }) {
  const tone = fit >= 70 ? "text-good" : fit >= 40 ? "text-muted" : "text-faint";
  return (
    <div className="shrink-0 text-right">
      <div className={`text-lg font-semibold leading-none ${tone}`}>{fit}</div>
      <div className="text-xs text-faint">fit</div>
    </div>
  );
}

export default function JobCard({
  job,
  screen,
  saved,
  hidden = false,
  compact = false,
  generation = 0,
  appliedAt,
  onToggleSave,
  onToggleApplied,
  onHide,
}: Props) {
  /**
   * Whether this card is open, once the reader has said so.
   *
   * null means "follow the list" — long lists start collapsed, short ones open.
   * A choice made on one card sticks, so opening one interesting row does not
   * expand the whole page.
   *
   * IT STICKS UNTIL THE LIST-WIDE CONTROL IS PRESSED, AND NOT BEYOND.
   *   It used to stick forever. Open a card by hand, shut it again, then press
   *   "Show details": that one card stayed shut while every other card opened,
   *   and nothing on screen explained why. The reader had no way back to it
   *   except pressing its own button again — assuming they noticed.
   *
   *   Storing which generation the choice was made under fixes that without an
   *   effect and without remounting: a press of the list control moves the
   *   number on, the stale choice stops matching, and the card follows the list
   *   again. Pressing the card's own button then re-establishes it under the
   *   new number.
   */
  const [override, setOverride] = useState<CardChoice | null>(null);
  const open = cardOpen(override, generation, compact);
  const salary = formatSalary(job);
  // The model read the same 500 characters, but read them properly. Its verdict
  // wins where it committed to one; "not_stated" falls back to the pattern
  // match, which says the same thing in that case anyway.
  const aiDecided = Boolean(screen && screen.degree !== "not_stated");
  const verdict: DegreeVerdict = aiDecided ? (screen!.degree as DegreeVerdict) : job.degree;
  const posted = formatPosted(job.postedAt);
  const detail = Boolean(screen && (screen.strengths.length > 0 || screen.gaps.length > 0));
  // Nothing to reveal means no button. A control that does nothing when pressed
  // teaches the reader to distrust the rest of them.
  const expandable = Boolean(job.description || screen?.reason || detail);

  return (
    <article
      className={
        appliedAt
          ? "rounded-xl border border-good bg-good-soft/30 p-4 transition-colors"
          : "rounded-xl border border-border bg-surface p-4 transition-colors hover:border-border-strong"
      }
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-base font-semibold leading-snug">
            <a
              href={job.url}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-accent hover:underline underline-offset-2"
            >
              {job.title}
            </a>
          </h3>
          <p className="mt-0.5 truncate text-sm text-muted">
            {job.company} &middot; {job.location}
          </p>
        </div>
        <div className="flex shrink-0 items-start gap-3">
          {salary && (
            <div className="text-right">
              <div className="text-sm font-semibold">{salary}</div>
              <div className="text-xs text-faint">
                {job.salaryBasis === "predicted" ? "estimated" : "stated"}
              </div>
            </div>
          )}
          {screen && <FitScore fit={screen.fit} />}
        </div>
      </div>

      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        <DegreeBadge verdict={verdict} fromAi={aiDecided} />
        <Badge>{country(job.country).name}</Badge>
        {job.looksRemote && (
          <Badge tone="good" title="The posting text mentions remote work. Phase 1 guesses from wording, so check the posting.">
            Looks remote
          </Badge>
        )}
        {job.salaryBasis === "predicted" && (
          <Badge tone="warn" title="The employer did not state a salary. This figure is Adzuna's estimate, so it was never used to filter this job out.">
            Salary estimated
          </Badge>
        )}
        {job.salaryBasis === "none" && <Badge tone="warn">No salary listed</Badge>}
        {job.contractTime && <Badge>{humanise(job.contractTime)}</Badge>}
        {job.contractType && <Badge>{humanise(job.contractType)}</Badge>}
        {posted && <Badge>Posted {posted}</Badge>}
        {screen?.judgedOn === "title_only" && (
          <Badge
            tone="bad"
            title="The 500 characters this feed returned were company boilerplate — no duties, no requirements. The score reflects the job title and nothing else, so it is capped at 50. Open the posting to see what the role actually asks for."
          >
            Scored on title only
          </Badge>
        )}
        {screen?.yearsRequired && (
          <Badge
            tone="warn"
            title={`The posting text asks for ${screen.yearsRequired}+ years. Where that is more than you have, the fit score is capped in code — not left to the model's judgement.`}
          >
            Wants {screen.yearsRequired}+ yrs
          </Badge>
        )}
        {appliedAt && (
          <Badge tone="good" title={new Date(appliedAt).toLocaleString()}>
            Applied {formatPosted(new Date(appliedAt).toISOString())}
          </Badge>
        )}
        {hidden && (
          <Badge
            tone="bad"
            title="Hidden from your matches. It stays here in Saved and Applied, because hiding a job must not erase the record of having applied to it. Press Unhide to put it back."
          >
            Hidden from matches
          </Badge>
        )}
        {job.foundVia.length > 1 && (
          <Badge
            tone="good"
            title={`This posting came back under ${job.foundVia.length} of the titles you searched: ${job.foundVia.join(", ")}. A role sitting across several things you can do is usually a better fit than one that matched only once.`}
          >
            Matched {job.foundVia.length} of your titles
          </Badge>
        )}
      </div>

      {open && screen?.reason && (
        <div className="mt-3 overflow-hidden rounded-lg bg-surface-2 px-3 py-2">
          <p className="text-sm leading-relaxed break-words">{screen.reason}</p>
          {detail && (
            <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs break-words">
              {screen.strengths.length > 0 && (
                <p className="text-good">Fits: {screen.strengths.join(", ")}</p>
              )}
              {screen.gaps.length > 0 && (
                <p className="text-warn">Gaps: {screen.gaps.join(", ")}</p>
              )}
            </div>
          )}
        </div>
      )}

      {open && job.description && (
        <p className="mt-3 text-sm leading-relaxed text-muted break-words">{job.description}</p>
      )}

      <div className="mt-3.5 flex flex-wrap items-center gap-2">
        {expandable && (
          <button
            type="button"
            onClick={() => setOverride({ gen: generation, open: !open })}
            aria-expanded={open}
            className="btn hover:border-accent hover:text-accent"
          >
            {open ? "Show less" : "Show more"}
          </button>
        )}
        <a
          href={job.url}
          target="_blank"
          rel="noopener noreferrer"
          className="btn border-accent text-accent hover:bg-accent-soft"
        >
          Open posting
        </a>
        <button
          type="button"
          onClick={() => onToggleApplied(job)}
          aria-pressed={Boolean(appliedAt)}
          className={
            appliedAt
              ? "btn border-good bg-good-soft text-good"
              : "btn hover:border-good hover:text-good"
          }
        >
          {appliedAt ? "Applied ✓" : "Mark applied"}
        </button>
        <button
          type="button"
          onClick={() => onToggleSave(job)}
          aria-pressed={saved}
          className={
            saved
              ? "btn border-accent bg-accent-soft text-accent"
              : "btn hover:border-accent hover:text-accent"
          }
        >
          {saved ? "Saved" : "Save"}
        </button>
        <button
          type="button"
          onClick={() => onHide(job)}
          aria-pressed={hidden}
          title={
            hidden
              ? "Put this posting back in your matches."
              : "Hide this posting from your matches. It stays in Saved and Applied, and the rejected list can put it back."
          }
          className={
            hidden
              ? "btn border-bad bg-bad-soft text-bad"
              : "btn hover:border-bad hover:text-bad"
          }
        >
          {hidden ? "Unhide" : "Hide"}
        </button>
      </div>
    </article>
  );
}
