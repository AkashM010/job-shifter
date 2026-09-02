import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { buildStructure, resetIds } from "./structure";

/**
 * The structure is what every later output is generated from, so a line landing
 * in the wrong place here becomes a resume that misstates someone's history.
 * The rule these tests enforce above all: nothing is ever silently dropped.
 */

const RESUME = [
  "Varun Sharma",
  "Bengaluru, India",
  "varun@example.com | +91 98765 43210",
  "linkedin.com/in/varunsharma",
  "",
  "SUMMARY",
  "Support engineer with six years across enterprise SaaS, specialising in escalation management and QA automation.",
  "",
  "EXPERIENCE",
  "Senior Support Engineer | Acme Systems",
  "Mar 2021 – Present",
  "• Resolved 1,200+ escalations a year with a 98% CSAT.",
  "• Built a Python triage bot that cut first-response time by 40%.",
  "",
  "Support Engineer | Globex India",
  "Jun 2019 - Feb 2021",
  "• Owned Tier 2 queue for the payments product.",
  "",
  "SKILLS",
  "Python, SQL, Odoo, Selenium, Jira",
  "",
  "EDUCATION",
  "Diploma in Computer Engineering, 2019",
].join("\n");

beforeEach(resetIds);

test("contact details are pulled out of the header block", () => {
  const { contact } = buildStructure(RESUME);
  assert.equal(contact.name, "Varun Sharma");
  assert.equal(contact.email, "varun@example.com");
  assert.equal(contact.phone, "+91 98765 43210");
  assert.equal(contact.location, "Bengaluru, India");
  assert.ok(contact.links.some((l) => l.includes("linkedin.com")));
});

test("each role becomes an entry with its own bullets", () => {
  const { experience } = buildStructure(RESUME);
  assert.equal(experience.length, 2);

  const [senior, junior] = experience;
  assert.match(senior.title, /Senior Support Engineer/);
  assert.match(senior.company, /Acme Systems/);
  assert.equal(senior.dates, "Mar 2021 – Present");
  assert.equal(senior.bullets.length, 2);
  assert.match(senior.bullets[0], /1,200\+ escalations/);

  assert.match(junior.company, /Globex India/);
  assert.equal(junior.bullets.length, 1);
});

test("bullets stay under the role they were written for", () => {
  // The failure the PRD names by name: a bullet filed under the wrong job.
  const { experience } = buildStructure(RESUME);
  assert.ok(
    experience[0].bullets.every((b) => !b.includes("Tier 2")),
    "the second job's bullet must not migrate to the first",
  );
  assert.ok(experience[1].bullets[0].includes("Tier 2"));
});

test("the summary is captured", () => {
  const { summary } = buildStructure(RESUME);
  assert.match(summary, /six years across enterprise SaaS/);
});

test("other sections survive as sections", () => {
  const { sections } = buildStructure(RESUME);
  const headings = sections.map((s) => s.heading);
  assert.ok(headings.includes("Skills"));
  assert.ok(headings.includes("Education"));
  assert.ok(sections.find((s) => s.heading === "Skills")?.lines[0]?.includes("Odoo"));
});

test("no line is silently lost", () => {
  const structure = buildStructure(RESUME);
  const captured = [
    structure.summary,
    ...structure.experience.flatMap((e) => [e.title, e.company, e.dates, ...e.bullets]),
    ...structure.sections.flatMap((s) => s.lines),
    ...structure.unplaced,
  ]
    .join(" ")
    .toLowerCase();

  for (const needle of ["1,200", "triage bot", "tier 2", "odoo", "diploma", "escalation management"]) {
    assert.ok(captured.includes(needle), `"${needle}" disappeared from the structure`);
  }
});

