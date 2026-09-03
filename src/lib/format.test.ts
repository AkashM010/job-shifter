import assert from "node:assert/strict";
import { test } from "node:test";
import { formatAgo } from "./format";

/**
 * formatAgo dates a restored search. If it rounds wrongly, a list from
 * yesterday can read as if it arrived a moment ago — which is the exact
 * mistake the restored banner exists to prevent.
 */

const NOW = Date.parse("2026-09-03T12:00:00Z");
const ago = (ms: number) => formatAgo(NOW - ms, NOW);

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

test("under a minute reads as just now, not '0 minutes ago'", () => {
  assert.equal(ago(0), "just now");
  assert.equal(ago(59 * SECOND), "just now");
});

test("singular minute and hour are worded, not numbered", () => {
  assert.equal(ago(MINUTE), "a minute ago");
  assert.equal(ago(HOUR), "an hour ago");
});

test("minutes round down, so nothing is ever reported as older than it is", () => {
  assert.equal(ago(2 * MINUTE + 59 * SECOND), "2 minutes ago");
  assert.equal(ago(59 * MINUTE), "59 minutes ago");
});

test("an hour boundary switches unit rather than reporting 60 minutes", () => {
  assert.equal(ago(60 * MINUTE), "an hour ago");
  assert.equal(ago(23 * HOUR), "23 hours ago");
});

test("a day becomes yesterday, and beyond that counts days", () => {
  assert.equal(ago(DAY), "yesterday");
  assert.equal(ago(2 * DAY), "2 days ago");
});

test("a clock that moved backwards does not produce a negative age", () => {
  // Machines sleep, clocks resync, and a stored run can carry a timestamp
  // fractionally ahead of now. "just now" is wrong by seconds; "-1 minutes
  // ago" is wrong in a way the user would notice and distrust.
  assert.equal(formatAgo(NOW + 5 * SECOND, NOW), "just now");
});
