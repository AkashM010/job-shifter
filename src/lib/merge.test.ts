import assert from "node:assert/strict";
import { test } from "node:test";
import { applyCheapFilters } from "./filters";
import type { Job, SearchRequest } from "./types";

/**
 * Multi-title search means the same posting comes back several times, and
 * deciding which copies are "the same job" is the one place where a bug
 * silently costs the user a job they would have applied to.
 *
 * Two tiers, and the distinction is the whole point:
 *
 *   EXACT — same Adzuna id under several titles. One posting, merged in the
 *   search route, lossless, not reported as a rejection because nothing was
 *   rejected.
 *
 *   FALLIBLE — different ids sharing a title, employer and city. A guess that
 *   two records describe one job. Measured on a live two-title search it
 *   touched 5 of 97 postings, and not all were plainly reposts. Every one is
 *   reported so the user can check it.
 *
 * These tests pin both, and the boundary between them.
 */

let counter = 0;
function job(overrides: Partial<Job> = {}): Job {
  counter += 1;
  return {
    id: `adzuna:in:${counter}`,
    source: "adzuna",
    country: "in",
    title: "QA Engineer",
    company: "Acme Systems",
    location: "Mumbai, Maharashtra",
    url: `https://example.com/job/${counter}`,
    description: "Own test planning and execution.",
    postedAt: "2026-09-02T09:00:00Z",
    salaryMin: null,
    salaryMax: null,
    salaryBasis: "none",
    currency: "INR",
    contractType: null,
    contractTime: null,
    category: "IT Jobs",
    looksRemote: false,
    foundVia: ["QA Engineer"],
    degree: "unmentioned",
    ...overrides,
  };
}

function request(overrides: Partial<SearchRequest> = {}): SearchRequest {
  return {
    whats: ["QA Engineer", "QA Analyst"],
    where: "",
    countries: ["in"],
    salaryFloors: {},
    remoteOnly: false,
    excludeCompanies: [],
    maxDaysOld: 30,
    pages: 1,
    perPage: 50,
    ...overrides,
  };
}

/**
 * Mirrors mergeById in the search route. Kept here so the contract is pinned
 * by a test even though the route itself needs a live request to run.
 */
function mergeById(jobs: Job[]): { merged: Job[]; mergedExact: number } {
  const byId = new Map<string, Job>();
  let mergedExact = 0;
  for (const j of jobs) {
    const existing = byId.get(j.id);
    if (!existing) {
      byId.set(j.id, j);
      continue;
    }
    mergedExact++;
    const foundVia = [...new Set([...existing.foundVia, ...j.foundVia])];
    const richer = j.description.length > existing.description.length ? j : existing;
    byId.set(j.id, { ...richer, foundVia });
  }
  return { merged: [...byId.values()], mergedExact };
}

/* ---------- the exact tier ---------- */

test("the same posting under two titles becomes one, remembering both", () => {
  const first = job({ id: "adzuna:in:100", foundVia: ["QA Engineer"] });
  const second = { ...first, foundVia: ["QA Analyst"] };

  const { merged, mergedExact } = mergeById([first, second]);
  assert.equal(merged.length, 1);
  assert.equal(mergedExact, 1);
  assert.deepEqual(merged[0].foundVia, ["QA Engineer", "QA Analyst"]);
});

test("id is the identity, because nothing else survives a second search", () => {
  // Measured live: Adzuna wraps matched terms in <strong>, so the raw title
  // differs per search term, and redirect_url carries a per-request tracking
  // token. Three postings appeared in both of two real searches and not one had
  // a matching raw title or url. Matching on either would have missed all three.
  const fromFirstSearch = job({
    id: "adzuna:in:200",
    title: "QA Engineer",
    url: "https://adzuna.in/land/ad/200?se=AAA",
    foundVia: ["QA Engineer"],
  });
  const fromSecondSearch = job({
    id: "adzuna:in:200",
    title: "QA Engineer",
    url: "https://adzuna.in/land/ad/200?se=ZZZ",
    foundVia: ["QA Analyst"],
  });

  const { merged, mergedExact } = mergeById([fromFirstSearch, fromSecondSearch]);
  assert.equal(mergedExact, 1, "differing urls must not defeat the merge");
  assert.equal(merged.length, 1);
  assert.equal(merged[0].foundVia.length, 2);
});

test("merging keeps the fuller description", () => {
  const short = job({ id: "adzuna:in:300", description: "Short." });
  const long = job({ id: "adzuna:in:300", description: "A much longer description here." });
  const { merged } = mergeById([short, long]);
  assert.match(merged[0].description, /much longer/);
});

test("an exact merge is never reported as a rejection", () => {
  // One posting stayed one posting. Nothing was thrown away, so nothing should
  // appear in the pile the user is asked to audit.
  const a = job({ id: "adzuna:in:400", foundVia: ["QA Engineer"] });
  const b = { ...a, foundVia: ["QA Analyst"] };
  const { merged } = mergeById([a, b]);
  const { kept, rejected } = applyCheapFilters(merged, request());
  assert.equal(kept.length, 1);
  assert.equal(rejected.length, 0);
});

