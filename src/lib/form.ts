import { DEFAULT_COUNTRIES, type CountryCode } from "./countries";
import type { SearchRequest } from "./types";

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
  pages: number;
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
  pages: 1,
  excludeSeen: true,
  hideDegreeRequired: false,
};

export function splitCompanies(raw: string): string[] {
  return raw
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function toRequest(form: FormState): SearchRequest {
  return {
    what: form.what,
    where: form.where,
    countries: form.countries,
    salaryFloors: form.salaryFloors,
    remoteOnly: form.remoteOnly,
    excludeCompanies: splitCompanies(form.excludeCompanies),
    maxDaysOld: form.maxDaysOld,
    pages: form.pages,
  };
}

/** Worst case for this search: one call per country per page. The real number
 *  can be lower, because a short page ends that country early. */
export function estimateCalls(form: FormState): number {
  return form.countries.length * form.pages;
}
