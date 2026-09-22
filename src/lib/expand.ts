/**
 * Whether one job card is open.
 *
 * Two things want a say: the list-wide control, and the card's own button. The
 * rule for who wins lived inside the component as a one-liner, which meant the
 * only way to check it was to click around — and the case it got wrong was
 * exactly the one nobody clicks through: open a card by hand, shut it again,
 * then press the list control.
 */

/** A choice the reader made on one card, and the generation it was made under. */
export interface CardChoice {
  gen: number;
  open: boolean;
}

/**
 * THE RULE: a hand-made choice wins, until the list-wide control is pressed.
 *
 * `generation` counts presses of that control. A choice records the generation
 * it was made under, so it applies until the number moves on and not after.
 * That keeps a card the reader opened from being shut again by an incidental
 * re-render, while guaranteeing the control that claims to govern the page
 * actually governs all of it.
 *
 * The bug this replaced stored a bare boolean, which applied forever: a card
 * shut by hand stayed shut through every press of "Show details", with nothing
 * on screen to say why, and no way back except its own button.
 */
export function cardOpen(
  choice: CardChoice | null,
  generation: number,
  compact: boolean,
): boolean {
  if (choice && choice.gen === generation) return choice.open;
  return !compact;
}
