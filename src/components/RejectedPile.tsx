"use client";

import { country } from "@/lib/countries";
import { plural } from "@/lib/format";
import { REJECT_LABELS, type RejectedJob, type RejectReason } from "@/lib/types";

interface Props {
  rejected: RejectedJob[];
  /** Offered when the seen filter is doing the cutting. */
  onShowSeen?: () => void;
  /**
   * Puts one hidden posting back.
   *
   * Hiding was previously a one-way door: a hidden job vanished from the
   * matches list, and the only control that could undo it lived on the card
   * that had just disappeared. This list is where the job now is, so this is
   * where the way back belongs.
   */
  onUnhide?: (id: string) => void;
}

/** Most-cut reason first, so the line leads with what is actually hurting. */
function group(rejected: RejectedJob[]): [RejectReason, RejectedJob[]][] {
  const groups = new Map<RejectReason, RejectedJob[]>();
  for (const item of rejected) {
    const bucket = groups.get(item.reason);
    if (bucket) bucket.push(item);
    else groups.set(item.reason, [item]);
  }
  return [...groups.entries()].sort((a, b) => b[1].length - a[1].length);
}

const MAX_SHOWN = 12;

/**
 * PRD §04: without this, a short list reads as a broken tool rather than a
 * strict one. With it, the user can see which rule is cutting too deep and
 * loosen it.
 */
export default function RejectedPile({ rejected, onShowSeen, onUnhide }: Props) {
  if (rejected.length === 0) return null;

  const grouped = group(rejected);
  const summary = grouped
    .map(([reason, items]) => `${items.length} ${REJECT_LABELS[reason]}`)
    .join(", ");
  const seenCut = grouped.find(([reason]) => reason === "already_seen")?.[1].length ?? 0;

  return (
    <details className="group rounded-xl border border-border bg-surface-2">
      <summary className="cursor-pointer list-none px-4 py-3 text-sm text-muted marker:content-['']">
        <span className="mr-1.5 inline-block text-faint transition-transform group-open:rotate-90">
          &#9656;
        </span>
        <strong className="font-semibold text-text">
          {plural(rejected.length, "job")} filtered out
        </strong>
        : {summary}
      </summary>

      <div className="border-t border-border px-4 pb-4 pt-3">
        {seenCut > 0 && onShowSeen && (
          <p className="mb-3 rounded-lg bg-surface px-3 py-2 text-sm text-muted">
            {plural(seenCut, "job")} came up in an earlier search.{" "}
            <button
              type="button"
              onClick={onShowSeen}
              className="font-medium text-accent underline underline-offset-2"
            >
              Show them anyway
            </button>
          </p>
        )}

        <div className="space-y-4">
          {grouped.map(([reason, items]) => (
            <section key={reason}>
              <h4 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-faint">
                {plural(items.length, "job")} &mdash; {REJECT_LABELS[reason]}
              </h4>
              <ul className="space-y-1">
                {items.slice(0, MAX_SHOWN).map(({ job, detail }) => (
                  <li key={job.id} className="text-sm leading-relaxed">
                    <a
                      href={job.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-muted underline-offset-2 hover:text-text hover:underline"
                    >
                      {job.title}
                    </a>
                    <span className="text-faint">
                      {" "}
                      &middot; {job.company} &middot; {country(job.country).name}
                      {detail ? ` — ${detail}` : ""}
                    </span>
                    {reason === "hidden_by_you" && onUnhide && (
                      <>
                        {" "}
                        <button
                          type="button"
                          onClick={() => onUnhide(job.id)}
                          className="font-medium text-accent underline underline-offset-2"
                        >
                          Unhide
                        </button>
                      </>
                    )}
                  </li>
                ))}
              </ul>
              {items.length > MAX_SHOWN && (
                <p className="mt-1 text-xs text-faint">
                  and {(items.length - MAX_SHOWN).toLocaleString()} more
                </p>
              )}
            </section>
          ))}
        </div>
      </div>
    </details>
  );
}
