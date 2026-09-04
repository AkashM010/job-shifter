import assert from "node:assert/strict";
import { test } from "node:test";
import { isScoreStale, staleScoreCount, type StoredScore } from "./storage";
import type { ScreenResult } from "./gemini/screen";

/**
 * A stored fit score is only meaningful against the profile that produced it.
 * Say you have five years instead of two and every score below was judged for
 * somebody else — but the numbers on screen do not change on their own.
 *
 * This is the same rule as the degree label in PRD §09: data that no longer
 * applies must never render as data that does.
 *
 * Judged PER SCORE rather than per search, because scores now follow the
 * account and accumulate across searches. After editing a profile you re-score
 * some postings and not others, so a single verdict for the whole set would
 * have to call the new ones stale or the old ones current. Both are lies.
 */

const RESULT: ScreenResult = {
  jobId: "adzuna:in:1",
  fit: 78,
  reason: "Your Playwright work lines up with this role.",
  strengths: ["Playwright"],
  gaps: [],
  degree: "not_stated",
  yearsRequired: null,
  judgedOn: "role_details",
  model: "gemini-3.5-flash-lite",
};

const PROFILE = "Experience: 2 years Junior\nSkills: Playwright, Selenium";

function score(fingerprint: string, jobId = "adzuna:in:1"): StoredScore {
  return { jobId, result: { ...RESULT, jobId }, fingerprint, at: 0 };
}

test("an unchanged profile leaves a score current", () => {
  assert.equal(isScoreStale(score(PROFILE), PROFILE), false);
});

test("any change to the profile makes it stale", () => {
  assert.equal(isScoreStale(score(PROFILE), `${PROFILE}, Cypress`), true);
  assert.equal(isScoreStale(score(PROFILE), "Experience: 5 years Senior"), true);
});

test("a single character counts, because that is what the model was given", () => {
  // The fingerprint IS the masked profile text, not a summary of it. If it
  // differs at all, the model read something else.
  assert.equal(isScoreStale(score(PROFILE), `${PROFILE} `), true);
});

test("a score made before any profile existed is not called stale", () => {
  // Nothing was judged against a profile, so there is nothing to be out of date
  // with. Warning here would be a false alarm on an unscored list.
  assert.equal(isScoreStale(score(""), PROFILE), false);
});

test("deleting the profile does not retroactively invalidate a score", () => {
  // The score was right when it was made. With no profile to compare against,
  // the honest answer is silence rather than a warning nobody can act on.
  assert.equal(isScoreStale(score(PROFILE), ""), false);
});

test("counting is per score, so a partly re-scored list reports only the old ones", () => {
  // The case a single run-level fingerprint could not express: you changed your
  // profile, re-scored two postings, left three alone.
  const scores = [
    score(PROFILE, "a"),
    score(PROFILE, "b"),
    score(PROFILE, "c"),
    score("Experience: 5 years Senior", "d"),
    score("Experience: 5 years Senior", "e"),
  ];
  assert.equal(staleScoreCount(scores, "Experience: 5 years Senior"), 3);
});

test("nothing stale reports zero rather than something falsy-but-wrong", () => {
  assert.equal(staleScoreCount([], PROFILE), 0);
  assert.equal(staleScoreCount([score(PROFILE, "a"), score(PROFILE, "b")], PROFILE), 0);
});
