import { NextResponse } from "next/server";
import {
  AdzunaError,
  allowanceMessage,
  fetchPage,
  sharedCredentials,
  type AdzunaCredentials,
} from "@/lib/adzuna";
import { applyCheapFilters, sortByDate } from "@/lib/filters";
import { country, isCountryCode, type CountryCode } from "@/lib/countries";
import { plural } from "@/lib/format";
import { supabaseConfigured } from "@/lib/supabase/config";
import { currentUser, serverSupabase, SIGNED_OUT_MESSAGE } from "@/lib/supabase/server";
import type { Job, SearchRequest, SearchResponse, TitleOutcome } from "@/lib/types";

/**
 * The only server-side piece. It exists because Adzuna credentials must never
 * reach a browser — the shared ones because they are ours, a user's own because
 * they are a credential like any other. Nothing personal passes through here:
 * job titles, a place, and a number.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_COUNTRIES = 6;
const MAX_TITLES = 6;
/** titles x countries x pages. A hard ceiling on what one press can spend of a
 *  ~1,000-a-month allowance shared by everyone. Pages are bounded by it too:
 *  no single search can exceed this however deep it asks to go. */
const MAX_CALLS_PER_SEARCH = 18;
const MAX_PAGES = MAX_CALLS_PER_SEARCH;
const PAGE_SIZE = 50;
const CONCURRENCY = 4;

function badRequest(message: string) {
  return NextResponse.json({ error: message }, { status: 400 });
}

function parseRequest(raw: unknown): SearchRequest | string {
  if (typeof raw !== "object" || raw === null) return "The search request was malformed.";
  const body = raw as Record<string, unknown>;

  const whats = (Array.isArray(body.whats) ? body.whats : [])
    .filter((value): value is string => typeof value === "string")
    .map((value) => value.trim().slice(0, 200))
    .filter(Boolean);
  const uniqueWhats = [...new Map(whats.map((w) => [w.toLowerCase(), w])).values()];
  if (uniqueWhats.length === 0) return "Enter a job title to search for.";
  if (uniqueWhats.length > MAX_TITLES) {
    return `Search up to ${MAX_TITLES} job titles at a time — each one is a separate request.`;
  }

  const where = typeof body.where === "string" ? body.where.trim().slice(0, 200) : "";

  const rawCountries = Array.isArray(body.countries) ? body.countries : [];
  const countries = [
    ...new Set(
      rawCountries.filter((c): c is string => typeof c === "string").filter(isCountryCode),
    ),
  ];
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

  // Adzuna honours anything up to 50 exactly, so a small value here is a real
  // saving — fewer postings to score, at the same one API call.
  const perPageRaw = Number(body.perPage);
  const perPage = Number.isFinite(perPageRaw)
    ? Math.min(Math.max(Math.trunc(perPageRaw), 1), PAGE_SIZE)
    : PAGE_SIZE;

  if (uniqueWhats.length * countries.length * pages > MAX_CALLS_PER_SEARCH) {
    return `That combination would spend up to ${uniqueWhats.length * countries.length * pages} API calls in one press. Reduce the titles, countries or results per country to stay under ${MAX_CALLS_PER_SEARCH}.`;
  }

  return {
    whats: uniqueWhats,
    where,
    countries,
    salaryFloors,
    remoteOnly: body.remoteOnly === true,
    excludeCompanies,
    maxDaysOld,
    pages,
    perPage,
  };
}

interface Harvest {
  jobs: Job[];
  calls: number;
  note: string | null;
  /** The shared pool is gone; every other request will fail the same way. */
  exhausted?: boolean;
}

/**
 * Which Adzuna account this user's searches spend.
 *
 * Their own if they added one under Advanced, otherwise the shared pool. The
 * values are read here, on the server, and never sent to the browser — the
 * account route reports only whether one exists.
 */
async function credentialsFor(userId: string | null): Promise<AdzunaCredentials | null> {
  if (userId) {
    const supabase = await serverSupabase();
    const { data } = (await supabase
      ?.from("settings")
      .select("adzuna_app_id, adzuna_app_key")
      .eq("user_id", userId)
      .maybeSingle()) ?? { data: null };
    const row = data as { adzuna_app_id: string | null; adzuna_app_key: string | null } | null;
    if (row?.adzuna_app_id && row.adzuna_app_key) {
      return { appId: row.adzuna_app_id, appKey: row.adzuna_app_key, owner: "own" };
    }
  }
  return sharedCredentials();
}

/**
 * All requested pages for one title in one country, in sequence so we can stop
 * early. A short page means the feed is exhausted, and spending another call to
 * confirm that would waste part of a ~33-a-day budget.
 */
async function harvest(
  what: string,
  code: CountryCode,
  req: SearchRequest,
  credentials: AdzunaCredentials,
): Promise<Harvest> {
  const jobs: Job[] = [];
  let calls = 0;

  for (let page = 1; page <= req.pages; page++) {
    try {
      const batch = await fetchPage({
        code,
        what,
        where: req.where,
        maxDaysOld: req.maxDaysOld,
        page,
        perPage: req.perPage,
        credentials,
      });
      calls++;
      // Remember which title surfaced this, before any merging.
      jobs.push(...batch.map((job) => ({ ...job, foundVia: [what] })));
      if (batch.length < req.perPage) break;
    } catch (error) {
      calls++;
      const message =
        error instanceof AdzunaError ? error.message : "An unexpected error occurred.";
      const exhausted = error instanceof AdzunaError && error.allowanceExhausted;
      // Exhaustion is about the shared pool, not about this country, so it is
      // not prefixed with a country name.
      return {
        jobs,
        calls,
        note: exhausted ? message : `${country(code).name}: ${message}`,
        exhausted,
      };
    }
  }

  return { jobs, calls, note: null };
}

