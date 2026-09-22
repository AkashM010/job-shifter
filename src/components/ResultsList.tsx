"use client";

import { useRef, useState } from "react";
import JobCard from "./JobCard";
import type { ScreenResult } from "@/lib/gemini/screen";
import type { AppliedJob } from "@/lib/storage";
import type { Job } from "@/lib/types";

/**
 * A long results list, made navigable.
 *
 * A five-title search returns a couple of hundred postings. As one unbroken
 * column of full-height cards that is several minutes of scrolling and a lot of
 * DOM, with no way to tell where you are in it. So: pages of a fixed size, and
 * cards that collapse to a scannable line.
 *
 * Cards start collapsed at every length — a collapsed card is the job's
 * identity and its badges, which is what you scan a list for. Show details
 * opens the whole page when you want to read rather than scan.
 *
 * Page state resets by remount — the caller keys this on the search — rather
 * than by an effect, so there is no render-then-correct flicker.
 */

const PER_PAGE = 25;

interface ToolbarProps {
  start: number;
  total: number;
  current: number;
  pageCount: number;
  paged: boolean;
  onGo: (page: number) => void;
  /** Absent when the list is too short for collapsing to be worth offering. */
  compact?: boolean;
  onToggleCompact?: () => void;
}

/**
 * The row above and below the list: where you are in it, how much of each card
 * to show, and the way to the next page.
 *
 * The density toggle used to live inside the pager, so a list of 20 to 25
 * results — long enough that every card started collapsed, short enough to fit
 * on one page — collapsed the cards and then offered no way to open them all
 * again. The two things are independent and are now rendered independently.
 */
function Toolbar({
  start,
  total,
  current,
  pageCount,
  paged,
  onGo,
  compact,
  onToggleCompact,
}: ToolbarProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-sm text-muted">
        {paged ? (
          <>
            Showing <strong className="text-text">{start + 1}</strong>&ndash;
            <strong className="text-text">{Math.min(start + PER_PAGE, total)}</strong> of{" "}
            {total.toLocaleString()}
          </>
        ) : (
          <>
            <strong className="text-text">{total.toLocaleString()}</strong> shown
          </>
        )}
      </p>
      <div className="flex items-center gap-2">
        {onToggleCompact && (
          <button
            type="button"
            onClick={onToggleCompact}
            className="btn hover:border-accent hover:text-accent"
          >
            {compact ? "Show details" : "Compact"}
          </button>
        )}
        {paged && (
          <>
            <button
              type="button"
              onClick={() => onGo(current - 1)}
              disabled={current === 0}
              aria-label="Previous page"
              className="btn hover:border-accent hover:text-accent"
            >
              &larr; Previous
            </button>
            <span className="text-sm text-faint">
              {current + 1} / {pageCount}
            </span>
            <button
              type="button"
              onClick={() => onGo(current + 1)}
              disabled={current >= pageCount - 1}
              aria-label="Next page"
              className="btn hover:border-accent hover:text-accent"
            >
              Next &rarr;
            </button>
          </>
        )}
      </div>
    </div>
  );
}

interface Props {
  jobs: Job[];
  screening: Map<string, ScreenResult>;
  saved: Record<string, Job>;
  applied: Record<string, AppliedJob>;
  /** Ids hidden from matches. Saved and Applied still list them, labelled. */
  hidden: Set<string>;
  onToggleSave: (job: Job) => void;
  onToggleApplied: (job: Job) => void;
  onHide: (job: Job) => void;
}

export default function ResultsList({
  jobs,
  screening,
  saved,
  applied,
  hidden,
  onToggleSave,
  onToggleApplied,
  onHide,
}: Props) {
  const [page, setPage] = useState(0);
  /**
   * Every list starts collapsed, not only the long ones.
   *
   * A collapsed card is one row of identity and one row of badges, so twenty
   * of them fit where five open ones did. Show details opens the page; a card
   * opened on its own stays open until this control is pressed again.
   */
  const [compact, setCompact] = useState(true);
  /**
   * Counts presses of the open/collapse control.
   *
   * Cards remember being opened or shut by hand and stop following `compact`,
   * which is right until the reader presses the control that governs the whole
   * page — at which point a card sitting out is a control visibly not working.
   * The number moving on retires those remembered choices, and only then.
   */
  const [generation, setGeneration] = useState(0);
  const topRef = useRef<HTMLDivElement>(null);

  const pageCount = Math.max(1, Math.ceil(jobs.length / PER_PAGE));
  // Hiding a job can shorten the list under your feet; never strand the user on
  // a page that no longer exists.
  const current = Math.min(page, pageCount - 1);
  const start = current * PER_PAGE;
  const shown = jobs.slice(start, start + PER_PAGE);
  const paged = jobs.length > PER_PAGE;
  /** Cards start collapsed at any length, so the way to open them all has to be
   *  offered at any length too. */
  const collapsible = jobs.length > 0;

  function goTo(next: number) {
    setPage(Math.min(Math.max(next, 0), pageCount - 1));
    // Land at the top of the list, not wherever the last page left you.
    topRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }

  return (
    <div className="space-y-3">
      <div ref={topRef} className="scroll-mt-4" />

      {(paged || collapsible) && (
        <Toolbar
          start={start}
          total={jobs.length}
          current={current}
          pageCount={pageCount}
          paged={paged}
          onGo={goTo}
          compact={compact}
          onToggleCompact={
            collapsible
              ? () => {
                  setCompact((v) => !v);
                  setGeneration((g) => g + 1);
                }
              : undefined
          }
        />
      )}

      {shown.map((job) => (
        <JobCard
          key={job.id}
          job={job}
          screen={screening.get(job.id)}
          saved={Boolean(saved[job.id])}
          hidden={hidden.has(job.id)}
          compact={compact}
          generation={generation}
          appliedAt={applied[job.id]?.at}
          onToggleSave={onToggleSave}
          onToggleApplied={onToggleApplied}
          onHide={onHide}
        />
      ))}

      {paged && (
        <Toolbar
          start={start}
          total={jobs.length}
          current={current}
          pageCount={pageCount}
          paged
          onGo={goTo}
        />
      )}
    </div>
  );
}
