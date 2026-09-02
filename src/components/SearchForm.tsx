"use client";

import { COUNTRIES, country, type CountryCode } from "@/lib/countries";
import {
  actualResults,
  estimateCalls,
  MAX_CALLS_PER_SEARCH,
  PAGE_SIZE,
  pagesFor,
  type FormState,
} from "@/lib/form";
import { plural } from "@/lib/format";
import { DAILY_CALL_ESTIMATE } from "@/lib/storage";

interface Props {
  form: FormState;
  onChange: (next: FormState) => void;
  /** The titles to search, one request each. */
  onSubmit: (whats: string[]) => void;
  busy: boolean;
  callsUsedToday: number;
  seenCount: number;
  onClearHistory: () => void;
  /** From the profile. One click fills the search box (PRD §16). */
  suggestedTitles: string[];
}

const AGE_OPTIONS = [
  { value: 7, label: "Past week" },
  { value: 14, label: "Past 2 weeks" },
  { value: 30, label: "Past month" },
  { value: 90, label: "Past 3 months" },
];

export default function SearchForm({
  form,
  onChange,
  onSubmit,
  busy,
  callsUsedToday,
  seenCount,
  onClearHistory,
  suggestedTitles,
}: Props) {
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    onChange({ ...form, [key]: value });

  function toggleCountry(code: CountryCode) {
    const has = form.countries.includes(code);
    const countries = has
      ? form.countries.filter((c) => c !== code)
      : [...form.countries, code];
    if (countries.length === 0) return; // at least one, always
    const salaryFloors = { ...form.salaryFloors };
    if (has) delete salaryFloors[code];
    onChange({ ...form, countries, salaryFloors });
  }

  function setFloor(code: CountryCode, raw: string) {
    const salaryFloors = { ...form.salaryFloors };
    const amount = Number(raw.replace(/[^\d]/g, ""));
    if (!raw.trim() || !Number.isFinite(amount) || amount <= 0) delete salaryFloors[code];
    else salaryFloors[code] = amount;
    onChange({ ...form, salaryFloors });
  }

  const typed = form.what.trim();
  const calls = estimateCalls(form, 1);
  const allCalls = estimateCalls(form, suggestedTitles.length);
  const rounded = actualResults(form.resultsPerCountry);
  const pages = pagesFor(form.resultsPerCountry);
  // The cap belongs to the shared allowance, so it is explained, not silently
  // enforced: the user should know which lever to pull.
  const overCap = calls > MAX_CALLS_PER_SEARCH;
  const allOverCap = allCalls > MAX_CALLS_PER_SEARCH;
  const canSearch = typed.length > 0 && !busy && !overCap;
  const canSearchAll = suggestedTitles.length > 1 && !busy && !allOverCap;
  /** 50 a page, before merging. Only ever used to warn, never to promise. */
  const roughResults = allCalls * PAGE_SIZE;

  return (
    <form
      className="rounded-xl border border-border bg-surface p-5 sm:p-6"
      onSubmit={(e) => {
        e.preventDefault();
        if (canSearch) onSubmit([typed]);
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="what">
            Job title or keywords
          </label>
          <input
            id="what"
            className="field"
            placeholder="Support Engineer"
            value={form.what}
            onChange={(e) => set("what", e.target.value)}
            autoComplete="off"
          />
          {suggestedTitles.length > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-faint">
                From your profile &mdash; one at a time, or all at once below:
              </span>
              {suggestedTitles.map((title) => (
                <button
                  key={title}
                  type="button"
                  onClick={() => set("what", title)}
                  className={
                    form.what.trim().toLowerCase() === title.toLowerCase()
                      ? "rounded-full border border-accent bg-accent px-2.5 py-0.5 text-xs text-accent-fg"
                      : "rounded-full border border-border-strong px-2.5 py-0.5 text-xs text-muted transition-colors hover:border-accent hover:text-accent"
                  }
                >
                  {title}
                </button>
              ))}
            </div>
          )}
        </div>
        <div>
          <label className="label" htmlFor="where">
            City or area <span className="font-normal normal-case text-faint">&mdash; optional</span>
          </label>
          <input
            id="where"
            className="field"
            placeholder="Bengaluru"
            value={form.where}
            onChange={(e) => set("where", e.target.value)}
            autoComplete="off"
          />
        </div>
      </div>

      <fieldset className="mt-5">
        <legend className="label">Countries</legend>
        <div className="flex flex-wrap gap-1.5">
          {COUNTRIES.map((c) => {
            const on = form.countries.includes(c.code);
            return (
              <button
                key={c.code}
                type="button"
                aria-pressed={on}
                onClick={() => toggleCountry(c.code)}
                className={
                  on
                    ? "rounded-full border border-accent bg-accent px-3 py-1 text-sm text-accent-fg transition-colors"
                    : "rounded-full border border-border-strong bg-surface px-3 py-1 text-sm text-muted transition-colors hover:border-accent hover:text-text"
                }
              >
                {c.name}
              </button>
            );
          })}
        </div>
        <p className="mt-2 text-xs text-faint">
          Each country is a separate request, {plural(pages, "page")} deep. This search costs
          about <strong className="text-muted">{plural(calls, "call")}</strong>.
        </p>
      </fieldset>

      <fieldset className="mt-5">
        <legend className="label">
          Minimum salary{" "}
          <span className="font-normal normal-case text-faint">
            &mdash; per year, leave blank for no floor
          </span>
        </legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {form.countries.map((code) => {
            const c = country(code);
            return (
              <div key={code} className="flex items-center gap-2">
                <span className="w-28 shrink-0 text-sm text-muted">{c.name}</span>
                <div className="relative flex-1">
                  <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-sm text-faint">
                    {c.symbol}
                  </span>
                  <input
                    className="field pl-7"
                    inputMode="numeric"
                    placeholder="Any"
                    aria-label={`Minimum salary in ${c.name}`}
                    value={form.salaryFloors[code]?.toLocaleString(c.locale) ?? ""}
                    onChange={(e) => setFloor(code, e.target.value)}
                  />
                </div>
              </div>
            );
          })}
        </div>
        <p className="mt-2 text-xs text-faint">
          Only a salary the employer actually stated can fail this. Jobs with no salary, or one
          Adzuna estimated, are kept and flagged.
        </p>
      </fieldset>

      <div className="mt-5 grid gap-4 sm:grid-cols-3">
        <div>
          <label className="label" htmlFor="age">
            Posted within
          </label>
          <select
            id="age"
            className="field"
            value={form.maxDaysOld}
            onChange={(e) => set("maxDaysOld", Number(e.target.value))}
          >
            {AGE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="results">
            Results per country
          </label>
          <input
            id="results"
            className="field"
            inputMode="numeric"
            value={form.resultsPerCountry || ""}
            placeholder={String(PAGE_SIZE)}
            onChange={(e) => {
              const typed = Number(e.target.value.replace(/[^\d]/g, ""));
              set("resultsPerCountry", Number.isFinite(typed) ? typed : 0);
            }}
            onBlur={() => {
              if (!form.resultsPerCountry) set("resultsPerCountry", PAGE_SIZE);
            }}
          />
          <p className="mt-1 text-xs leading-relaxed text-faint">
            {form.resultsPerCountry > 0 && rounded !== form.resultsPerCountry
              ? `You will get ${rounded} — above ${PAGE_SIZE}, Adzuna only sells whole pages of ${PAGE_SIZE}.`
              : `Any number works. Under ${PAGE_SIZE} it is exact and still one call — the cheapest way to keep the list, and the AI scoring, small.`}
          </p>
        </div>
        <div>
          <label className="label" htmlFor="exclude">
            Skip these companies
          </label>
          <input
            id="exclude"
            className="field"
            placeholder="Agency Ltd, Staffing Co"
            value={form.excludeCompanies}
            onChange={(e) => set("excludeCompanies", e.target.value)}
            autoComplete="off"
          />
        </div>
      </div>

      <div className="mt-5 rounded-lg border border-border bg-surface-2 p-3">
        <label className="flex items-start gap-2 text-sm font-medium">
          <input
            type="checkbox"
            className="mt-0.5 size-4 accent-accent"
            checked={form.hideDegreeRequired}
            onChange={(e) => set("hideDegreeRequired", e.target.checked)}
          />
          Hide jobs whose text demands a degree
        </label>
        <p className="mt-1.5 pl-6 text-xs leading-relaxed text-faint">
          This filters only on postings that <em>say</em> a degree is required &mdash; a positive
          finding, trustworthy when it fires. It can never hide a job for staying silent, because
          Adzuna returns only the first 500 characters and most postings state education further
          down. Everything else is labelled, not filtered.
        </p>
      </div>

      <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4 accent-accent"
            checked={form.remoteOnly}
            onChange={(e) => set("remoteOnly", e.target.checked)}
          />
          Remote roles only
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4 accent-accent"
            checked={form.excludeSeen}
            onChange={(e) => set("excludeSeen", e.target.checked)}
          />
          Hide jobs I have already seen
          {seenCount > 0 && <span className="text-faint">({seenCount.toLocaleString()})</span>}
        </label>
        {seenCount > 0 && (
          <button
            type="button"
            onClick={onClearHistory}
            className="text-sm text-muted underline underline-offset-2 hover:text-text"
          >
            Clear history
          </button>
        )}
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-4 border-t border-border pt-5">
        <button
          type="submit"
          disabled={!canSearch}
          className="rounded-lg bg-accent px-5 py-2.5 text-sm font-semibold text-accent-fg transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-45"
        >
          {busy ? "Searching..." : "Search"}
        </button>
        {canSearchAll && (
          <button
            type="button"
            onClick={() => onSubmit(suggestedTitles)}
            disabled={busy}
            title={`${suggestedTitles.length} separate requests, one per title, merged afterwards. Expect roughly ${roughResults} postings — you will be asked before any are scored by the AI.`}
            className="rounded-lg border border-accent px-4 py-2.5 text-sm font-medium text-accent transition-colors hover:bg-accent-soft disabled:opacity-45"
          >
            Search all {suggestedTitles.length} titles
            <span className="ml-1.5 font-normal text-faint">~{plural(allCalls, "call")}</span>
          </button>
        )}
        {!typed && !busy && !overCap && (
          <span className="text-sm text-muted">Enter a job title to search.</span>
        )}
        {overCap && (
          <span className="text-sm text-bad">
            {plural(calls, "call")} is over the {MAX_CALLS_PER_SEARCH}-call limit for one search.
            Lower the results per country, or pick fewer countries.
          </span>
        )}
        <span className="ml-auto text-xs text-faint">
          {callsUsedToday} of ~{DAILY_CALL_ESTIMATE} daily calls used from this browser &middot;
          the allowance is shared by everyone
        </span>
        {allOverCap && suggestedTitles.length > 1 && (
          <p className="w-full text-xs leading-relaxed text-warn">
            Searching all {suggestedTitles.length} titles at {rounded} results each would be{" "}
            {plural(allCalls, "call")}, over the {MAX_CALLS_PER_SEARCH}-call limit. Lower the
            results per country to about {Math.floor(MAX_CALLS_PER_SEARCH / (suggestedTitles.length * form.countries.length)) * PAGE_SIZE}{" "}
            to search them all at once.
          </p>
        )}
        {canSearchAll && (
          <p className="w-full text-xs leading-relaxed text-faint">
            Searching all {suggestedTitles.length} could return around {roughResults} postings.
            Scoring that many against your resume is a separate, much larger cost in AI requests
            and waiting &mdash; you will be shown the figure and asked before any of it is spent.
          </p>
        )}
      </div>
    </form>
  );
}