/* ---------- the fallible tier ---------- */

test("different ids sharing title, employer and city ARE reported", () => {
  const first = job({ id: "adzuna:in:500" });
  const second = job({ id: "adzuna:in:501" });
  const { merged, mergedExact } = mergeById([first, second]);

  assert.equal(mergedExact, 0, "different ids are not an exact merge");
  const { kept, rejected } = applyCheapFilters(merged, request());
  assert.equal(kept.length, 1);
  assert.equal(rejected.length, 1);
  assert.equal(rejected[0].reason, "duplicate");
  assert.match(
    rejected[0].detail ?? "",
    /may be a repost, or it may be a second opening/,
    "the wording must admit this is a judgement, not a fact",
  );
});

test("the same employer hiring one title in two cities keeps both", () => {
  const mumbai = job({ id: "adzuna:in:600", location: "Mumbai, Maharashtra" });
  const pune = job({ id: "adzuna:in:601", location: "Pune, Maharashtra" });
  const { kept } = applyCheapFilters(mergeById([mumbai, pune]).merged, request());
  assert.equal(kept.length, 2, "two cities are two openings");
});

test("different roles at the same employer and city both survive", () => {
  const qa = job({ id: "adzuna:in:700", title: "QA Engineer" });
  const senior = job({ id: "adzuna:in:701", title: "Senior QA Engineer" });
  const { kept } = applyCheapFilters(mergeById([qa, senior]).merged, request());
  assert.equal(kept.length, 2);
});

/* ---------- the two tiers together ---------- */

test("a realistic multi-title search merges exactly and reports the guesses", () => {
  const jobs = [
    // Same posting, both titles — exact merge, silent.
    job({ id: "adzuna:in:800", foundVia: ["QA Engineer"] }),
    job({ id: "adzuna:in:800", foundVia: ["QA Analyst"] }),
    // A genuine repost by the same employer — different id, flagged.
    job({ id: "adzuna:in:801" }),
    // A distinct opening elsewhere — untouched.
    job({ id: "adzuna:in:802", company: "Globex", location: "Pune, Maharashtra" }),
  ];

  const { merged, mergedExact } = mergeById(jobs);
  assert.equal(mergedExact, 1);
  assert.equal(merged.length, 3);

  const { kept, rejected } = applyCheapFilters(merged, request());
  assert.equal(kept.length, 2, "one exact merge, one flagged repost, two shown");
  assert.equal(rejected.filter((r) => r.reason === "duplicate").length, 1);
  assert.ok(
    kept.some((j) => j.foundVia.length === 2),
    "the multi-title match must keep both titles for the badge",
  );
});

test("merging an empty result set does not throw", () => {
  const { merged, mergedExact } = mergeById([]);
  assert.deepEqual(merged, []);
  assert.equal(mergedExact, 0);
});

/* ---------- results per country ---------- */

test("results per country rounds up to whole pages of 50", async () => {
  const { actualResults, pagesFor } = await import("./form");
  // Adzuna hard-caps a request at 50 and silently ignores more — verified live:
  // asking for 200 returned 50. So a free-entry number has to become pages.
  assert.equal(pagesFor(50), 1);
  assert.equal(pagesFor(51), 2);
  assert.equal(pagesFor(120), 3);
  assert.equal(actualResults(120), 150, "you get 150, not 120 — say so");
  assert.equal(pagesFor(0), 1, "never zero pages");
  assert.equal(pagesFor(NaN), 1, "an empty box is one page, not a crash");
});

test("the call estimate follows titles x countries x pages", async () => {
  const { estimateCalls, DEFAULT_FORM } = await import("./form");
  const form = { ...DEFAULT_FORM, countries: ["in", "gb"] as const, resultsPerCountry: 120 };
  // 2 countries x 3 pages x 1 title
  assert.equal(estimateCalls({ ...form, countries: ["in", "gb"] }, 1), 6);
  // ...and x5 titles is over the per-search cap, which the form blocks.
  assert.equal(estimateCalls({ ...form, countries: ["in", "gb"] }, 5), 30);
});

test("under 50 is exact and costs one call; over 50 rounds to whole pages", async () => {
  const { fetchPlan, actualResults } = await import("./form");
  // Verified live against Adzuna: asked for 10, got 10; asked for 200, got 50.
  assert.deepEqual(fetchPlan(15), { pages: 1, perPage: 15 }, "15 means 15");
  assert.equal(actualResults(15), 15);
  assert.deepEqual(fetchPlan(50), { pages: 1, perPage: 50 });
  assert.deepEqual(fetchPlan(51), { pages: 2, perPage: 50 }, "past the ceiling, whole pages");
  assert.equal(actualResults(120), 150, "you get 150, not 120 — the form says so");
  assert.deepEqual(fetchPlan(0), { pages: 1, perPage: 1 }, "never zero");
  assert.deepEqual(fetchPlan(NaN), { pages: 1, perPage: 50 }, "an empty box is the default");
});
