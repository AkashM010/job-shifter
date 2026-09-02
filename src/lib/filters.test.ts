import assert from "node:assert/strict";
import { test } from "node:test";
import { looksRemote } from "./adzuna";
import { applyCheapFilters, sortByDate } from "./filters";
import type { CountryCode } from "./countries";
import type { Job, RejectReason, SearchRequest } from "./types";

/**
 * The cheap filters are the entire product in phase 1 — every job the user
 * never sees was thrown out here. These tests pin the judgement calls that are
 * easy to get quietly wrong.
 */

let counter = 0;

function job(overrides: Partial<Job> = {}): Job {
  counter += 1;
  return {
    id: `adzuna:in:${counter}`,
    source: "adzuna",
    country: "in" as CountryCode,
    title: "Support Engineer",
    company: "Acme Systems",
    location: "Bengaluru, Karnataka",
    url: `https://example.com/job/${counter}`,
    description: "Handle customer issues and escalations.",
    postedAt: "2026-08-30T09:00:00Z",
    salaryMin: null,
    salaryMax: null,
    salaryBasis: "none",
    currency: "INR",
    contractType: null,
    contractTime: null,
    category: "IT Jobs",
    looksRemote: false,
    foundVia: ["support engineer"],
    degree: "unmentioned",
    ...overrides,
  };
}

function request(overrides: Partial<SearchRequest> = {}): SearchRequest {
  return {
    whats: ["support engineer"],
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

function reasonFor(jobs: Job[], req: SearchRequest, id: string): RejectReason | "kept" {
  const { kept, rejected } = applyCheapFilters(jobs, req);
  if (kept.some((j) => j.id === id)) return "kept";
  const hit = rejected.find((r) => r.job.id === id);
  assert.ok(hit, `job ${id} was neither kept nor rejected`);
  return hit.reason;
}

test("a stated salary under the floor is rejected", () => {
  const low = job({ salaryMin: 300_000, salaryMax: 400_000, salaryBasis: "stated" });
  const req = request({ salaryFloors: { in: 800_000 } });
  assert.equal(reasonFor([low], req, low.id), "salary_below_floor");
});

test("a salary Adzuna guessed never rejects a job", () => {
  // PRD §04: a predicted figure is not something the employer said, and
  // rejecting on a guess silently loses real jobs.
  const guessed = job({ salaryMin: 300_000, salaryMax: 400_000, salaryBasis: "predicted" });
  const req = request({ salaryFloors: { in: 800_000 } });
  assert.equal(reasonFor([guessed], req, guessed.id), "kept");
});

test("a job with no salary at all survives a salary floor", () => {
  const silent = job({ salaryBasis: "none" });
  const req = request({ salaryFloors: { in: 800_000 } });
  assert.equal(reasonFor([silent], req, silent.id), "kept");
});

test("a range that tops out above the floor is kept", () => {
  // A 6-10L posting clears an 8L floor; judging on the bottom would bin it.
  const straddles = job({ salaryMin: 600_000, salaryMax: 1_000_000, salaryBasis: "stated" });
  const req = request({ salaryFloors: { in: 800_000 } });
  assert.equal(reasonFor([straddles], req, straddles.id), "kept");
});

test("a floor set for one country does not filter another country's jobs", () => {
  const usJob = job({ country: "us", salaryMin: 40_000, salaryMax: 40_000, salaryBasis: "stated" });
  const req = request({ countries: ["in", "us"], salaryFloors: { in: 800_000 } });
  assert.equal(reasonFor([usJob], req, usJob.id), "kept");
});

test("excluded companies match case-insensitively on a substring", () => {
  const agency = job({ company: "Bright Staffing Solutions Pvt Ltd" });
  const req = request({ excludeCompanies: ["bright staffing"] });
  assert.equal(reasonFor([agency], req, agency.id), "excluded_company");
});

test("the same role at the same employer in the same city dedupes", () => {
  const first = job();
  const second = job({ url: "https://example.com/job/other" });
  const { kept, rejected } = applyCheapFilters([first, second], request());
  assert.equal(kept.length, 1);
  assert.equal(rejected[0]?.reason, "duplicate");
});

test("the same role at the same employer in different cities is not a duplicate", () => {
  // A large employer hiring one title across five cities has five real openings.
  const blr = job({ location: "Bengaluru, Karnataka" });
  const pune = job({ location: "Pune, Maharashtra" });
  const { kept } = applyCheapFilters([blr, pune], request());
  assert.equal(kept.length, 2);
});

test("remote-only rejects a posting with no remote wording", () => {
  const onsite = job({ looksRemote: false });
  assert.equal(reasonFor([onsite], request({ remoteOnly: true }), onsite.id), "not_remote");
});

test("each rejected job carries exactly one reason, so the counts add up", () => {
  // This job trips the exclusion, the remote rule and the salary floor at once.
  const triple = job({
    company: "Bad Agency",
    looksRemote: false,
    salaryMin: 100_000,
    salaryMax: 100_000,
    salaryBasis: "stated",
  });
  const req = request({
    excludeCompanies: ["bad agency"],
    remoteOnly: true,
    salaryFloors: { in: 800_000 },
  });
  const { kept, rejected } = applyCheapFilters([triple], req);
  assert.equal(kept.length, 0);
  assert.equal(rejected.length, 1);
  assert.equal(rejected[0].reason, "excluded_company");
});

test("newest first", () => {
  const old = job({ postedAt: "2026-01-01T00:00:00Z" });
  const fresh = job({ postedAt: "2026-08-31T00:00:00Z" });
  assert.deepEqual(
    sortByDate([old, fresh]).map((j) => j.id),
    [fresh.id, old.id],
  );
});

/* ---------- remote detection ---------- */

test("remote wording is recognised", () => {
  for (const text of [
    "This is a fully remote position.",
    "You may work from home three days a week.",
    "We are a remote-first company.",
    "Telecommuting is supported.",
  ]) {
    assert.equal(looksRemote("Support Engineer", text, "India"), true, text);
  }
});

test("remote-sounding job duties are not mistaken for remote work", () => {
  // "Remote desktop support" is an on-site job title. Matching the bare word
  // "remote" would send real jobs to the rejected pile.
  for (const [title, body] of [
    ["Remote Desktop Support Engineer", "Provide deskside support at our Pune office."],
    ["NOC Engineer", "Monitor remote servers and remote infrastructure."],
    ["Field Engineer", "Travel to remote sites across the region."],
  ]) {
    assert.equal(looksRemote(title, body, "Pune, Maharashtra"), false, title);
  }
});
