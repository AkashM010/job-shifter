import { NextResponse } from "next/server";
import { AdzunaError, fetchPage, hasCredentials } from "@/lib/adzuna";
import { applyCheapFilters, sortByDate } from "@/lib/filters";
import { country, isCountryCode, type CountryCode } from "@/lib/countries";
import { plural } from "@/lib/format";
import type { Job, SearchRequest, SearchResponse } from "@/lib/types";

/**
 * The only server-side piece in phase 1. It exists because the Adzuna keys are
 * ours and shared by everyone (PRD §08), so they must never reach a browser.
 * Nothing personal passes through here — a job title, a place, and a number.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_COUNTRIES = 6;
const MAX_PAGES = 3;
const PAGE_SIZE = 50;
/** Concurrent Adzuna requests. Low on purpose: the shared allowance is small
 *  and a burst is the fastest way to meet a rate limit. */
const CONCURRENCY = 4;

function badRequest(message: string) {
  return NextResponse.json({ error: message }, { status: 400 });
}

function parseRequest(raw: unknown): SearchRequest | string {
  if (typeof raw !== "object" || raw === null) return "The search request was malformed.";
  const body = raw as Record<string, unknown>;

  const what = typeof body.what === "string" ? body.what.trim().slice(0, 200) : "";
  if (!what) return "Enter a job title to search for.";

  const where = typeof body.where === "string" ? body.where.trim().slice(0, 200) : "";

  const rawCountries = Array.isArray(body.countries) ? body.countries : [];
  const countries = rawCountries
    .filter((c): c is string => typeof c === "string")
    .filter(isCountryCode);
  if (countries.length === 0) return "Pick at least one country to search in.";
  if (countries.length > MAX_COUNTRIES) {
    return `Search up to ${MAX_COUNTRIES} countries at a time — each one spends part of the shared daily allowance.`;
  }

  const salaryFloors: Partial<Record<CountryCode, number>> = {};
  if (typeof body.salaryFloors === "object" && body.salaryFloors !== null) {
    for (const [code, value] of Object.entries(body.salaryFloors)) {
      const amount = Number(value);
      if (isCountryCode(code) && Number.isFinite(amount) && amount > 0) {
        salaryFloors[code] = amount;
      }
    }
  }

  const excludeCompanies = Array.isArray(body.excludeCompanies)
    ? body.excludeCompanies
        .filter((c): c is string => typeof c === "string")
        .map((c) => c.trim())
        .filter(Boolean)
        .slice(0, 50)
    : [];

  const maxDaysOldRaw = Number(body.maxDaysOld);
  const maxDaysOld = Number.isFinite(maxDaysOldRaw)
    ? Math.min(Math.max(Math.trunc(maxDaysOldRaw), 0), 90)
    : 30;

  const pagesRaw = Number(body.pages);
  const pages = Number.isFinite(pagesRaw)
    ? Math.min(Math.max(Math.trunc(pagesRaw), 1), MAX_PAGES)
    : 1;

  return {
    what,
    where,
    countries: [...new Set(countries)],
    salaryFloors,
    remoteOnly: body.remoteOnly === true,
    excludeCompanies,
    maxDaysOld,
    pages,
  };
}

interface CountryHarvest {
  jobs: Job[];
  calls: number;
  note: string | null;
}

/**
 * All requested pages for one country, in sequence so we can stop early. A
 * short page means the feed is exhausted, and spending another call to
 * confirm that would waste part of a ~33-a-day budget.
 */
async function harvestCountry(code: CountryCode, req: SearchRequest): Promise<CountryHarvest> {
  const jobs: Job[] = [];
  let calls = 0;

  for (let page = 1; page <= req.pages; page++) {
    try {
      const batch = await fetchPage({
        code,
        what: req.what,
        where: req.where,
        maxDaysOld: req.maxDaysOld,
        page,
      });
      calls++;
      jobs.push(...batch);
      if (batch.length < PAGE_SIZE) break;
    } catch (error) {
      calls++;
      const message =
        error instanceof AdzunaError ? error.message : "An unexpected error occurred.";
      // One bad country must not sink the whole search — the others still ran.
      return { jobs, calls, note: `${country(code).name}: ${message}` };
    }
  }

  return { jobs, calls, note: null };
}

/** Runs tasks a few at a time rather than all at once. */
async function inBatches<T>(tasks: (() => Promise<T>)[], size: number): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < tasks.length; i += size) {
    out.push(...(await Promise.all(tasks.slice(i, i + size).map((task) => task()))));
  }
  return out;
}

export async function POST(request: Request) {
  if (!hasCredentials()) {
    return NextResponse.json(
      {
        error:
          "Job Sifter has no Adzuna credentials yet, so it cannot fetch any listings.",
        needsSetup: true,
      },
      { status: 503 },
    );
  }

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return badRequest("The search request was malformed.");
  }

  const parsed = parseRequest(raw);
  if (typeof parsed === "string") return badRequest(parsed);
  const req = parsed;

  const harvests = await inBatches(
    req.countries.map((code) => () => harvestCountry(code, req)),
    CONCURRENCY,
  );

  const fetched = harvests.flatMap((h) => h.jobs);
  const callsUsed = harvests.reduce((sum, h) => sum + h.calls, 0);
  const notes = harvests.map((h) => h.note).filter((n): n is string => n !== null);

  // Every country failing is a real failure, not an empty result set.
  if (fetched.length === 0 && notes.length === req.countries.length && notes.length > 0) {
    return NextResponse.json({ error: notes.join(" · ") }, { status: 502 });
  }

  const { kept, rejected } = applyCheapFilters(fetched, req);

  const response: SearchResponse = {
    kept: sortByDate(kept),
    rejected,
    fetched: fetched.length,
    callsUsed,
    notes: notes.length > 0 ? [...notes, `Results below exclude ${plural(notes.length, "country")}.`] : [],
  };

  return NextResponse.json(response);
}
