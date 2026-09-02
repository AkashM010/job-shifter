import assert from "node:assert/strict";
import { test } from "node:test";
import { findColumnSplit, readInOrder, type TextPiece } from "./parse";

/**
 * Column detection decides whether we tell someone their resume will be
 * scrambled by Workday and Taleo (PRD §10), and whether the rebuilt copy reads
 * in the right order.
 *
 * The first version of this got it exactly backwards — it counted rows whose
 * span crossed the gutter and treated a high count as "not columns". But in a
 * real sidebar layout, body and sidebar sit at the SAME vertical positions, so
 * every row's span crosses. A live two-column PDF came back "single column" and
 * its headings merged into "EXPERIENCE SKILLS". These tests exist so that
 * cannot happen again.
 */

const PAGE = 612;

function piece(text: string, x: number, y: number, width = 120): TextPiece {
  return { text, x, xEnd: x + width, y };
}

/** Body at x=60, sidebar at x=380, both running down the page. */
function twoColumn(): TextPiece[] {
  const pieces: TextPiece[] = [];
  for (let i = 0; i < 14; i++) {
    pieces.push(piece(`body line ${i}`, 60, 700 - i * 22, 150));
    pieces.push(piece(`skill ${i}`, 380, 700 - i * 22, 80));
  }
  return pieces;
}

/** One column of prose, with a right-aligned date on the three job headers. */
function singleColumnWithAlignedDates(): TextPiece[] {
  const pieces: TextPiece[] = [];
  for (let i = 0; i < 20; i++) {
    // Ordinary sentences run right through the middle of the page.
    pieces.push(piece(`a full sentence of body text number ${i}`, 60, 700 - i * 22, 460));
  }
  for (let i = 0; i < 3; i++) {
    pieces.push(piece(`Job Title ${i}`, 60, 690 - i * 150, 120));
    pieces.push(piece("Mar 2021 - Present", 430, 690 - i * 150, 110));
  }
  return pieces;
}

test("a sidebar layout is detected", () => {
  const split = findColumnSplit(twoColumn(), PAGE);
  assert.ok(split, "a body column beside a skills sidebar is two columns");
  assert.ok(split.gutterStart > 200 && split.gutterEnd < 390, "the gutter sits between them");
});

test("a single column with right-aligned dates is NOT two columns", () => {
  // The false positive that would send every well-formatted resume a scary
  // warning it does not deserve.
  assert.equal(findColumnSplit(singleColumnWithAlignedDates(), PAGE), null);
});

test("a plain single column is not two columns", () => {
  const pieces = Array.from({ length: 30 }, (_, i) =>
    piece(`line ${i} of ordinary body text running across the page`, 60, 700 - i * 20, 470),
  );
  assert.equal(findColumnSplit(pieces, PAGE), null);
});

test("a narrow margin note is not a column", () => {
  // Only a handful of pieces on the right: a margin, not a sidebar.
  const pieces = Array.from({ length: 28 }, (_, i) => piece(`body ${i}`, 60, 700 - i * 20, 150));
  pieces.push(piece("note", 400, 640, 60), piece("note", 400, 620, 60));
  assert.equal(findColumnSplit(pieces, PAGE), null);
});

test("too little text on the page is never called two columns", () => {
  const pieces = [piece("Name", 60, 700), piece("Skills", 380, 700)];
  assert.equal(findColumnSplit(pieces, PAGE), null);
});

/* ---------- reading order ---------- */

test("columns are read one after the other, not interleaved", () => {
  // The failure the live PDF showed: "EXPERIENCE" and "SKILLS" sit at the same
  // height, so a naive row-wise read merges them into one heading.
  const pieces = [
    piece("EXPERIENCE", 60, 700, 100),
    piece("SKILLS", 380, 700, 60),
    ...Array.from({ length: 12 }, (_, i) => piece(`duty ${i}`, 60, 670 - i * 22, 150)),
    ...Array.from({ length: 12 }, (_, i) => piece(`skill ${i}`, 380, 670 - i * 22, 80)),
  ];
  const split = findColumnSplit(pieces, PAGE);
  assert.ok(split);

  const lines = readInOrder(pieces, split);
  assert.equal(lines[0], "EXPERIENCE");
  assert.ok(
    !lines.some((line) => line.includes("EXPERIENCE") && line.includes("SKILLS")),
    "the two headings must never end up on one line",
  );
  const experienceAt = lines.indexOf("EXPERIENCE");
  const skillsAt = lines.indexOf("SKILLS");
  assert.ok(experienceAt < skillsAt, "the left column is read out in full first");
  assert.ok(lines.indexOf("duty 11") < skillsAt, "including its last line");
});

test("a single column reads top to bottom, left to right", () => {
  const pieces = [
    piece("Second half", 300, 700, 100),
    piece("First half", 60, 700, 100),
    piece("Next line", 60, 660, 100),
  ];
  assert.deepEqual(readInOrder(pieces, null), ["First half Second half", "Next line"]);
});
