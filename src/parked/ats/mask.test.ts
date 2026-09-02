import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { buildMaskedProfile, findLeaks, scrub, yearsOfExperience } from "./mask";
import { buildStructure, resetIds } from "./structure";

/**
 * PRD §07 is a promise to the user: their name, contact details and employers
 * never leave the device. These tests are what makes that a fact rather than an
 * intention — if one fails, the promise is broken.
 */

const RESUME = [
  "Varun Sharma",
  "Bengaluru, India",
  "varun@example.com | +91 98765 43210",
  "linkedin.com/in/varunsharma",
  "",
  "SUMMARY",
  "Support engineer at Acme Systems with six years across enterprise SaaS.",
  "",
  "EXPERIENCE",
  "Senior Support Engineer | Acme Systems",
  "Mar 2019 – Present",
  "• Led escalation response for Acme Systems' largest accounts.",
  "• Contact varun@example.com for references.",
  "",
  "Support Engineer | Globex India",
  "Jun 2017 - Feb 2019",
  "• Owned the Tier 2 queue at Globex.",
  "",
  "SKILLS",
  "Python, SQL, Odoo, Selenium, Jira",
].join("\n");

beforeEach(resetIds);

function profile() {
  const structure = buildStructure(RESUME);
  return { structure, masked: buildMaskedProfile(structure, 2026) };
}

test("the masked profile carries nothing that identifies the person", () => {
  const { masked } = profile();
  assert.deepEqual(masked.leaks, [], "findLeaks must come back empty");
});

test("name, email, phone and links are gone", () => {
  const { masked } = profile();
  const lower = masked.text.toLowerCase();
  for (const secret of ["varun", "sharma", "example.com", "98765", "linkedin.com"]) {
    assert.ok(!lower.includes(secret), `"${secret}" survived into the masked profile`);
  }
});

test("employer names are gone, including where they appear inside a bullet", () => {
  // The hard case: a company named in the middle of an achievement, not just
  // in the company field.
  const { masked } = profile();
  const lower = masked.text.toLowerCase();
  assert.ok(!lower.includes("acme"), '"Acme" survived into the masked profile');
  assert.ok(!lower.includes("globex"), '"Globex" survived into the masked profile');
});

test("what the AI actually needs to judge fit is kept", () => {
  const { masked } = profile();
  const lower = masked.text.toLowerCase();
  for (const kept of ["support engineer", "odoo", "python", "escalation", "tier 2"]) {
    assert.ok(lower.includes(kept), `"${kept}" should survive — it is the point of sending this`);
  }
  assert.match(masked.text, /9 years/, "experience span should be stated");
  assert.match(masked.text, /Based in India/);
});

test("the city is dropped and only the country kept", () => {
  const { masked } = profile();
  assert.ok(!masked.text.toLowerCase().includes("bengaluru"));
});

test("findLeaks catches a name that the scrub missed", () => {
  // Proves the guard is a real check, not a formality that always passes.
  const { structure } = profile();
  const leaks = findLeaks("Candidate is Varun Sharma, ex-Acme.", structure);
  assert.ok(leaks.includes("Varun"));
  assert.ok(leaks.includes("Acme"));
});

test("generic corporate words are not scrubbed out of ordinary sentences", () => {
  // Scrubbing "Systems" from "Acme Systems" everywhere would mangle the very
  // achievements we are trying to send.
  const { structure } = profile();
  const text = scrub("Maintained monitoring systems and ticketing solutions.", structure);
  assert.match(text, /monitoring systems/);
  assert.match(text, /ticketing solutions/);
});

test("years of experience spans the whole history, with Present meaning now", () => {
  const { structure } = profile();
  assert.equal(yearsOfExperience(structure, 2026), 2026 - 2017);
});

test("a resume with no dates reports zero rather than guessing", () => {
  const structure = buildStructure(
    ["Sam Lee", "sam@example.com", "EXPERIENCE", "Engineer | Acme", "• Did things."].join("\n"),
  );
  assert.equal(yearsOfExperience(structure, 2026), 0);
});

test("an empty resume produces an empty profile, not a crash", () => {
  const structure = buildStructure("");
  const masked = buildMaskedProfile(structure, 2026);
  assert.deepEqual(masked.leaks, []);
});
