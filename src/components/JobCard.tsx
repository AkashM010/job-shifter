"use client";

import { useState } from "react";
import { cardOpen, type CardChoice } from "@/lib/expand";
import { country } from "@/lib/countries";
import { DEGREE_LABELS, DEGREE_NOTES, type DegreeVerdict } from "@/lib/degree";
import type { ScreenResult } from "@/lib/gemini/screen";
import { formatPosted, formatSalary } from "@/lib/format";
import type { Job } from "@/lib/types";

/**
 * ONE LISTING, SET LIKE A CLASSIFIED ENTRY.
 *
 * Two columns and a rule: the entry on the left, the score on the right. The
 * headline is serif because it is the thing you read; the employer is set as a
 * byline, caps and tracked; the facts run as one middot-separated line the way
 * a caption does.
 *
 * ONLY A STOP SIGN IS RED. A required degree, a years bar you do not clear, a
 * score built on a job title alone. Salary, location, contract type and date
 * are facts, not warnings, and they are set in the same quiet grey as each
 * other. The version this replaced gave "Full Time" the same coloured pill as
 * "Degree required", which taught the reader to ignore both.
 *
 * WHY THE ROW IS NOT A LINK. It opens; it does not navigate. A row that
 * navigated would make "read a bit more" cost a tab and a page load, which is
 * the opposite of scanning a column. The headline is the link, and it is the
 * only thing here that goes anywhere.
 */

interface Props {
  job: Job;
  /** Present once the AI has scored this posting. */
  screen?: ScreenResult;
  saved: boolean;
  /**
   * Hidden from the matches list.
   *
   * The entry still appears under Saved and Applied — hiding something you
   * applied to must not erase the record of having applied. So the state is
   * shown rather than acted on, and the control undoes it.
   */
  hidden?: boolean;
  /** Collapsed to a scannable entry. Long lists default to this. */
  compact?: boolean;
  /**
   * Bumped every time the reader presses the list-wide open/collapse control.
   *
   * An entry opened or shut by hand ignores `compact` from then on, which is
   * right for incidental re-renders and wrong for an explicit press of the
   * control that governs the whole page. Comparing against this number retires
   * the per-entry choice at exactly that moment and no other.
   */
  generation?: number;
  /** When this job was applied to, if it was. */
  appliedAt?: number;
  onToggleApplied: (job: Job) => void;
  onToggleSave: (job: Job) => void;
  onHide: (job: Job) => void;
}

/** The verdicts that should change your mind. Everything else is a fact. */
const STOPS: ReadonlySet<DegreeVerdict> = new Set<DegreeVerdict>(["required"]);

/** "full_time" reads badly in a caption. */
function humanise(value: string): string {
  return value.replace(/_/g, " ").replace(/\b\w/g, (ch) => ch.toUpperCase());
}

/**
 * The score, set as a display number in serif.
 *
 * Red above 70 — and only there. Colour is a claim, and colouring a 41 as
 * promising is the small dishonesty that makes the rest of the page less
 * believable.
 */
