import assert from "node:assert/strict";
import { test } from "node:test";
import { findLeaks, stripContact } from "./contact";

/**
 * PRD §07 is a promise: the user's name, phone and email never leave the
 * browser. This is the only part of the resume handling that has to be exactly
 * right — everything else can be approximate, because the AI reads words and
 * does not care how they are grouped.
 *
 * If one of these fails, the promise is broken.
 */

const RESUME = [
  "Akash Prasad Mondal",
  "Mumbai, India",
  "akashmondal121@gmail.com | +91-8169843029",
  "linkedin.com/in/akashmondal",
  "",
  "SUMMARY",
  "QA engineer with 2 years across POS, ERP, Odoo and healthcare systems.",
  "",
  "EXPERIENCE",
  "Junior Software Tester | Techmatic Systems India Pvt | Jun 2024 - Present",
  "Executed 700+ manual and automated test cases across POS and ERP platforms.",
  "Reach Akash on akashmondal121@gmail.com for references.",
  "",
  "SKILLS",
  "Playwright, Selenium, Java, TypeScript, Jira, Odoo",
].join("\n");

test("the contact block is recognised", () => {
  const { contact } = stripContact(RESUME);
  assert.equal(contact.name, "Akash Prasad Mondal");
  assert.equal(contact.email, "akashmondal121@gmail.com");
  assert.equal(contact.phone, "+91-8169843029");
  assert.equal(contact.location, "Mumbai, India");
  assert.ok(contact.links.some((l) => l.includes("linkedin.com")));
});

test("nothing identifying survives into the body", () => {
  const { contact, body } = stripContact(RESUME);
  assert.deepEqual(findLeaks(body, contact), [], "findLeaks must come back empty");

  const lower = body.toLowerCase();
  for (const secret of ["akash", "mondal", "gmail.com", "8169843029", "linkedin.com"]) {
    assert.ok(!lower.includes(secret), `"${secret}" survived into the body`);
  }
});

test("an identifier repeated later in the document is removed too", () => {
  // The header is the easy case. A name or email buried in an achievement line
  // is the one that gets missed.
  const { body } = stripContact(RESUME);
  assert.ok(!body.toLowerCase().includes("akash"), "the name in the references line must go");
  assert.match(body, /\[name\] on \[email\]|\[email\]/);
});

test("everything the AI needs is kept", () => {
  const { body } = stripContact(RESUME);
  const lower = body.toLowerCase();
  for (const kept of [
    "qa engineer",
    "junior software tester",
    "700+ manual and automated test cases",
    "playwright",
    "odoo",
    "jun 2024",
  ]) {
    assert.ok(lower.includes(kept), `"${kept}" should survive — it is the point of sending this`);
  }
});

test("the employer is NOT stripped", () => {
  // A deliberate change from the earlier design. The employer's name helps the
  // model judge seniority and domain, and it is not the user's personal data —
  // it is a company, published on every job board.
  const { body } = stripContact(RESUME);
  assert.match(body, /Techmatic/);
});

test("a phone written in different groupings is still caught", () => {
  for (const phone of ["+91 98765 43210", "(415) 555-0134", "+44 7700 900123", "9876543210"]) {
    const text = `Sam Lee\n${phone}\nsam@example.com\nEXPERIENCE\nTester`;
    const { contact, body } = stripContact(text);
    assert.ok(contact.phone, `${phone} should be recognised`);
    assert.deepEqual(findLeaks(body, contact), [], `${phone} leaked`);
  }
});

test("a year range is not mistaken for a phone number", () => {
  const text = "Sam Lee\nsam@example.com\nEXPERIENCE\nTester | 2019 - 2024\nDid the work.";
  const { contact, body } = stripContact(text);
  assert.equal(contact.phone, "");
  assert.match(body, /2019 - 2024/, "dates must survive — they carry the experience span");
});

test("digits inside an email or a link are never read as a phone", () => {
  const text = "Sam Lee\nsam2024test99@example.com\ngithub.com/sam1234567890\nEXPERIENCE\nTester";
  const { contact } = stripContact(text);
  assert.equal(contact.phone, "");
});

test("findLeaks is a real check, not a formality", () => {
  const { contact } = stripContact(RESUME);
  const leaks = findLeaks("Candidate is Akash Prasad Mondal, +91-8169843029.", contact);
  assert.ok(leaks.some((l) => /Akash|Mondal/.test(l)));
  assert.ok(leaks.includes("+91-8169843029"));
});

test("a resume with no recognisable contact block still yields a usable body", () => {
  const text = "EXPERIENCE\nTester at a company\nWrote tests.";
  const { contact, body } = stripContact(text);
  assert.equal(contact.email, "");
  assert.match(body, /Wrote tests/);
  assert.deepEqual(findLeaks(body, contact), []);
});

test("empty input does not throw", () => {
  const { contact, body } = stripContact("");
  assert.equal(body, "");
  assert.deepEqual(findLeaks(body, contact), []);
});
