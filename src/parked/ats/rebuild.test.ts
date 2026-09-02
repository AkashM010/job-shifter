import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import mammoth from "mammoth";
import { buildCleanDocx, cleanFileName } from "./rebuild";
import { buildStructure, resetIds } from "./structure";

/**
 * Round-trips the rebuild: structure → .docx → read it back.
 *
 * This is the check that matters for §10 Part A. The promise is "same words,
 * poured into a plain single-column .docx — only the container changes", and a
 * rebuild that silently dropped a bullet or renamed a company would break the
 * one guarantee the feature makes. So the output is parsed again and compared
 * against what went in.
 */

const RESUME = [
  "Varun Sharma",
  "Bengaluru, India",
  "varun@example.com | +91 98765 43210",
  "SUMMARY",
  "Support engineer with six years across enterprise SaaS.",
  "EXPERIENCE",
  "Senior Support Engineer | Acme Systems",
  "Mar 2021 - Present",
  "• Resolved 1,200+ escalations a year with a 98% CSAT.",
  "• Built a Python triage bot that cut first-response time by 40%.",
  "Support Engineer | Globex India",
  "Jun 2019 - Feb 2021",
  "• Owned the Tier 2 queue for the payments product.",
  "SKILLS",
  "Python, SQL, Odoo, Selenium, Jira",
].join("\n");

beforeEach(resetIds);

async function rebuildAndRead(text: string) {
  const structure = buildStructure(text);
  const blob = await buildCleanDocx(structure);
  const buffer = Buffer.from(await blob.arrayBuffer());
  const [raw, html] = await Promise.all([
    mammoth.extractRawText({ buffer }),
    mammoth.convertToHtml({ buffer }),
  ]);
  return { structure, text: raw.value, html: html.value };
}

test("every word survives the rebuild", async () => {
  const { text } = await rebuildAndRead(RESUME);
  for (const needle of [
    "Varun Sharma",
    "varun@example.com",
    "+91 98765 43210",
    "Senior Support Engineer",
    "Acme Systems",
    "Mar 2021 - Present",
    "1,200+ escalations",
    "triage bot",
    "Globex India",
    "Tier 2 queue",
    "Odoo",
  ]) {
    assert.ok(text.includes(needle), `"${needle}" was lost in the rebuild`);
  }
});

test("dates, titles and companies are copied through unchanged", async () => {
  // The tool has no code path that edits these (§10). Proving it here means a
  // future change that adds one fails loudly.
  const { structure, text } = await rebuildAndRead(RESUME);
  for (const entry of structure.experience) {
    assert.ok(text.includes(entry.dates), `dates "${entry.dates}" changed`);
    assert.ok(text.includes(entry.title), `title "${entry.title}" changed`);
    assert.ok(text.includes(entry.company), `company "${entry.company}" changed`);
  }
});

test("the output contains no tables and no images", async () => {
  // The two things §10 names as parser breakers. Building from structure means
  // they cannot come back one file at a time.
  const { html } = await rebuildAndRead(RESUME);
  assert.ok(!/<table/i.test(html), "the rebuilt file must never contain a table");
  assert.ok(!/<img/i.test(html), "the rebuilt file must never contain an image");
});

test("contact details land in the body, not a header", async () => {
  // mammoth drops headers and footers exactly as an ATS does, so finding the
  // email in the extracted text proves it is in the body.
  const { text } = await rebuildAndRead(RESUME);
  assert.ok(text.includes("varun@example.com"));
});

test("headings are rewritten to the names a parser recognises", async () => {
  const { text } = await rebuildAndRead(RESUME);
  assert.ok(text.includes("EXPERIENCE"));
  assert.ok(text.includes("SKILLS"));
});

test("a line nobody filed still ships, under its own heading", async () => {
  // Never delete a line the user forgot to place — it is theirs to keep.
  const text = [
    "Sam Lee",
    "sam@example.com",
    "EXPERIENCE",
    "• An orphan bullet with no job above it.",
    "Engineer | Acme",
    "2019 - 2024",
    "• A proper bullet.",
  ].join("\n");
  const result = await rebuildAndRead(text);
  assert.ok(result.structure.unplaced.length > 0, "this fixture should produce an unfiled line");
  assert.ok(result.text.includes("orphan bullet"), "the unfiled line must still be in the output");
  assert.ok(result.text.includes("ADDITIONAL"));
});

test("an empty structure produces a file rather than throwing", async () => {
  const blob = await buildCleanDocx(buildStructure(""));
  assert.ok(blob.size > 0);
});

test("the download is named after the person", () => {
  assert.equal(cleanFileName(buildStructure(RESUME)), "Varun-Sharma-ats.docx");
  assert.equal(cleanFileName(buildStructure("")), "resume-ats.docx");
});
