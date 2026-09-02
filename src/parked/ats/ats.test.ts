import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { checkAts } from "./ats";
import { buildStructure, resetIds } from "./structure";
import type { DocumentSignals } from "./types";

/**
 * The format report is the first thing a user reads, so it has to be worth
 * reading. A real .docx produced five near-identical parser warnings that
 * buried the one finding that mattered — and gave two findings the same React
 * key, which silently drops list items.
 */

function signals(overrides: Partial<DocumentSignals> = {}): DocumentSignals {
  return {
    format: "docx",
    pages: 1,
    characters: 2000,
    multiColumn: null,
    textInMargins: null,
    marginText: "",
    hasTables: false,
    imageCount: 0,
    parserWarnings: [],
    ...overrides,
  };
}

const RESUME = [
  "Akash Prasad Mondal",
  "akash@example.com",
  "EXPERIENCE",
  "Junior Software Tester | Techmatic | Jun 2024 - Present",
  "• Executed 700+ test cases across POS and ERP platforms.",
].join("\n");

beforeEach(resetIds);

test("every finding has a unique id", () => {
  // Duplicate keys make React drop or duplicate list items without warning in
  // production. Seen live: five warnings all starting "An unrecognised elem".
  const findings = checkAts(
    signals({
      parserWarnings: [
        "An unrecognised element was ignored: v:path",
        "An unrecognised element was ignored: v:path",
        "An unrecognised element was ignored: v:shape",
        "Unrecognised paragraph style: 'Title' (Style ID: Title)",
        "Something else entirely went wrong",
        "Another distinct problem",
      ],
    }),
    buildStructure(RESUME),
  );
  const ids = findings.map((f) => f.id);
  assert.equal(new Set(ids).size, ids.length, `duplicate ids: ${ids.join(", ")}`);
});

test("repeated drawing warnings collapse into one finding that means something", () => {
  const findings = checkAts(
    signals({
      parserWarnings: Array(5).fill("An unrecognised element was ignored: v:path"),
    }),
    buildStructure(RESUME),
  );
  const drawing = findings.filter((f) => f.id === "warn-drawings");
  assert.equal(drawing.length, 1, "five identical warnings are one problem, not five");
  assert.match(drawing[0].title, /drawings or shapes/i);
  assert.match(drawing[0].detail, /read as nothing at all/i);
});

test("an unmappable style is dropped, because it changes nothing a parser reads", () => {
  const findings = checkAts(
    signals({ parserWarnings: ["Unrecognised paragraph style: 'Title' (Style ID: Title)"] }),
    buildStructure(RESUME),
  );
  assert.ok(
    !findings.some((f) => f.id.startsWith("warn-")),
    "a style Word uses internally is not something to worry a job seeker with",
  );
});

test("a genuinely unknown warning still surfaces, with a count when repeated", () => {
  const findings = checkAts(
    signals({ parserWarnings: ["Some novel failure", "Some novel failure"] }),
    buildStructure(RESUME),
  );
  const warning = findings.find((f) => f.id.startsWith("warn-"));
  assert.ok(warning);
  assert.match(warning.title, /2 times/);
  assert.equal(warning.detail, "Some novel failure");
});

test("noise never crowds out the findings that matter", () => {
  const findings = checkAts(
    signals({
      hasTables: true,
      parserWarnings: Array(20).fill("An unrecognised element was ignored: v:path"),
    }),
    buildStructure(RESUME),
  );
  assert.equal(findings[0].severity, "breaks", "the table must lead, not the twentieth warning");
  assert.ok(findings.length < 10, "the report has to stay readable");
});

test("a missing email is a break, not a nicety", () => {
  const findings = checkAts(signals(), buildStructure("Akash\nEXPERIENCE\nTester\n2024 - Present"));
  const email = findings.find((f) => f.id === "email");
  assert.equal(email?.severity, "breaks");
});

test("what cannot be checked says so, rather than passing", () => {
  const findings = checkAts(signals({ multiColumn: null }), buildStructure(RESUME));
  const columns = findings.find((f) => f.id === "columns");
  assert.equal(columns?.severity, "unknown");
});
