import { DEFAULT_COUNTRIES, type CountryCode } from "./countries";
import type { SearchRequest } from "./types";

/**
 * Adzuna's ceiling for ONE request, verified live: ask for 200 and you get 50.
 * Below it the number is honoured exactly — asked for 10, got 10 — which makes
 * a small value the cheapest lever in the whole app: fewer postings means
 * fewer AI requests and less waiting, at no cost in API calls.
 */
export const PAGE_SIZE = 50;
/** Total calls one press may spend. The allowance is ~33 a day, shared. */
export const MAX_CALLS_PER_SEARCH = 18;
/** Deep enough for anyone, and still inside the per-search call cap. */
export const MAX_RESULTS_PER_COUNTRY = PAGE_SIZE * MAX_CALLS_PER_SEARCH;

/** What the form holds. Kept separate from SearchRequest because a couple of
 *  fields (raw exclusion text, the seen toggle) never travel to the server. */
export interface FormState {
  what: string;
  where: string;
  countries: CountryCode[];
  salaryFloors: Partial<Record<CountryCode, number>>;
  remoteOnly: boolean;
  /** Free text — split on commas when the search runs. */
  excludeCompanies: string;
  maxDaysOld: number;
  /**
   * How many postings to pull per country, per title. Free-entry rather than a
   * fixed menu — but Adzuna hard-caps a single request at 50 and silently
   * ignores anything higher (asked for 200, got 50), so this rounds up to whole
   * pages of 50 and each page is one call against the shared allowance.
   */
  resultsPerCountry: number;
  /** Applied in the browser, because the history lives there. */
  excludeSeen: boolean;
  /** Off by default: a text match is not sure enough to silently bin jobs. */
  hideDegreeRequired: boolean;
}

export const DEFAULT_FORM: FormState = {
  what: "",
  where: "",
  countries: DEFAULT_COUNTRIES,
  salaryFloors: {},
  remoteOnly: false,
  excludeCompanies: "",
  maxDaysOld: 30,
  resultsPerCountry: PAGE_SIZE,
  excludeSeen: true,
  hideDegreeRequired: false,
};

export function splitCompanies(raw: string): string[] {
  return raw
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function toRequest(form: FormState, whats: string[]): SearchRequest {
  return {
    whats,
    where: form.where,
    countries: form.countries,
    salaryFloors: form.salaryFloors,
    remoteOnly: form.remoteOnly,
    excludeCompanies: splitCompanies(form.excludeCompanies),
    maxDaysOld: form.maxDaysOld,
    ...fetchPlan(form.resultsPerCountry),
  };
}

/**
 * How to ask Adzuna for this many postings.
 *
 * Under 50 it is a single request for exactly that number — so 15 means 15,
 * one call, fifteen postings to score. At 50 or more it becomes whole pages of
 * 50, because that is the largest single request Adzuna will serve.
 */
export function fetchPlan(results: number): { pages: number; perPage: number } {
  const wanted = Number.isFinite(results) ? Math.trunc(results) : PAGE_SIZE;
  const clamped = Math.min(Math.max(wanted, 1), MAX_RESULTS_PER_COUNTRY);
  if (clamped <= PAGE_SIZE) return { pages: 1, perPage: clamped };
  return { pages: Math.ceil(clamped / PAGE_SIZE), perPage: PAGE_SIZE };
}

export function pagesFor(results: number): number {
  return fetchPlan(results).pages;
}

/** What you will actually receive, which above 50 is not what you asked for. */
export function actualResults(results: number): number {
  const { pages, perPage } = fetchPlan(results);
  return pages * perPage;
}

/** Worst case: one call per title, per country, per page. The real number can
 *  be lower, because a short page ends that combination early. */
export function estimateCalls(form: FormState, titleCount = 1): number {
  return Math.max(1, titleCount) * form.countries.length * pagesFor(form.resultsPerCountry);
}
