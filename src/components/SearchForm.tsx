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
      onSubmit={(e) => {
        e.preventDefault();
        if (canSearch) onSubmit([typed]);
      }}
    >
      {/*
        The search line is set as a headline you are writing: serif, large,
        sitting on a rule rather than inside a box. It is the only thing on
        the page that should feel like typing.
      */}
      <p className="kicker">Search</p>
      <div className="mt-2 flex items-stretch gap-3">
        <div className="min-w-0 flex-1">
          <label className="sr-only" htmlFor="what">
            Job title or keywords
          </label>
          <input
            id="what"
            className="field field-hed"
            placeholder="a job title"
            value={form.what}
            onChange={(e) => set("what", e.target.value)}
            autoComplete="off"
          />
        </div>
        <button type="submit" disabled={!canSearch} className="btn btn-ink btn-lg shrink-0 self-end">
          {busy ? "Searching" : "Search"}
        </button>
      </div>

      {suggestedTitles.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="kicker">From your profile</span>
          {suggestedTitles.map((title) => (
            <button
              key={title}
              type="button"
              aria-pressed={form.what.trim().toLowerCase() === title.toLowerCase()}
              onClick={() => set("what", title)}
              className="chip"
            >
              {title}
            </button>
          ))}
        </div>
      )}

      <details className="disclosure mt-6">
        <summary>Refine</summary>
        <div className="mt-5 space-y-7">

      <div>
        <label className="label" htmlFor="where">
          City or area
        </label>
        <input
          id="where"
          className="field"
          placeholder="Anywhere"
          value={form.where}
          onChange={(e) => set("where", e.target.value)}
          autoComplete="off"
        />
      </div>

      <fieldset>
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
                className="chip"
              >
                {c.name}
              </button>
            );
          })}
        </div>
        <p className="mt-2 text-xs text-ink-3">
          Each country is a separate request, {plural(pages, "page")} deep. This search costs
          about <strong className="text-ink-2">{plural(calls, "call")}</strong>.
        </p>
      </fieldset>

      <fieldset>
        <legend className="label">
          Minimum salary{" "}
          <span className="font-normal normal-case text-ink-3">
            &mdash; per year, leave blank for no floor
          </span>
        </legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {form.countries.map((code) => {
            const c = country(code);
            return (
              <div key={code} className="flex items-center gap-2">
                <span className="w-28 shrink-0 text-sm text-ink-2">{c.name}</span>
                <div className="relative flex-1">
                  <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-sm text-ink-3">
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
        <p className="mt-2 text-xs text-ink-3">
          Only a salary the employer actually stated can fail this. Jobs with no salary, or one
          Adzuna estimated, are kept and flagged.
        </p>
      </fieldset>

      <div className="grid gap-5 sm:grid-cols-3">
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
          <p className="mt-1 text-xs leading-relaxed text-ink-3">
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

      <div className="aside">
        <label className="flex items-start gap-2 text-sm font-medium">
          <input
            type="checkbox"
            className="mt-0.5 size-4 accent-[var(--ink)]"
            checked={form.hideDegreeRequired}
            onChange={(e) => set("hideDegreeRequired", e.target.checked)}
          />
          Hide jobs whose text demands a degree
        </label>
        <p className="mt-1.5 pl-6 text-xs leading-relaxed text-ink-3">
          This filters only on postings that <em>say</em> a degree is required &mdash; a positive
          finding, trustworthy when it fires. It can never hide a job for staying silent, because
          Adzuna returns only the first 500 characters and most postings state education further
          down. Everything else is labelled, not filtered.
        </p>
      </div>

      <div className="flex flex-wrap gap-x-6 gap-y-3">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4 accent-[var(--ink)]"
            checked={form.remoteOnly}
            onChange={(e) => set("remoteOnly", e.target.checked)}
          />
          Remote roles only
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4 accent-[var(--ink)]"
            checked={form.excludeSeen}
            onChange={(e) => set("excludeSeen", e.target.checked)}
          />
          Hide jobs I have already seen
          {seenCount > 0 && <span className="text-ink-3">({seenCount.toLocaleString()})</span>}
        </label>
        {seenCount > 0 && (
          <button
            type="button"
            onClick={onClearHistory}
            className="text-sm text-ink-2 underline underline-offset-2 hover:text-ink"
          >
            Clear history
          </button>
        )}
      </div>

        </div>
      </details>

      {/* Cost stays visible whatever is folded away. An invisible cost is
          the one thing this project never allows. */}
      <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-rule pt-4 text-xs text-ink-3">
        <span>
          About <strong className="font-semibold text-ink-2">{plural(calls, "call")}</strong>
          {form.countries.length > 1 && <> &middot; {plural(pages, "page")} per country</>}
        </span>
        <span aria-hidden>&middot;</span>
        <span>
          {callsUsedToday} of ~{DAILY_CALL_ESTIMATE} used today, shared by everyone
        </span>
        {canSearchAll && (
          <button
            type="button"
            onClick={() => onSubmit(suggestedTitles)}
            disabled={busy}
            title={`${suggestedTitles.length} separate requests, one per title, merged afterwards. Expect roughly ${roughResults} postings — you will be asked before any are scored by the AI.`}
            className="btn btn-quiet"
          >
            All {suggestedTitles.length} titles &middot; ~{plural(allCalls, "call")}
          </button>
        )}
        {!typed && !busy && !overCap && <span>Type a title above to search.</span>}
        {overCap && (
          <span className="stop">
            {plural(calls, "call")} is over the {MAX_CALLS_PER_SEARCH}-call limit for one search.
            Lower the results per country, or pick fewer countries.
          </span>
        )}
        {allOverCap && suggestedTitles.length > 1 && (
          <p className="w-full text-xs leading-relaxed text-warn">
            Searching all {suggestedTitles.length} titles at {rounded} results each would be{" "}
            {plural(allCalls, "call")}, over the {MAX_CALLS_PER_SEARCH}-call limit. Lower the
            results per country to about {Math.floor(MAX_CALLS_PER_SEARCH / (suggestedTitles.length * form.countries.length)) * PAGE_SIZE}{" "}
            to search them all at once.
          </p>
        )}
        {canSearchAll && (
          <p className="body-note w-full">
            Searching all {suggestedTitles.length} could return around {roughResults} postings.
            Scoring that many against your resume is a separate, much larger cost in AI requests
            and waiting &mdash; you will be shown the figure and asked before any of it is spent.
          </p>
        )}
      </div>
    </form>
  );
}
