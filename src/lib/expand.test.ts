import assert from "node:assert/strict";
import { test } from "node:test";
import { cardOpen } from "./expand";

/**
 * Who decides whether a card is open: the reader's own click, or the list-wide
 * control.
 *
 * The bug these pin was reported from real use: open one card, shut it again,
 * then press "Show details". Every other card opened and that one stayed shut,
 * with nothing explaining why. A control that visibly skips some rows is worse
 * than one that does nothing, because the reader cannot tell which rows it
 * missed.
 */

test("with no choice made, the card follows the list", () => {
  assert.equal(cardOpen(null, 0, true), false);
  assert.equal(cardOpen(null, 0, false), true);
});

test("a hand-made choice beats the list it was made under", () => {
  // Opened by hand while the list is collapsed: stays open.
  assert.equal(cardOpen({ gen: 3, open: true }, 3, true), true);
  // Shut by hand while the list is expanded: stays shut.
  assert.equal(cardOpen({ gen: 3, open: false }, 3, false), false);
});

test("THE BUG: pressing the list control reclaims a card shut by hand", () => {
  const shutByHand = { gen: 3, open: false };
  // Before the press, the choice holds.
  assert.equal(cardOpen(shutByHand, 3, true), false);
  // The press moves the generation on AND expands the list. The card must come
  // with it — this returned false before the fix.
  assert.equal(cardOpen(shutByHand, 4, false), true);
});

test("it reclaims a card opened by hand just the same", () => {
  const openedByHand = { gen: 0, open: true };
  assert.equal(cardOpen(openedByHand, 0, true), true);
  // Collapse-all must be able to shut a card the reader opened.
  assert.equal(cardOpen(openedByHand, 1, true), false);
});

test("a stale choice never revives when the list toggles back", () => {
  // Toggling expand -> collapse -> expand returns `compact` to its old value.
  // The generation does not go back, so an old choice stays retired rather
  // than reappearing several presses later.
  const old = { gen: 1, open: false };
  assert.equal(cardOpen(old, 2, false), true);
  assert.equal(cardOpen(old, 3, true), false); // follows the list, not the choice
  assert.equal(cardOpen(old, 4, false), true);
});

test("a fresh choice after a press takes effect immediately", () => {
  // Press the control, then click the card: the new choice is recorded under
  // the new generation and holds again.
  assert.equal(cardOpen({ gen: 4, open: false }, 4, false), false);
});