async function inBatches<T>(tasks: (() => Promise<T>)[], size: number): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < tasks.length; i += size) {
    out.push(...(await Promise.all(tasks.slice(i, i + size).map((task) => task()))));
  }
  return out;
}

/**
 * Merges the same posting found under several titles.
 *
 * Adzuna's id is the identity. Nothing else is safe: the same posting comes
 * back with DIFFERENT title markup per search, because Adzuna wraps matched
 * terms in <strong>, and with a different `redirect_url` because it carries a
 * per-request tracking token. Measured on a live pair of searches, three
 * postings appeared in both and not one had a matching raw title or url.
 *
 * So this merge is exact and lossless — one posting stays one posting — and it
 * is NOT reported as a rejection, because nothing was rejected. Judging
 * distinct ids to be the same job is a separate, fallible call that happens
 * later in the cheap filters, and that one does show its work.
 */
function mergeById(jobs: Job[]): { merged: Job[]; mergedExact: number } {
  const byId = new Map<string, Job>();
  let mergedExact = 0;

  for (const job of jobs) {
    const existing = byId.get(job.id);
    if (!existing) {
      byId.set(job.id, job);
      continue;
    }
    mergedExact++;
    const foundVia = [...new Set([...existing.foundVia, ...job.foundVia])];
    // Keep the copy with the longer description: identical postings, but the
    // highlighting differs per search term and one may have been truncated
    // marginally differently.
    const richer = job.description.length > existing.description.length ? job : existing;
    byId.set(job.id, { ...richer, foundVia });
  }

  return { merged: [...byId.values()], mergedExact };
}

export async function POST(request: Request) {
  // Guarding the UI alone would leave this route open, and a stranger who found
  // the URL could burn the ~33-a-day Adzuna allowance everyone shares. The
  // session is re-validated with Supabase here, not merely decoded from a
  // cookie the client could have written.
  const user = supabaseConfigured() ? await currentUser() : null;
  if (supabaseConfigured() && !user) {
    return NextResponse.json({ error: SIGNED_OUT_MESSAGE, signedOut: true }, { status: 401 });
  }

  const credentials = await credentialsFor(user?.id ?? null);
  if (!credentials) {
    return NextResponse.json(
      {
        error: "Job Sifter has no Adzuna credentials yet, so it cannot fetch any listings.",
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

  // One task per title per country. Titles must be separate requests: Adzuna
  // ANDs the words inside a single `what`.
  const tasks = req.whats.flatMap((what) =>
    req.countries.map(
      (code) => async () => ({ what, ...(await harvest(what, code, req, credentials)) }),
    ),
  );
  const harvests = await inBatches(tasks, CONCURRENCY);

  const perTitle: TitleOutcome[] = req.whats.map((title) => {
    const mine = harvests.filter((h) => h.what === title);
    const errors = mine.map((h) => h.note).filter((n): n is string => n !== null);
    return {
      title,
      fetched: mine.reduce((sum, h) => sum + h.jobs.length, 0),
      calls: mine.reduce((sum, h) => sum + h.calls, 0),
      ...(errors.length > 0 ? { error: errors.join(" · ") } : {}),
    };
  });

  const fetchedJobs = harvests.flatMap((h) => h.jobs);
  const callsUsed = harvests.reduce((sum, h) => sum + h.calls, 0);
  const notes = harvests.map((h) => h.note).filter((n): n is string => n !== null);

  // The shared allowance being gone is one fact about the whole search, and it
  // deserves its own message rather than being buried in a list of per-country
  // failures that all say the same thing.
  const exhausted = harvests.some((h) => h.exhausted);
  if (exhausted && fetchedJobs.length === 0) {
    return NextResponse.json(
      { error: allowanceMessage(credentials.owner), allowanceExhausted: true },
      { status: 429 },
    );
  }

  // Every request failing is a real failure, not an empty result set.
  if (fetchedJobs.length === 0 && notes.length === harvests.length && notes.length > 0) {
    return NextResponse.json({ error: [...new Set(notes)].join(" · ") }, { status: 502 });
  }

  const { merged, mergedExact } = mergeById(fetchedJobs);
  const { kept, rejected } = applyCheapFilters(merged, req);

  const failedTitles = perTitle.filter((t) => t.error).length;
  const response: SearchResponse = {
    kept: sortByDate(kept),
    rejected,
    fetched: fetchedJobs.length,
    perTitle,
    mergedExact,
    callsUsed,
    // Whose allowance this search spent. Shown, because a number that only
    // moves for some people is a number nobody trusts.
    allowance: credentials.owner,
    notes:
      failedTitles > 0
        ? [`${plural(failedTitles, "search")} failed, so these results are incomplete.`]
        : [],
  };

  return NextResponse.json(response);
}
