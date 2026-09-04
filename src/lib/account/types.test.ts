import assert from "node:assert/strict";
import { test } from "node:test";
import { fromAccountProfile, hasProfile, toAccountProfile } from "./types";
import type { StoredProfile } from "../profile/types";

/**
 * The phase 3 promise, as a test.
 *
 * PRD §07 says the name, email, phone and address never leave the device, and
 * §16 keeps that true after a database exists. A database is exactly when that
 * quietly stops being true — a spread operator during a sync is all it takes,
 * and the failure is silent, because rows holding a phone number look no
 * different from rows that do not.
 *
 * So the boundary is one function, and this asserts nothing identifying
 * survives it, by value as well as by key name.
 */

const CONTACT = {
  name: "Varun Kumar",
  email: "varun@example.com",
  phone: "+91 90000 00000",
  location: "12 Example Road, Bengaluru",
  links: ["https://linkedin.com/in/example"],
};

const STORED: StoredProfile = {
  summary: "QA engineer with 2 years across POS, ERP and healthcare platforms.",
  yearsExperience: 2,
  seniority: "Junior",
  jobTitles: ["QA Engineer", "Automation Test Engineer"],
  skills: ["Playwright", "Selenium", "TypeScript"],
  locations: ["Bengaluru"],
  remotePreference: "unstated",
  source: "ai",
  contact: CONTACT,
  maskedResumeText: "SUMMARY\n[name] | [email] | [phone]\nQA engineer...",
};

test("no contact field reaches the account shape", () => {
  const account = toAccountProfile(STORED);
  for (const key of ["contact", "name", "email", "phone", "address", "links"]) {
    assert.equal(key in account, false, `${key} must not be on the account profile`);
  }
});

test("no contact VALUE reaches it either, whatever it is called", () => {
  // Checking key names alone would pass a field called `owner` holding a phone
  // number. This checks the bytes.
  const serialised = JSON.stringify(toAccountProfile(STORED));
  for (const value of [CONTACT.name, CONTACT.email, CONTACT.phone, CONTACT.location, ...CONTACT.links]) {
    assert.equal(serialised.includes(value), false, `${value} leaked into the account profile`);
  }
});

test("the fields that should travel do", () => {
  const account = toAccountProfile(STORED);
  assert.equal(account.summary, STORED.summary);
  assert.equal(account.yearsExperience, 2);
  assert.equal(account.seniority, "Junior");
  assert.deepEqual(account.jobTitles, STORED.jobTitles);
  assert.deepEqual(account.skills, STORED.skills);
  assert.equal(account.source, "ai");
  // The stripped body is stored on purpose: phase 4 tailoring needs it, and it
  // means a second device does not need the file again.
  assert.equal(account.resumeText, STORED.maskedResumeText);
});

test("a masked resume body still carries its placeholders, not the details", () => {
  const account = toAccountProfile(STORED);
  assert.ok(account.resumeText.includes("[name]"));
  assert.equal(account.resumeText.includes(CONTACT.name), false);
});

test("coming back on a second device leaves the contact block empty, not wrong", () => {
  const empty = { name: "", email: "", phone: "", location: "", links: [] };
  const restored = fromAccountProfile(toAccountProfile(STORED), empty);
  assert.deepEqual(restored.contact, empty);
  // Everything the app actually uses survived the round trip, so an empty
  // contact block is a device fact rather than an incomplete profile.
  assert.equal(restored.summary, STORED.summary);
  assert.deepEqual(restored.skills, STORED.skills);
});

test("hasProfile is about what the app uses, not about the contact block", () => {
  assert.equal(hasProfile(null), false);
  assert.equal(
    hasProfile({
      summary: "",
      yearsExperience: 0,
      seniority: "",
      jobTitles: [],
      skills: [],
      locations: [],
      remotePreference: "unstated",
      source: "manual",
      resumeText: "",
    }),
    false,
  );
  assert.equal(hasProfile(toAccountProfile(STORED)), true);
});
