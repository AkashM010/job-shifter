import { formatMoney } from "./format";
import type { CountryCode } from "./countries";
import type { Job, RejectedJob, RejectReason, SearchRequest } from "./types";

/**
 * The cheap filters of PRD §05, step 3: plain comparisons, no AI, no cost.
 * They run before anything expensive so the AI step (phase 2) only ever sees
 * postings that already passed on facts.
 *
 * Each job collects at most one rejection reason — the first it trips — so the
 * counts in the rejected pile always add up to the number thrown out.
 */

function normalise(value: string): string {
  return value.toLowerCase().replace(/\s+/g, " ").trim();
}

/** Duplicate key: same role, same employer, same city. Deliberately includes
 *  the city so an employer hiring one title across five cities keeps five
 *  listings rather than collapsing into one. */
function dedupeKey(job: Job): string {
  const city = normalise(job.location.split(",")[0] ?? "");
  return `${normalise(job.title)}|${normalise(job.company)}|${city}`;
}

function failsSalaryFloor(job: Job, floor: number): boolean {
  // A salary Adzuna guessed is not a fact the employer stated, and rejecting on
  // a guess quietly loses real jobs. Only stated pay can fail the floor.
  if (floor <= 0 || job.salaryBasis !== "stated") return false;
  // Judge on the top of the range: a ₹6–10L posting clears a ₹8L floor.
  const ceiling = job.salaryMax ?? job.salaryMin;
  return ceiling !== null && ceiling < floor;
}

function excludedBy(job: Job, excludeCompanies: string[]): string | null {
  const company = normalise(job.company);
  return excludeCompanies.find((needle) => company.includes(normalise(needle))) ?? null;
}

export interface FilterOutcome {
  kept: Job[];
  rejected: RejectedJob[];
}

export function applyCheapFilters(jobs: Job[], req: SearchRequest): FilterOutcome {
  const kept: Job[] = [];
  const rejected: RejectedJob[] = [];
  const seenKeys = new Set<string>();
  const seenUrls = new Set<string>();

  for (const job of jobs) {
    const reject = (reason: RejectReason, detail?: string) => {
      rejected.push({ job, reason, detail });
    };

    const excluded = excludedBy(job, req.excludeCompanies);
    if (excluded) {
      reject("excluded_company", `"${job.company}" matches your exclusion "${excluded}"`);
      continue;
    }

    if (req.remoteOnly && !job.looksRemote) {
      reject("not_remote", "the posting never mentions remote or work-from-home");
      continue;
    }

    const floor = req.salaryFloors[job.country as CountryCode] ?? 0;
    if (failsSalaryFloor(job, floor)) {
      const ceiling = job.salaryMax ?? job.salaryMin ?? 0;
      reject(
        "salary_below_floor",
        `${formatMoney(ceiling, job.country)} tops out under your ${formatMoney(floor, job.country)} floor`,
      );
      continue;
    }

    const key = dedupeKey(job);
    if (seenKeys.has(key) || seenUrls.has(job.url)) {
      reject("duplicate", "the same role from the same employer appears earlier in these results");
      continue;
    }
    seenKeys.add(key);
    seenUrls.add(job.url);

    kept.push(job);
  }

  return { kept, rejected };
}

/** Newest first. Phase 1 has no fit score to rank by — that arrives with the
 *  AI judgement in phase 2. */
export function sortByDate(jobs: Job[]): Job[] {
  return [...jobs].sort((a, b) => {
    const at = a.postedAt ? Date.parse(a.postedAt) : 0;
    const bt = b.postedAt ? Date.parse(b.postedAt) : 0;
    return (Number.isNaN(bt) ? 0 : bt) - (Number.isNaN(at) ? 0 : at);
  });
}
