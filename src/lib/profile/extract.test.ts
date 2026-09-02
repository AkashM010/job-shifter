import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { buildProfilePrompt, extractProfile, parseProfileResponse } from "./extract";
import { buildMaskedProfile, isUsable } from "./masked";
import { stripContact } from "./contact";
import { GEMINI } from "../gemini/config";
import { EMPTY_PROFILE } from "./types";

const realFetch = globalThis.fetch;
let calls: { url: string; prompt: string }[] = [];

function stub(responses: { status: number; body: unknown }[]) {
  let i = 0;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? "{}"));
    calls.push({ url: String(input), prompt: body.contents?.[0]?.parts?.[0]?.text ?? "" });
    const next = responses[Math.min(i, responses.length - 1)];
    i += 1;
    return new Response(JSON.stringify(next.body), { status: next.status });
  }) as typeof fetch;
}

const ok = (obj: unknown) => ({
  status: 200,
  body: { candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] },
});

const GOOD = {
  summary: "You test POS and ERP systems end to end, with strong automation skills.",
  yearsExperience: 2,
  seniority: "Junior",
  jobTitles: ["QA Engineer", "Automation Test Engineer", "Software Tester"],
  skills: ["Playwright", "Selenium", "Java", "Odoo"],
  locations: ["Mumbai"],
  remotePreference: "unstated",
};

beforeEach(() => {
  calls = [];
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

test("one request per resume, to the configured model", async () => {
  stub([ok(GOOD)]);
  const outcome = await extractProfile({ body: "QA engineer resume text", apiKey: "k" });
  assert.equal(calls.length, 1, "reading a resume must cost exactly one request");
  assert.match(calls[0].url, new RegExp(encodeURIComponent(GEMINI.screeningModel)));
  assert.equal(outcome.profile.jobTitles.length, 3);
});

test("the prompt tells the model the identifiers are already gone", () => {
  const prompt = buildProfilePrompt("Some resume text");
  assert.match(prompt, /removed on\s+their own device/);
  assert.match(prompt, /Do not try to guess them/);
});

test("the prompt asks for adjacent roles, not just held ones", () => {
  // PRD §16: most people do not know the full range of titles their experience
  // qualifies them for. That is the point of asking at all.
  assert.match(buildProfilePrompt("x"), /not only the ones they have held/);
});

test("a missing screening model falls back rather than failing the upload", async () => {
  stub([{ status: 404, body: { error: { message: "not found" } } }, ok(GOOD)]);
  const outcome = await extractProfile({ body: "text", apiKey: "k" });
  assert.equal(outcome.switchedTo, GEMINI.fallbackModel);
  assert.equal(outcome.profile.seniority, "Junior");
});

test("nonsense fields degrade instead of poisoning the profile", () => {
  const profile = parseProfileResponse(
    JSON.stringify({
      summary: 42,
      yearsExperience: "many",
      seniority: "  senior  ",
      jobTitles: ["QA Engineer", "QA Engineer", "", 7, "Tester"],
      skills: null,
      remotePreference: "whenever",
    }),
  );
  assert.equal(profile.summary, "");
  assert.equal(profile.yearsExperience, 0, "a wrong number would be sent as fact on every match");
  assert.equal(profile.seniority, "Senior", "case is normalised to the known set");
  assert.deepEqual(profile.jobTitles, ["QA Engineer", "Tester"], "deduplicated and cleaned");
  assert.deepEqual(profile.skills, []);
  assert.equal(profile.remotePreference, "unstated");
});

test("an implausible experience span is clamped", () => {
  const profile = parseProfileResponse(JSON.stringify({ ...GOOD, yearsExperience: 900 }));
  assert.equal(profile.yearsExperience, 60);
});

test("JSON wrapped in prose is recovered", () => {
  const profile = parseProfileResponse("Here you go:\n```json\n" + JSON.stringify(GOOD) + "\n```");
  assert.equal(profile.seniority, "Junior");
});

/* ---------- what gets sent when jobs are screened ---------- */

test("the masked profile carries no identifiers", () => {
  const { contact } = stripContact(
    "Akash Prasad Mondal\nakash@example.com\n+91-8169843029\nEXPERIENCE\nTester",
  );
  const profile = parseProfileResponse(JSON.stringify(GOOD));
  const masked = buildMaskedProfile(profile, contact);

  assert.deepEqual(masked.leaks, []);
  assert.match(masked.text, /QA Engineer/);
  assert.match(masked.text, /Playwright/);
  assert.match(masked.text, /2 years Junior/);
});

test("a name typed into the summary by hand is caught before sending", () => {
  // The fields are editable, so the guard cannot assume the model wrote them.
  const { contact } = stripContact("Akash Prasad Mondal\nakash@example.com\nEXPERIENCE\nTester");
  const profile = { ...EMPTY_PROFILE, summary: "Akash has six years of testing experience." };
  const masked = buildMaskedProfile(profile, contact);
  assert.ok(masked.leaks.length > 0, "an edited field must be re-checked, not trusted");
});

test("a profile with nothing in it is not usable", () => {
  assert.equal(isUsable(EMPTY_PROFILE), false);
  assert.equal(isUsable({ ...EMPTY_PROFILE, skills: ["Playwright"] }), true);
});
