"use client";

import { summariseAts } from "@/lib/resume/ats";
import type { AtsFinding, FindingSeverity } from "@/lib/resume/types";

const STYLE: Record<FindingSeverity, { chip: string; label: string }> = {
  breaks: { chip: "bg-bad-soft text-bad", label: "Breaks parsing" },
  risky: { chip: "bg-warn-soft text-warn", label: "Worth fixing" },
  unknown: { chip: "bg-surface-2 text-muted", label: "Can't tell" },
  fine: { chip: "bg-good-soft text-good", label: "Fine" },
};

/**
 * The format check of PRD §10 Part A, in plain language.
 *
 * "Can't tell" is a first-class result here rather than something rounded up to
 * "fine". A clean bill of health we cannot support would be the same mistake as
 * reading a truncated posting's silence as "no degree needed".
 */
export default function AtsReport({ findings }: { findings: AtsFinding[] }) {
  const { headline, worst } = summariseAts(findings);

  return (
    <section>
      <div
        className={`rounded-lg px-3 py-2 text-sm font-medium ${
          worst === "breaks"
            ? "bg-bad-soft text-bad"
            : worst === "risky"
              ? "bg-warn-soft text-warn"
              : "bg-good-soft text-good"
        }`}
      >
        {headline}
      </div>

      <ul className="mt-3 space-y-2.5">
        {findings.map((finding) => (
          <li key={finding.id} className="flex gap-2.5">
            <span
              className={`mt-0.5 h-fit shrink-0 rounded px-1.5 py-0.5 text-xs font-medium ${STYLE[finding.severity].chip}`}
            >
              {STYLE[finding.severity].label}
            </span>
            <div className="min-w-0">
              <p className="text-sm font-medium">{finding.title}</p>
              <p className="mt-0.5 text-sm leading-relaxed text-muted">{finding.detail}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
