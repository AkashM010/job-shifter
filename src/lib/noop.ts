import { formatMoney } from "./format";
import type { CountryCode } from "./countries";
import type { FormState } from "./form";
import type { Job, RejectedJob } from "./types";

/**
 * Reports what each active filter actually did.
 *
 * The principle, the same one that governs the degree label: **never let
 * missing data look like data that passed.** "50 results with a ₹8,00,000
 * floor" is ambiguous — every posting may have stated a salary and cleared it,
 * or none may have stated one and the floor silently did nothing. Those look
 * identical on screen and mean opposite things.
 *
 * So every filter reports three numbers: how many postings it could even test,
 * how many it removed, and how many were shown untested because the feed said
 * nothing either way.
 */

export interface FilterNote {
  id: string;
  /** true when the filter could not test a single posting. */
  inert: boolean;
  text: string;
}

function countReason(rejected: RejectedJob[], reason: string): number {
  return rejected.filter((r) => r.reason === reason).length;
}

export function describeFilters(
  jobs: Job[],
  rejected: RejectedJob[],
  form: FormState,
): FilterNote[] {
  const notes: FilterNote[] = [];
  const total = jobs.length;
  if (total === 0) return notes;

  /* ---------- salary floor ---------- */
  const floors = (Object.entries(form.salaryFloors) as [CountryCode, number][]).filter(
    ([, amount]) => amount > 0,
  );
  if (floors.length > 0) {
    const floorText = floors.map(([code, amount]) => formatMoney(amount, code)).join(" / ");
    const stated = jobs.filter((job) => job.salaryBasis === "stated").length;
    const cut = countReason(rejected, "salary_below_floor");
    const untested = total - stated;

    if (stated === 0) {
      notes.push({
        id: "salary",
        inert: true,
        text: `No posting stated a salary, so your ${floorText} floor didn't apply.`,
      });
    } else {
      const first =
        untested > 0
          ? `${untested} of ${total} didn't state a salary and are shown regardless. `
          : `All ${total} stated a salary. `;
      const second =
        cut > 0
          ? `Of the ${stated} that did, ${cut} ${cut === 1 ? "was" : "were"} below your ${floorText} floor.`
          : `The ${stated} that did all cleared your ${floorText} floor.`;
      notes.push({ id: "salary", inert: false, text: first + second });
    }
  }

  /* ---------- remote only ---------- */
  if (form.remoteOnly) {
    const cut = countReason(rejected, "not_remote");
    notes.push(
      cut === total
        ? {
            id: "remote",
            inert: true,
            text: `Not one posting mentioned remote work, so remote-only removed everything. On a 500-character snippet that is as likely to mean the words came later as that the job is on-site.`,
          }
        : {
            id: "remote",
            inert: false,
            text: `Remote-only removed ${cut} that never mentioned remote work in the text we have.`,
          },
    );
  }

  /* ---------- excluded companies ---------- */
  if (form.excludeCompanies.trim()) {
    const cut = countReason(rejected, "excluded_company");
    notes.push({
      id: "excluded",
      inert: cut === 0,
      text:
        cut === 0
          ? "Your company exclusions matched nothing in these results."
          : `Your company exclusions removed ${cut}.`,
    });
  }

  /* ---------- degree required ---------- */
  if (form.hideDegreeRequired) {
    const cut = countReason(rejected, "degree_required");
    const decisive = jobs.filter(
      (job) => job.degree !== "unmentioned" && job.degree !== "unclear",
    ).length;
    notes.push({
      id: "degree",
      inert: cut === 0,
      text:
        cut === 0
          ? `No posting's text actually said a degree was required, so nothing was hidden. Only ${decisive} of ${total} said anything definite about education at all.`
          : `${cut} said outright that a degree is required and ${cut === 1 ? "was" : "were"} hidden. The filter never acts on silence.`,
    });
  }

  return notes;
}
