import type { CountryCode } from "./countries";
import type { DegreeVerdict } from "./degree";

/** Why a posting was thrown out. Every rejection carries one, so the
 *  rejected pile can explain itself (PRD §04). */
export type RejectReason =
  | "salary_below_floor"
  | "not_remote"
  | "excluded_company"
  | "duplicate"
  | "already_seen"
  | "hidden_by_you"
  | "degree_required";

/** Each label is written to read correctly straight after a number, for any
 *  number — "1 hidden by you", "42 hidden by you". So no singular nouns. */
export const REJECT_LABELS: Record<RejectReason, string> = {
  salary_below_floor: "below your salary floor",
  not_remote: "with no sign of remote work",
  excluded_company: "from a company you excluded",
  duplicate: "already listed elsewhere in these results",
  already_seen: "already seen in an earlier search",
  hidden_by_you: "hidden by you",
  degree_required: "demanding a degree",
};

/** How the salary on a posting should be read. Adzuna predicts a salary when
 *  the employer didn't state one, and a predicted figure is not a fact — so we
 *  never reject on one. */
export type SalaryBasis = "stated" | "predicted" | "none";

export interface Job {
  /** Adzuna's id, namespaced by country so ids never collide across feeds. */
  id: string;
  source: "adzuna";
  country: CountryCode;
  title: string;
  company: string;
  location: string;
  url: string;
  description: string;
  postedAt: string | null;
  salaryMin: number | null;
  salaryMax: number | null;
  salaryBasis: SalaryBasis;
  currency: string;
  contractType: string | null;
  contractTime: string | null;
  category: string | null;
  /** Keyword guess, not a fact — Adzuna has no remote field. */
  looksRemote: boolean;
  /**
   * Which of your searched titles surfaced this posting. More than one is a
   * signal in itself: the role sits across several things you can do.
   */
  foundVia: string[];
  /** Free text-match reading of the degree requirement (PRD §09). A hint the
   *  phase 2 model replaces, never a certainty. */
  degree: DegreeVerdict;
}

export interface RejectedJob {
  job: Job;
  reason: RejectReason;
  /** Human-readable specifics, e.g. "₹4,00,000 < ₹8,00,000". */
  detail?: string;
}

export interface SearchRequest {
  /**
   * One search per title. Adzuna ANDs the words in a single `what`, so
   * "QA Analyst Automation Tester" in one box asks for postings containing all
   * four words — measured live, that turned 344 results into 1. Separate
   * requests are the only correct way to search several titles.
   */
  whats: string[];
  where: string;
  countries: CountryCode[];
  /** Salary floor per country, keyed by country code. Absent or 0 = no floor. */
  salaryFloors: Partial<Record<CountryCode, number>>;
  remoteOnly: boolean;
  excludeCompanies: string[];
  maxDaysOld: number;
  /** Pages to pull per country, per title. Each page is one API call. */
  pages: number;
  /** Results in one request. Adzuna honours anything up to 50 exactly, so a
   *  small number here is the cheapest way to keep the pile small. */
  perPage: number;
}

/** What one title's search returned, so a partial failure is visible. */
export interface TitleOutcome {
  title: string;
  fetched: number;
  calls: number;
  error?: string;
}

export interface SearchResponse {
  kept: Job[];
  rejected: RejectedJob[];
  /** Total postings returned by the feeds before any merging or filtering. */
  fetched: number;
  perTitle: TitleOutcome[];
  /**
   * Postings that came back under more than one title and were merged on
   * Adzuna's own id. Exact, lossless, and not listed as rejections — they are
   * one posting, not two. Distinct-id near-duplicates are a separate,
   * fallible judgement and DO appear in the rejected pile.
   */
  mergedExact: number;
  /** API calls actually spent on this search. */
  callsUsed: number;
  /**
   * Whose Adzuna allowance paid for it — the pool everyone shares, or this
   * user's own credentials from the Advanced section. Shown on screen: an
   * allowance you cannot see is one you get surprised by.
   */
  allowance: "shared" | "own";
  /** Per-country notes — a country that errored shouldn't fail the whole search. */
  notes: string[];
}

export interface ApiError {
  error: string;
  /** Set when the server has no Adzuna credentials, so the UI can show setup help. */
  needsSetup?: boolean;
  /** Set when there is no valid session — the UI shows the sign-in screen. */
  signedOut?: boolean;
  /** Set when the shared daily job-board allowance is spent. */
  allowanceExhausted?: boolean;
}
