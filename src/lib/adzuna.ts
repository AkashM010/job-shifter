import { country, type CountryCode } from "./countries";
import { readDegreeRequirement } from "./degree";
import type { Job, SalaryBasis } from "./types";

const BASE = "https://api.adzuna.com/v1/api/jobs";
/** Adzuna's ceiling for one request, verified live. */
export const MAX_RESULTS_PER_PAGE = 50;
const TIMEOUT_MS = 15_000;

/** Shape of the bits of Adzuna's response we actually read. */
interface AdzunaResult {
  id?: string | number;
  title?: string;
  description?: string;
  redirect_url?: string;
  created?: string;
  company?: { display_name?: string };
  location?: { display_name?: string; area?: string[] };
  category?: { label?: string };
  salary_min?: number;
  salary_max?: number;
  salary_is_predicted?: string;
  contract_type?: string;
  contract_time?: string;
}

/**
 * The job-board allowance is ~1,000 calls a month — about 33 a day — and it is
 * ONE pool shared by everyone with the link (PRD §08). When it runs out the
 * cause is usually somebody else's searches, not a fault, so the wording says
 * so plainly and says when it comes back.
 */
export const SHARED_ALLOWANCE_MESSAGE =
  "The shared daily search allowance is used up. Everyone using this link draws on the same ~33 searches a day, so this resets tomorrow — nothing is broken, and your profile and saved jobs are untouched.";

export class AdzunaError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    /** True when the shared pool is exhausted rather than a transient fault. */
    readonly allowanceExhausted = false,
  ) {
    super(message);
    this.name = "AdzunaError";
  }
}

/**
 * Phrases that describe a *work arrangement*. Deliberately not the bare word
 * "remote", which appears in "remote desktop support" and "remote server
 * monitoring" — job titles, not remote jobs. Getting this wrong sends real
 * jobs to the rejected pile, so the list stays specific.
 */
const REMOTE_PHRASES = [
  "work from home",
  "work from anywhere",
  "working from home",
  "wfh",
  "fully remote",
  "100% remote",
  "fully-remote",
  "remote-first",
  "remote first",
  "remote work",
  "remote working",
  "remote position",
  "remote role",
  "remote job",
  "remote opportunity",
  "remote candidate",
  "work remotely",
  "working remotely",
  "telecommute",
  "telecommuting",
  "telework",
  "home-based",
  "home based",
  "location independent",
  "anywhere in the world",
  "distributed team",
];

export function looksRemote(title: string, description: string, location: string): boolean {
  const haystack = `${title} ${description} ${location}`.toLowerCase();
  return REMOTE_PHRASES.some((phrase) => haystack.includes(phrase));
}

function readSalary(r: AdzunaResult): { min: number | null; max: number | null; basis: SalaryBasis } {
  const min = typeof r.salary_min === "number" ? r.salary_min : null;
  const max = typeof r.salary_max === "number" ? r.salary_max : null;
  if (min === null && max === null) return { min, max, basis: "none" };
  // "1" means Adzuna estimated it because the employer didn't say. Treated as
  // a hint everywhere downstream, never as grounds for rejection.
  const basis: SalaryBasis = r.salary_is_predicted === "1" ? "predicted" : "stated";
  return { min, max, basis };
}

function normalise(r: AdzunaResult, code: CountryCode): Job | null {
  const id = r.id != null ? String(r.id) : null;
  const url = r.redirect_url;
  if (!id || !url) return null;

  const title = (r.title ?? "").replace(/<\/?[^>]+>/g, "").trim();
  const description = (r.description ?? "").replace(/<\/?[^>]+>/g, "").trim();
  const location = r.location?.display_name?.trim() ?? "";
  const { min, max, basis } = readSalary(r);

  return {
    id: `adzuna:${code}:${id}`,
    source: "adzuna",
    country: code,
    title: title || "Untitled role",
    company: r.company?.display_name?.trim() || "Company not listed",
    location: location || country(code).name,
    url,
    description,
    postedAt: r.created ?? null,
    salaryMin: min,
    salaryMax: max,
    salaryBasis: basis,
    currency: country(code).currency,
    contractType: r.contract_type ?? null,
    contractTime: r.contract_time ?? null,
    category: r.category?.label ?? null,
    looksRemote: looksRemote(title, description, location),
    foundVia: [],
    degree: readDegreeRequirement(title, description),
  };
}

