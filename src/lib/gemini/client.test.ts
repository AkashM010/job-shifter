import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { GeminiError, generate, testKey } from "./client";
import { GEMINI } from "./config";
import { buildScreenPrompt, isWorthScreening, parseScreenResponse } from "./screen";
import type { Job } from "../types";

/**
 * The Gemini calls cannot be exercised against the real API in a test, so the
 * things that decide whether a search survives contact with Google are pinned
 * against a stubbed fetch: which model is asked for, how the key travels, and
 * what each failure is turned into.
 */

const realFetch = globalThis.fetch;
const calls: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[] = [];

function stub(responses: { status: number; body: unknown }[]) {
  let index = 0;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    calls.push({
      url: String(input),
      headers: Object.fromEntries(headers.entries()),
      body: JSON.parse(String(init?.body ?? "{}")),
    });
    const next = responses[Math.min(index, responses.length - 1)];
    index += 1;
    return new Response(JSON.stringify(next.body), {
      status: next.status,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;
}

const okBody = (text: string) => ({ candidates: [{ content: { parts: [{ text }] } }] });
const errorBody = (message: string) => ({ error: { message } });

beforeEach(() => {
  calls.length = 0;
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

test("the model is chosen per request in the URL path, not tied to the key", async () => {
  stub([{ status: 200, body: okBody("ready") }]);
  await generate({ apiKey: "k", model: "gemini-3.6-flash", prompt: "hi" });
  assert.match(calls[0].url, /\/models\/gemini-3\.6-flash:generateContent$/);
});

test("the key travels in a header, never in the query string", async () => {
  stub([{ status: 200, body: okBody("ready") }]);
  await generate({ apiKey: "secret-key", model: GEMINI.screeningModel, prompt: "hi" });
  assert.equal(calls[0].headers["x-goog-api-key"], "secret-key");
  assert.ok(!calls[0].url.includes("secret-key"), "the key must not appear in the URL");
});

test("a bad key is reported as a bad key", async () => {
  stub([{ status: 400, body: errorBody("API key not valid. Please pass a valid API key.") }]);
  await assert.rejects(generate({ apiKey: "x", model: "m", prompt: "hi" }), (error: unknown) => {
    assert.ok(error instanceof GeminiError);
    assert.equal(error.kind, "invalid_key");
    return true;
  });
});

test("a per-day 429 is exhaustion, a plain 429 is only going too fast", async () => {
  stub([{ status: 429, body: errorBody("Quota exceeded for quota metric 'Requests per day'") }]);
  await assert.rejects(generate({ apiKey: "x", model: "m", prompt: "hi" }), (error: unknown) => {
    assert.equal((error as GeminiError).kind, "quota_exhausted");
    return true;
  });

  stub([{ status: 429, body: errorBody("Too many requests, retry in 7s") }]);
  await assert.rejects(generate({ apiKey: "x", model: "m", prompt: "hi" }), (error: unknown) => {
    const gemini = error as GeminiError;
    assert.equal(gemini.kind, "rate_limited");
    assert.equal(gemini.retryAfter, 7, "the retry delay should be read from the message");
    return true;
  });
});

test("a safety block is not treated as a broken key", async () => {
  stub([{ status: 200, body: { promptFeedback: { blockReason: "SAFETY" } } }]);
  await assert.rejects(generate({ apiKey: "x", model: "m", prompt: "hi" }), (error: unknown) => {
    assert.equal((error as GeminiError).kind, "blocked");
    return true;
  });
});

/* ---------- the Test key button ---------- */

test("testing a key calls the exact model screening will use", async () => {
  stub([{ status: 200, body: okBody("ready") }]);
  const result = await testKey("k");
  assert.ok(result.ok);
  assert.equal(result.usedFallback, false);
  assert.ok(
    calls[0].url.includes(encodeURIComponent(GEMINI.screeningModel)),
    "setup must exercise the screening model, or an unavailable model surfaces mid-search",
  );
});

test("a missing screening model falls back rather than failing setup", async () => {
  stub([
    { status: 404, body: errorBody("models/gemini-3.5-flash-lite is not found") },
    { status: 200, body: okBody("ready") },
  ]);
  const result = await testKey("k");
  assert.ok(result.ok);
  assert.equal(result.usedFallback, true);
  assert.equal(result.model, GEMINI.fallbackModel);
  assert.match(calls[1].url, new RegExp(encodeURIComponent(GEMINI.fallbackModel)));
});

test("a key that fails on both models reports a person-readable reason", async () => {
  stub([
    { status: 404, body: errorBody("not found") },
    { status: 403, body: errorBody("Permission denied on this project") },
  ]);
  const result = await testKey("k");
  assert.equal(result.ok, false);
  assert.match(result.message, /isn't allowed|not allowed/i);
});

/* ---------- the screening contract ---------- */

function job(overrides: Partial<Job> = {}): Job {
  return {
    id: "adzuna:in:1",
    source: "adzuna",
    country: "in",
    title: "Support Engineer",
    company: "Acme",
    location: "Bengaluru",
    url: "https://example.com/1",
    description: "x".repeat(400),
    postedAt: null,
    salaryMin: null,
    salaryMax: null,
    salaryBasis: "none",
    currency: "INR",
    contractType: null,
    contractTime: null,
    category: null,
    looksRemote: false,
    foundVia: ["support engineer"],
    degree: "unmentioned",
    ...overrides,
  };
}

test("a posting with too little text is never sent", () => {
  assert.equal(isWorthScreening(job({ description: "Apply now." })), false);
  assert.equal(isWorthScreening(job()), true);
});

test("the prompt forbids inferring that no degree is needed", () => {
  const prompt = buildScreenPrompt("6 years support engineering.", job());
  assert.match(prompt, /truncated/i);
  assert.match(prompt, /not_stated/);
  assert.match(prompt, /Absence of evidence is not evidence of absence/i);
});

test("the prompt carries the masked profile and never a name", () => {
  const prompt = buildScreenPrompt("Around 6 years of professional experience.", job());
  assert.match(prompt, /Around 6 years/);
  assert.match(prompt, /anonymised/i);
});

test("an unrecognised degree value degrades to not_stated", () => {
  const parsed = parseScreenResponse(
    JSON.stringify({ fit: 80, reason: "Good match.", strengths: [], gaps: [], degree: "maybe" }),
    "job-1",
    "m",
  );
  assert.equal(parsed.degree, "not_stated");
});

test("a fit score outside 0-100 is clamped rather than trusted", () => {
  const parsed = parseScreenResponse(
    JSON.stringify({ fit: 900, reason: "", strengths: [], gaps: [], degree: "not_stated" }),
    "job-1",
    "m",
  );
  assert.equal(parsed.fit, 100);
});

test("JSON wrapped in prose is still recovered", () => {
  const parsed = parseScreenResponse(
    'Sure! ```json\n{"fit": 72, "reason": "Close match.", "strengths": ["Odoo"], "gaps": [], "degree": "not_stated"}\n```',
    "job-1",
    "m",
  );
  assert.equal(parsed.fit, 72);
  assert.deepEqual(parsed.strengths, ["Odoo"]);
});
