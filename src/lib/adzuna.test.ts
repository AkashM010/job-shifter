import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { AdzunaError, fetchPage } from "./adzuna";

/**
 * The Adzuna call is the one piece that cannot be exercised without live
 * credentials, so it is pinned here against a realistic response instead.
 * Getting the field mapping wrong would break the whole tool silently.
 */

const realFetch = globalThis.fetch;
let lastUrl: URL | null = null;

/** A response shaped like Adzuna's, including the <strong> highlighting it
 *  wraps around matched search terms. */
const SAMPLE = {
  count: 412,
  results: [
    {
      id: 5312345678,
      created: "2026-08-30T09:12:44Z",
      title: "<strong>Support</strong> Engineer",
      description: "Handle escalations for our <strong>support</strong> desk. Work from home.",
      redirect_url: "https://www.adzuna.in/land/ad/5312345678",
      company: { display_name: "Acme Systems" },
      location: { display_name: "Bengaluru, Karnataka", area: ["India", "Karnataka", "Bengaluru"] },
      category: { label: "IT Jobs", tag: "it-jobs" },
      salary_min: 600000,
      salary_max: 900000,
      salary_is_predicted: "0",
      contract_time: "full_time",
    },
    {
      id: 5312345679,
      created: "2026-08-29T11:00:00Z",
      title: "Technical Support Specialist",
      description: "On-site role in Pune.",
      redirect_url: "https://www.adzuna.in/land/ad/5312345679",
      company: { display_name: "Globex" },
      location: { display_name: "Pune, Maharashtra" },
      salary_min: 450000,
      salary_max: 450000,
      salary_is_predicted: "1",
    },
    {
      // No redirect_url — unusable, must be dropped rather than rendered as a
      // card that goes nowhere.
      id: 5312345680,
      title: "Broken Listing",
      company: { display_name: "Nowhere Ltd" },
    },
  ],
};

function stubFetch(status: number, body: unknown) {
  globalThis.fetch = (async (input: string | URL | Request) => {
    lastUrl = new URL(String(input));
    return new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;
}

const options = { code: "in" as const, what: "support engineer", where: "Bengaluru", maxDaysOld: 30, page: 1 };

beforeEach(() => {
  process.env.ADZUNA_APP_ID = "test-id";
  process.env.ADZUNA_APP_KEY = "test-key";
  lastUrl = null;
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

test("the request carries the credentials, country, terms and page size", async () => {
  stubFetch(200, SAMPLE);
  await fetchPage(options);

  assert.ok(lastUrl);
  assert.equal(lastUrl.pathname, "/v1/api/jobs/in/search/1");
  assert.equal(lastUrl.searchParams.get("app_id"), "test-id");
  assert.equal(lastUrl.searchParams.get("app_key"), "test-key");
  assert.equal(lastUrl.searchParams.get("what"), "support engineer");
  assert.equal(lastUrl.searchParams.get("where"), "Bengaluru");
  assert.equal(lastUrl.searchParams.get("max_days_old"), "30");
  assert.equal(lastUrl.searchParams.get("results_per_page"), "50");
});

test("the salary floor is never delegated to Adzuna", () => {
  // Adzuna's own salary_min filter drops every posting with no salary and
  // happily filters on salaries it guessed. We filter locally instead.
  return (async () => {
    stubFetch(200, SAMPLE);
    await fetchPage(options);
    assert.equal(lastUrl?.searchParams.has("salary_min"), false);
  })();
});

test("results are normalised into jobs", async () => {
  stubFetch(200, SAMPLE);
  const jobs = await fetchPage(options);

  assert.equal(jobs.length, 2, "the listing with no url should be dropped");

  const [first, second] = jobs;
  assert.equal(first.id, "adzuna:in:5312345678", "ids are namespaced so feeds cannot collide");
  assert.equal(first.title, "Support Engineer", "highlight markup is stripped");
  assert.equal(first.company, "Acme Systems");
  assert.equal(first.location, "Bengaluru, Karnataka");
  assert.equal(first.currency, "INR", "currency comes from the country endpoint");
  assert.equal(first.salaryBasis, "stated");
  assert.equal(first.salaryMin, 600000);
  assert.equal(first.looksRemote, true, "'work from home' in the body");

  assert.equal(first.degree, "unmentioned", "nothing about education in this snippet");

  assert.equal(second.salaryBasis, "predicted", "salary_is_predicted '1' is a guess");
  assert.equal(second.looksRemote, false);
  assert.equal(second.contractTime, null);
});

test("the degree requirement is read during normalisation", async () => {
  stubFetch(200, {
    results: [
      {
        id: 9,
        title: "Support Engineer",
        description: "BS/MS or equivalent experience in a technical field.",
        redirect_url: "https://example.com/9",
        company: { display_name: "Acme" },
        location: { display_name: "Chennai" },
      },
    ],
  });
  const [job] = await fetchPage(options);
  assert.equal(job.degree, "equivalent");
});

test("a listing with no salary fields reports none", async () => {
  stubFetch(200, {
    results: [
      {
        id: 1,
        title: "Support Engineer",
        redirect_url: "https://example.com/1",
        company: { display_name: "Acme" },
        location: { display_name: "Chennai" },
      },
    ],
  });
  const [job] = await fetchPage(options);
  assert.equal(job.salaryBasis, "none");
  assert.equal(job.salaryMin, null);
});

test("a bad key produces a message about the key, not a raw status", async () => {
  stubFetch(401, { exception: "AUTH_FAIL" });
  await assert.rejects(fetchPage(options), (error: unknown) => {
    assert.ok(error instanceof AdzunaError);
    assert.match(error.message, /app id or key/i);
    return true;
  });
});

test("a rate limit says so plainly", async () => {
  stubFetch(429, {});
  await assert.rejects(fetchPage(options), (error: unknown) => {
    assert.ok(error instanceof AdzunaError);
    assert.match(error.message, /rate limit/i);
    return true;
  });
});

test("missing credentials fail before any request is made", async () => {
  delete process.env.ADZUNA_APP_ID;
  delete process.env.ADZUNA_APP_KEY;
  stubFetch(200, SAMPLE);
  await assert.rejects(fetchPage(options), AdzunaError);
  assert.equal(lastUrl, null, "no call should be spent against the allowance");
});

test("an empty results array is an empty list, not a crash", async () => {
  stubFetch(200, { count: 0, results: [] });
  assert.deepEqual(await fetchPage(options), []);
});