test("a non-standard heading is still recognised as a heading", () => {
  // PRD §10 lists "My Journey" instead of "Experience" as a known ATS breaker.
  const text = [
    "Alex Doe",
    "alex@example.com",
    "MY JOURNEY",
    "Support Engineer | Initech",
    "2020 - 2023",
    "• Handled escalations.",
  ].join("\n");
  const { sections, unplaced } = buildStructure(text);
  assert.ok(
    sections.some((s) => s.heading === "MY JOURNEY"),
    "an unlisted shouted heading should open a section, not vanish",
  );
  assert.equal(unplaced.length, 0);
});

test("a date range in the header is not mistaken for a phone number", () => {
  const text = ["Sam Lee", "sam@example.com", "EXPERIENCE", "Engineer", "2019 - 2024", "• Did work."].join(
    "\n",
  );
  assert.equal(buildStructure(text).contact.phone, "");
});

test("bullets appearing before any role are surfaced, not dropped", () => {
  const text = [
    "Sam Lee",
    "sam@example.com",
    "EXPERIENCE",
    "• An orphan bullet with no job above it.",
    "Engineer | Acme",
    "2019 - 2024",
    "• A proper bullet.",
  ].join("\n");
  const { unplaced, experience } = buildStructure(text);
  assert.ok(unplaced.some((line) => line.includes("orphan")));
  assert.equal(experience[0].bullets.length, 1);
});

test("an empty document does not throw", () => {
  const structure = buildStructure("");
  assert.equal(structure.experience.length, 0);
  assert.equal(structure.unplaced.length, 0);
});

test("a lone shouted skill is not mistaken for a section heading", () => {
  // A real sidebar of skills would otherwise open a section per skill and
  // swallow everything beneath it. Seen on a live two-column PDF: "SQL".
  const text = [
    "Sam Lee",
    "sam@example.com",
    "SKILLS",
    "Python",
    "SQL",
    "AWS",
    "Selenium",
  ].join("\n");
  const { sections } = buildStructure(text);
  assert.deepEqual(sections.map((s) => s.heading), ["Skills"]);
  assert.deepEqual(sections[0].lines, ["Python", "SQL", "AWS", "Selenium"]);
});

test("a longer unlisted shouted heading still opens a section", () => {
  const text = ["Sam Lee", "sam@example.com", "VOLUNTEERING", "Mentored new joiners."].join("\n");
  assert.ok(buildStructure(text).sections.some((s) => s.heading === "VOLUNTEERING"));
});

test("an unpunctuated body line does not become the next job's employer", () => {
  // Seen on a live PDF: a wrapped achievement line was held back and read as
  // the following role's company.
  const text = [
    "Sam Lee",
    "sam@example.com",
    "EXPERIENCE",
    "Senior Support Engineer | Acme Systems",
    "Mar 2021 - Present",
    "• Resolved escalations.",
    "Built a Python triage bot that cut",
    "• first-response time by 40%.",
    "Support Engineer | Globex India",
    "Jun 2019 - Feb 2021",
    "• Owned the Tier 2 queue.",
  ].join("\n");
  const { experience } = buildStructure(text);
  assert.equal(experience.length, 2);
  assert.match(experience[1].company, /Globex/);
  assert.ok(
    experience[0].bullets.some((b) => b.includes("triage bot")),
    "the stray line belongs to the role it was written under",
  );
});

test("a resume with no bullet markers at all still files lines correctly", () => {
  // Exactly what a two-column PDF yields: plain lines, no bullet characters.
  const text = [
    "Sam Lee",
    "sam@example.com",
    "EXPERIENCE",
    "Senior Support Engineer | Acme Systems",
    "Mar 2021 - Present",
    "Resolved 1,200+ escalations a year.",
    "Built a Python triage bot that cut",
    "first-response time by 40%.",
    "Support Engineer | Globex India",
    "Jun 2019 - Feb 2021",
    "Owned the Tier 2 queue for payments.",
  ].join("\n");
  const { experience } = buildStructure(text);
  assert.equal(experience.length, 2);
  assert.match(experience[0].company, /Acme/);
  assert.match(experience[1].company, /Globex/, "a wrapped body line must not become the employer");
  assert.ok(experience[0].bullets.some((b) => b.includes("triage bot")));
});
