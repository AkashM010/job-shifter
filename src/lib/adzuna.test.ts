import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { AdzunaError, allowanceMessage, fetchPage, sharedCredentials } from "./adzuna";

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

const options = {
  code: "in" as const,
  what: "support engineer",
  where: "Bengaluru",
  maxDaysOld: 30,
  page: 1,
  perPage: 50,
  // Credentials are passed in per call from phase 3, so a user's own Adzuna
  // account can be spent instead of the shared one.
  credentials: { appId: "test-id", appKey: "test-key", owner: "shared" as const },
};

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

test("a small page size is passed straight through, because Adzuna honours it", async () => {
  // Verified live: asked for 10, got 10. That makes a small number the cheapest
  // way to keep the pile — and the AI cost — down.
  stubFetch(200, SAMPLE);
  await fetchPage({ ...options, perPage: 12 });
  assert.equal(lastUrl?.searchParams.get("results_per_page"), "12");
});

test("a page size above Adzuna's ceiling is clamped rather than sent", async () => {
  // Asking for 200 returns 50 anyway; sending the real number keeps the app's
  // own arithmetic honest.
  stubFetch(200, SAMPLE);
  await fetchPage({ ...options, perPage: 500 });
  assert.equal(lastUrl?.searchParams.get("results_per_page"), "50");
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
  assert.deepEqual(first.foundVia, [], "the search route tags this, not the fetcher");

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

test("a 429 is read as the shared allowance running out", async () => {
  // On a free Adzuna plan a 429 is the monthly/daily quota, not per-second
  // throttling: one search makes at most 18 calls, four at a time. So the
  // message that helps is "the pool everyone shares is spent", not "slow down".
  stubFetch(429, {});
  await assert.rejects(fetchPage(options), (error: unknown) => {
    assert.ok(error instanceof AdzunaError);
    assert.equal(error.allowanceExhausted, true);
    assert.match(error.message, /shared daily search allowance/i);
    return true;
  });
});

test("missing credentials fail before any request is made", async () => {
  stubFetch(200, SAMPLE);
  await assert.rejects(
    fetchPage({ ...options, credentials: { appId: "", appKey: "", owner: "shared" } }),
    AdzunaError,
  );
  assert.equal(lastUrl, null, "no call should be spent against the allowance");
});

test("no shared credentials configured is null, not empty strings", () => {
  // The search route decides whether to answer at all on this, so it has to be
  // a clear absence rather than a pair of blanks that would reach Adzuna and
  // come back as a rejected key.
  delete process.env.ADZUNA_APP_ID;
  delete process.env.ADZUNA_APP_KEY;
  assert.equal(sharedCredentials(), null);

  process.env.ADZUNA_APP_ID = "shared-id";
  process.env.ADZUNA_APP_KEY = "shared-key";
  assert.deepEqual(sharedCredentials(), {
    appId: "shared-id",
    appKey: "shared-key",
    owner: "shared",
  });
});

test("running out says whose allowance it was", () => {
  // "The shared daily allowance is used up" is wrong and confusing when the
  // person is spending their own key, and it points them at the wrong fix.
  assert.match(allowanceMessage("shared"), /shared/i);
  assert.match(allowanceMessage("own"), /your own Adzuna allowance/i);
});

test("an empty results array is an empty list, not a crash", async () => {
  stubFetch(200, { count: 0, results: [] });
  assert.deepEqual(await fetchPage(options), []);
});

test("an exhausted shared allowance says so, and is flagged as such", async () => {
  // Adzuna returns 429 both for "too fast" and "allowance gone". The pool is
  // shared between everyone with the link, so the message must not read like a
  // fault in the app — most often somebody else simply used today's searches.
  stubFetch(429, { exception: "Quota exceeded" });
  await assert.rejects(fetchPage(options), (error: unknown) => {
    assert.ok(error instanceof AdzunaError);
    assert.equal(error.allowanceExhausted, true);
    assert.match(error.message, /shared daily search allowance/i);
    assert.match(error.message, /resets tomorrow/i);
    assert.match(error.message, /nothing is broken/i);
    return true;
  });
});

test("a bad key is still a bad key, not an allowance problem", async () => {
  stubFetch(403, { exception: "Forbidden" });
  await assert.rejects(fetchPage(options), (error: unknown) => {
    const e = error as AdzunaError;
    assert.equal(e.allowanceExhausted, false);
    assert.match(e.message, /app id or key/i);
    return true;
  });
});

test("a 403 that mentions quota IS an allowance problem", async () => {
  stubFetch(403, { exception: "Monthly quota exceeded for this plan" });
  await assert.rejects(fetchPage(options), (error: unknown) => {
    assert.equal((error as AdzunaError).allowanceExhausted, true);
    return true;
  });
});
