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
 * Compact is the default only when the list is long enough to need it. A search
 * returning eight results should just show them.
 *
 * Page state resets by remount — the caller keys this on the search — rather
 * than by an effect, so there is no render-then-correct flicker.
 */

const PER_PAGE = 25;
/** Below this the list is short enough to read as-is. */
const COMPACT_FROM = 20;

interface PagerProps {
  start: number;
  total: number;
  current: number;
  pageCount: number;
  onGo: (page: number) => void;
  /** Only the top pager carries the density toggle. */
  compact?: boolean;
  onToggleCompact?: () => void;
}

function Pager({
  start,
  total,
  current,
  pageCount,
  onGo,
  compact,
  onToggleCompact,
}: PagerProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-sm text-muted">
        Showing <strong className="text-text">{start + 1}</strong>&ndash;
        <strong className="text-text">{Math.min(start + PER_PAGE, total)}</strong> of{" "}
        {total.toLocaleString()}
      </p>
      <div className="flex items-center gap-2">
        {onToggleCompact && (
          <button
            type="button"
            onClick={onToggleCompact}
            className="rounded-lg border border-border-strong px-3 py-1.5 text-sm text-muted transition-colors hover:border-accent hover:text-accent"
          >
            {compact ? "Show details" : "Compact"}
          </button>
        )}
        <button
          type="button"
          onClick={() => onGo(current - 1)}
          disabled={current === 0}
          aria-label="Previous page"
          className="rounded-lg border border-border-strong px-3 py-1.5 text-sm text-muted transition-colors hover:border-accent hover:text-accent disabled:cursor-not-allowed disabled:opacity-40"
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
          className="rounded-lg border border-border-strong px-3 py-1.5 text-sm text-muted transition-colors hover:border-accent hover:text-accent disabled:cursor-not-allowed disabled:opacity-40"
        >
          Next &rarr;
        </button>
      </div>
    </div>
  );
}

interface Props {
  jobs: Job[];
  screening: Map<string, ScreenResult>;
  saved: Record<string, Job>;
  applied: Record<string, AppliedJob>;
  onToggleSave: (job: Job) => void;
  onToggleApplied: (job: Job) => void;
  onHide: (id: string) => void;
}

export default function ResultsList({
  jobs,
  screening,
  saved,
  applied,
  onToggleSave,
  onToggleApplied,
  onHide,
}: Props) {
  const [page, setPage] = useState(0);
  const [compact, setCompact] = useState(jobs.length >= COMPACT_FROM);
  const topRef = useRef<HTMLDivElement>(null);

  const pageCount = Math.max(1, Math.ceil(jobs.length / PER_PAGE));
  // Hiding a job can shorten the list under your feet; never strand the user on
  // a page that no longer exists.
  const current = Math.min(page, pageCount - 1);
  const start = current * PER_PAGE;
  const shown = jobs.slice(start, start + PER_PAGE);
  const paged = jobs.length > PER_PAGE;

  function goTo(next: number) {
    setPage(Math.min(Math.max(next, 0), pageCount - 1));
    // Land at the top of the list, not wherever the last page left you.
    topRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }

  return (
    <div className="space-y-3">
      <div ref={topRef} className="scroll-mt-4" />

      {paged && (
        <Pager
          start={start}
          total={jobs.length}
          current={current}
          pageCount={pageCount}
          onGo={goTo}
          compact={compact}
          onToggleCompact={
            jobs.length >= COMPACT_FROM ? () => setCompact((v) => !v) : undefined
          }
        />
      )}

      {shown.map((job) => (
        <JobCard
          key={job.id}
          job={job}
          screen={screening.get(job.id)}
          saved={Boolean(saved[job.id])}
          compact={compact}
          appliedAt={applied[job.id]?.at}
          onToggleSave={onToggleSave}
          onToggleApplied={onToggleApplied}
          onHide={onHide}
        />
      ))}

      {paged && (
        <Pager
          start={start}
          total={jobs.length}
          current={current}
          pageCount={pageCount}
          onGo={goTo}
        />
      )}
    </div>
  );
}
