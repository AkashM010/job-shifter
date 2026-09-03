import assert from "node:assert/strict";
import { test } from "node:test";
import { scoresAreStale, type StoredRun } from "./storage";

/**
 * A stored fit score is only meaningful against the profile that produced it.
 * Say you have five years instead of two and every score below was judged for
 * somebody else — but the numbers on screen do not change on their own.
 *
 * This is the same rule as the degree label in PRD §09: data that no longer
 * applies must never render as data that does.
 */

const EMPTY_RESPONSE = {
  kept: [],
  rejected: [],
  fetched: 0,
  perTitle: [],
  mergedExact: 0,
  callsUsed: 0,
  notes: [],
};

function run(profileFingerprint: string): StoredRun {
  return {
    response: EMPTY_RESPONSE,
    whats: ["QA Engineer"],
    at: 0,
    profileFingerprint,
    seen: [],
  };
}

const PROFILE = "Experience: 2 years Junior\nSkills: Playwright, Selenium";

test("an unchanged profile leaves the scores current", () => {
  assert.equal(scoresAreStale(run(PROFILE), PROFILE), false);
});

test("any change to the profile makes the scores stale", () => {
  assert.equal(scoresAreStale(run(PROFILE), `${PROFILE}, Cypress`), true);
  assert.equal(scoresAreStale(run(PROFILE), "Experience: 5 years Senior"), true);
});

test("a single character counts, because that is what the model was given", () => {
  // The fingerprint IS the masked profile text, not a summary of it. If it
  // differs at all, the model read something else.
  assert.equal(scoresAreStale(run(PROFILE), `${PROFILE} `), true);
});

test("no stored run is not stale", () => {
  assert.equal(scoresAreStale(null, PROFILE), false);
});

test("a run scored before any profile existed is not called stale", () => {
  // Nothing was judged against a profile, so there is nothing to be out of
  // date with. Warning here would be a false alarm on an unscored list.
  assert.equal(scoresAreStale(run(""), PROFILE), false);
});

test("deleting the profile does not retroactively invalidate the scores", () => {
  // The scores were right when they were made. With no profile to compare
  // against, the honest answer is silence rather than a warning the user
  // cannot act on.
  assert.equal(scoresAreStale(run(PROFILE), ""), false);
});