function Score({ fit }: { fit: number }) {
  return (
    <span
      className={`hed text-[2rem] leading-none tabular-nums ${
        fit >= 70 ? "text-red" : fit >= 40 ? "text-ink" : "text-rule-strong"
      }`}
    >
      {fit}
    </span>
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
   * Whether this entry is open, once the reader has said so.
   *
   * A choice sticks until the list-wide control is pressed and not beyond — it
   * used to stick forever, so an entry shut by hand stayed shut through every
   * press of Expand all, with nothing on screen to explain why.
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
  // Nothing to reveal means no control. A control that does nothing when
  // pressed teaches the reader to distrust the rest of them.
  const expandable = Boolean(job.description || screen?.reason || detail);

  /**
   * Status as one word, set in the corner of the entry.
   *
   * Saving something used to move it to another tab, so it vanished from where
   * you were reading and you went looking for it. Entries stay put and carry
   * their state instead.
   */
  const status = appliedAt ? "Applied" : saved ? "Saved" : hidden ? "Hidden" : null;

  /** The stop signs, first and in red. */
  const stops: { text: string; note: string }[] = [];
  if (STOPS.has(verdict)) {
    stops.push({
      text: DEGREE_LABELS[verdict],
      note: `${DEGREE_NOTES[verdict]} ${
        aiDecided ? "Read by the AI from the posting text." : "Read by pattern match, not by AI."
      } Always check the original.`,
    });
  }
  if (screen?.judgedOn === "title_only") {
    stops.push({
      text: "Scored on title only",
      note: "The 500 characters this feed returned were company boilerplate — no duties, no requirements. The score reflects the job title and nothing else, so it is capped at 50.",
    });
  }
  if (screen?.yearsRequired) {
    stops.push({
      text: `Wants ${screen.yearsRequired}+ years`,
      note: `The posting asks for ${screen.yearsRequired}+ years. Where that is more than you have, the fit score is capped in code — not left to the model.`,
    });
  }

  /** The plain facts, in the order a classified ad states them. */
  const facts: { text: string; note?: string }[] = [];
  if (salary) {
    facts.push({
      text: job.salaryBasis === "predicted" ? `${salary} est.` : salary,
      note:
        job.salaryBasis === "predicted"
          ? "The employer did not state a salary. This is Adzuna's estimate, so it was never used to filter this job out."
          : "Stated by the employer.",
    });
  } else {
    facts.push({ text: "No salary listed" });
  }
  if (!STOPS.has(verdict)) {
    facts.push({ text: DEGREE_LABELS[verdict], note: DEGREE_NOTES[verdict] });
  }
  if (job.looksRemote) {
    facts.push({ text: "Remote", note: "The posting text mentions remote work." });
  }
  if (job.contractTime) facts.push({ text: humanise(job.contractTime) });
  if (posted) facts.push({ text: posted });
  facts.push({ text: country(job.country).name });
  if (job.foundVia.length > 1) {
    facts.push({
      text: `${job.foundVia.length} of your titles`,
      note: `Came back under ${job.foundVia.length} of the titles you searched: ${job.foundVia.join(", ")}. A role sitting across several things you can do is usually a better fit.`,
    });
  }

  return (
    <article className="listing group">
      <div className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-3 py-5">
        <div className="min-w-0">
          <h3 className="hed hed-md">
            <a
              href={job.url}
              target="_blank"
              rel="noopener noreferrer"
              className="decoration-rule-strong underline-offset-[3px] hover:text-red hover:underline"
            >
              {job.title}
            </a>
          </h3>

          <p className="byline mt-2">
            {job.company}
            <span className="mx-1.5" aria-hidden>
              &mdash;
            </span>
            {job.location}
          </p>

          {/* Stop signs, then facts. One line, middots between, exactly as a
              caption runs. */}
          <p className="mt-2.5 text-xs leading-relaxed text-ink-3">
            {stops.map((s, i) => (
              <span key={s.text}>
                {i > 0 && <span aria-hidden> · </span>}
                <span className="stop" title={s.note}>
                  {s.text}
                </span>
              </span>
            ))}
            {stops.length > 0 && facts.length > 0 && <span aria-hidden> · </span>}
            {facts.map((f, i) => (
              <span key={f.text} title={f.note}>
                {i > 0 && <span aria-hidden> · </span>}
                {f.text}
              </span>
            ))}
          </p>
        </div>

        <div className="flex flex-col items-end gap-1.5">
          {screen ? <Score fit={screen.fit} /> : <span className="text-rule-strong">&mdash;</span>}
          {status && <span className="kicker">{status}</span>}
        </div>

        {open && (screen?.reason || job.description) && (
          <div className="col-span-2 min-w-0">
            {screen?.reason && (
              <div className="aside aside-red">
                <p className="text-sm leading-relaxed">{screen.reason}</p>
                {detail && (
                  <p className="mt-2 text-xs leading-relaxed text-ink-3">
                    {screen.strengths.length > 0 && <>Fits &mdash; {screen.strengths.join(", ")}. </>}
                    {screen.gaps.length > 0 && <>Gaps &mdash; {screen.gaps.join(", ")}.</>}
                  </p>
                )}
              </div>
            )}
            {job.description && (
              <p className="mt-3 max-w-[62ch] text-sm leading-[1.75] text-ink-2">
                {job.description}
              </p>
            )}
          </div>
        )}

        {/*
          Actions appear on hover, on focus, or once the entry is open. Five
          bordered controls under every entry was most of the weight of the old
          list, and they are useless until you have decided to care about that
          entry. Always in the DOM and always reachable by keyboard — hidden
          behind hover alone would be a trap.
        */}
        <div
          className={`col-span-2 flex flex-wrap items-center gap-x-4 gap-y-1 transition-opacity duration-150 focus-within:opacity-100 ${
            open ? "opacity-100" : "opacity-0 group-hover:opacity-100"
          }`}
        >
          {expandable && (
            <button
              type="button"
              onClick={() => setOverride({ gen: generation, open: !open })}
              aria-expanded={open}
              className="btn btn-bare"
            >
              {open ? "Less" : "More"}
            </button>
          )}
          <a href={job.url} target="_blank" rel="noopener noreferrer" className="btn btn-bare">
            Open posting
          </a>
          <button
            type="button"
            onClick={() => onToggleApplied(job)}
            aria-pressed={Boolean(appliedAt)}
            className={`btn btn-bare ${appliedAt ? "text-good" : ""}`}
          >
            {appliedAt ? "Applied" : "Mark applied"}
          </button>
          <button
            type="button"
            onClick={() => onToggleSave(job)}
            aria-pressed={saved}
            className={`btn btn-bare ${saved ? "text-ink" : ""}`}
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
                : "Hide this from matches. It stays under Saved and Applied, and can be put back."
            }
            className={`btn btn-bare ml-auto ${hidden ? "text-red" : ""}`}
          >
            {hidden ? "Unhide" : "Hide"}
          </button>
        </div>
      </div>
    </article>
  );
}
