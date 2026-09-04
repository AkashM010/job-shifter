import assert from "node:assert/strict";
import { test } from "node:test";
import { minutesLeft, SLOW_SECONDS_PER_JOB, estimateScreening } from "./run";

/**
 * The countdown shown while scoring.
 *
 * It used to be derived from the pacing constant — twelve requests a minute —
 * on the assumption that a call takes a moment. Measured against a real key,
 * this model answered a ONE WORD prompt in 66.8 seconds. A countdown built on
 * the assumption then keeps promising a finish that never arrives, which is a
 * worse failure than admitting it does not know: the reader watches a number
 * that says "2 min left" for a quarter of an hour and concludes the app has
 * hung.
 *
 * So the estimate uses the pace the run is actually managing, and these pin
 * that it does.
 */

test("with nothing measured yet, it falls back to the planned pace", () => {
  // Before the first posting finishes there is genuinely nothing to measure,
  // and the planned pace is the honest best guess.
  assert.equal(minutesLeft(60, undefined), estimateScreening(60).minutes);
  assert.equal(minutesLeft(60, 0), estimateScreening(60).minutes);
});

test("once measured, the measurement wins over the assumption", () => {
  // 100 postings at 60s each is 100 minutes, whatever the pacing constant hoped.
  assert.equal(minutesLeft(100, 60), 100);
  // The planned pace would have claimed a fraction of that.
  assert.ok(estimateScreening(100).minutes < 100);
});

test("a fast run reports a short wait rather than the planned one", () => {
  // Measured at one second each, 120 postings is two minutes.
  assert.equal(minutesLeft(120, 1), 2);
});

test("nothing left is no time left, not one minute", () => {
  assert.equal(minutesLeft(0, 60), 0);
  assert.equal(minutesLeft(-5, 60), 0);
});

test("a sliver of work still rounds up to a minute, never to zero", () => {
  // "0 min left" on a run that is still going reads as finished.
  assert.equal(minutesLeft(1, 2), 1);
});

test("the slow threshold sits above the pace the app plans for", () => {
  // The warning must not fire on a run that is behaving normally, or it becomes
  // noise people learn to ignore.
  const plannedSecondsPerJob = (estimateScreening(60).minutes * 60) / 60;
  assert.ok(
    SLOW_SECONDS_PER_JOB > plannedSecondsPerJob,
    `slow threshold ${SLOW_SECONDS_PER_JOB}s must exceed the planned ${plannedSecondsPerJob}s per job`,
  );
});

test("the measured Gemini slowdown trips the slow threshold", () => {
  // 66.8s per one-word prompt, measured on a real key. If that does not read as
  // slow, the warning would never appear when it is most needed.
  assert.ok(66.8 > SLOW_SECONDS_PER_JOB);
});