/**
 * Which Adzuna account a search spends.
 *
 * Everyone shares one pool by default (PRD §08), which is ~33 searches a day
 * between all of us. A user who has added their own credentials spends their
 * own instead, and the result says which happened — an allowance nobody can
 * see is an allowance people are surprised by.
 */
export interface AdzunaCredentials {
  appId: string;
  appKey: string;
  /** Whose allowance this is, for the line shown under a search. */
  owner: "shared" | "own";
}

/** The shared credentials, or null when none are configured. */
export function sharedCredentials(): AdzunaCredentials | null {
  const appId = process.env.ADZUNA_APP_ID?.trim();
  const appKey = process.env.ADZUNA_APP_KEY?.trim();
  if (!appId || !appKey) return null;
  return { appId, appKey, owner: "shared" };
}

export interface FetchOptions {
  code: CountryCode;
  what: string;
  where: string;
  maxDaysOld: number;
  page: number;
  /** 1-50. Anything higher is silently served as 50. */
  perPage: number;
  credentials: AdzunaCredentials;
}

/**
 * One page of results from one country. That is exactly one API call against
 * the ~1,000/month allowance, so callers count these carefully.
 *
 * Note we do NOT pass Adzuna's own `salary_min` filter: it drops every posting
 * with no salary at all, and happily filters on salaries Adzuna guessed. The
 * salary floor is applied locally instead, where the rules are ours.
 */
export async function fetchPage(opts: FetchOptions): Promise<Job[]> {
  const { appId, appKey } = opts.credentials;
  if (!appId || !appKey) throw new AdzunaError("Adzuna credentials are not configured.");

  const url = new URL(`${BASE}/${opts.code}/search/${opts.page}`);
  url.searchParams.set("app_id", appId);
  url.searchParams.set("app_key", appKey);
  url.searchParams.set(
    "results_per_page",
    String(Math.min(Math.max(opts.perPage, 1), MAX_RESULTS_PER_PAGE)),
  );
  url.searchParams.set("content-type", "application/json");
  url.searchParams.set("sort_by", "date");
  if (opts.what.trim()) url.searchParams.set("what", opts.what.trim());
  if (opts.where.trim()) url.searchParams.set("where", opts.where.trim());
  if (opts.maxDaysOld > 0) url.searchParams.set("max_days_old", String(opts.maxDaysOld));

  let res: Response;
  try {
    res = await fetch(url, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { Accept: "application/json" },
      cache: "no-store",
    });
  } catch (cause) {
    const timedOut = cause instanceof Error && cause.name === "TimeoutError";
    throw new AdzunaError(timedOut ? "Adzuna took too long to answer." : "Could not reach Adzuna.");
  }

  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      const body = await res.text().catch(() => "");
      if (/quota|limit|exceed/i.test(body)) {
        throw new AdzunaError(SHARED_ALLOWANCE_MESSAGE, res.status, true);
      }
      throw new AdzunaError(
        opts.credentials.owner === "own"
          ? "Adzuna rejected the application id and key you added under Advanced. Check them, or clear them to go back to the shared allowance."
          : "Adzuna rejected the app id or key.",
        res.status,
      );
    }
    if (res.status === 429) {
      // Adzuna returns 429 both for going too fast and for the allowance being
      // gone. The allowance is shared between everyone using this link, so the
      // message has to say that — "rate limited" reads like our bug, when in
      // fact someone else may simply have used today's searches.
      throw new AdzunaError(SHARED_ALLOWANCE_MESSAGE, res.status, true);
    }
    throw new AdzunaError(`Adzuna returned an error (${res.status}).`, res.status);
  }

  const body = (await res.json()) as { results?: AdzunaResult[] };
  const results = Array.isArray(body.results) ? body.results : [];
  return results
    .map((r) => normalise(r, opts.code))
    .filter((job): job is Job => job !== null);
}

export function hasCredentials(): boolean {
  return sharedCredentials() !== null;
}

/** The allowance message, worded for whoever's pool actually ran out. */
export function allowanceMessage(owner: AdzunaCredentials["owner"]): string {
  return owner === "own"
    ? "Your own Adzuna allowance is used up for today. It resets tomorrow. Clearing your key under Advanced puts you back on the shared allowance in the meantime."
    : SHARED_ALLOWANCE_MESSAGE;
}
