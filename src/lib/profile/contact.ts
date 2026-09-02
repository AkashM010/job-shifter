import type { Contact } from "./types";

/**
 * Pulls the contact block out of resume text and removes it from the body.
 *
 * This is the §07 line, and it is the one part of the parser that has to be
 * right. Everything else about the resume can be approximate — the AI reads
 * words and does not care how they are grouped — but a name or a phone number
 * reaching Google's free tier is a broken promise.
 *
 * Two properties make that hold:
 *
 * 1. Identifiers are removed **globally**, not just from the header block. A
 *    name in a footer, an email in an achievement line, a portfolio URL beside
 *    a project — all of it goes.
 * 2. `findLeaks` re-checks the finished body, and the caller refuses to send if
 *    it returns anything. The guard lives in code, not in a careful prompt.
 */

const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/g;
const LINK = /(?:https?:\/\/|www\.)\S+|(?:linkedin|github|gitlab|behance|dribbble)\.com\/\S+/gi;
/** A loose run of digits, validated afterwards by digit count — "+91 98765
 *  43210" groups 5+5 and US groups 3+3+4, so no single shape fits both. */
const PHONE_CANDIDATE = /\+?\d[\d\s().-]{6,}\d/g;
const PHONE_DIGITS = { min: 8, max: 15 };

/** Lines that are plainly a postal address rather than experience. */
const ADDRESS = /\b\d{1,5}[\w\s.,'-]{4,60}\b(?:\d{5,6}|\b[A-Z]{2}\s+\d{5}\b)/;
const POSTCODE = /\b(?:\d{6}|\d{5}(?:-\d{4})?|[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2})\b/i;

const HEADER_LINES = 15;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * "2019 - 2024" carries eight digits and matches every phone shape going, so
 * digit count alone reads a job's dates as a phone number and scrubs them out
 * — taking the experience span with them. Year ranges are excluded by shape.
 */
const YEAR_RANGE = /^\s*(?:19|20)\d{2}\s*[-–—]\s*(?:19|20)\d{2}\s*$/;

function validPhone(candidate: string): boolean {
  if (YEAR_RANGE.test(candidate)) return false;
  const digits = candidate.replace(/\D/g, "").length;
  return digits >= PHONE_DIGITS.min && digits <= PHONE_DIGITS.max;
}

/** Name tokens worth scrubbing. Short ones cause more harm than they prevent —
 *  removing "Lee" everywhere would maul ordinary sentences. */
function nameTokens(name: string): string[] {
  return name
    .split(/[^\p{L}]+/u)
    .filter((token) => token.length >= 3);
}

export interface StripResult {
  contact: Contact;
  /** The resume with every identifier removed. This is what the AI sees. */
  body: string;
}

export function stripContact(text: string): StripResult {
  const lines = text.split("\n").map((line) => line.trim());
  const contact: Contact = { name: "", email: "", phone: "", location: "", links: [] };

  const emails = text.match(EMAIL) ?? [];
  contact.email = emails[0] ?? "";

  const links = text.match(LINK) ?? [];
  contact.links = [...new Set(links.map((link) => link.replace(/[),.]+$/, "")))].slice(0, 6);

  // Look for a phone only where a phone plausibly is, and never inside an
  // email or a URL — their digits are not a number anyone can call.
  const scrubbedForPhone = text.replace(EMAIL, " ").replace(LINK, " ");
  for (const candidate of scrubbedForPhone.match(PHONE_CANDIDATE) ?? []) {
    if (validPhone(candidate)) {
      contact.phone = candidate.trim();
      break;
    }
  }

  // The name is the first substantial line that is not contact data: a few
  // words, letters only. Resumes put it first almost without exception.
  const header = lines.slice(0, HEADER_LINES);
  for (const line of header) {
    if (!line) continue;
    if (EMAIL.test(line) || /\d/.test(line)) {
      EMAIL.lastIndex = 0;
      continue;
    }
    EMAIL.lastIndex = 0;
    const words = line.split(/\s+/);
    if (words.length >= 1 && words.length <= 5 && /^[\p{L}\s.'-]+$/u.test(line) && line.length <= 60) {
      contact.name = line;
      break;
    }
  }

  // "Bengaluru, India" — a short comma'd line near the top with no digits.
  for (const line of header) {
    if (!line || line === contact.name) continue;
    if (line.length <= 60 && line.includes(",") && !/\d/.test(line) && !line.includes("@")) {
      contact.location = line;
      break;
    }
    if (ADDRESS.test(line) || (POSTCODE.test(line) && line.length <= 80)) {
      contact.location = line;
      break;
    }
  }

  return { contact, body: scrubBody(text, contact) };
}

/** Removes every identifier from the text, wherever it appears. */
export function scrubBody(text: string, contact: Contact): string {
  let out = text.replace(EMAIL, "[email]").replace(LINK, "[link]");

  out = out.replace(PHONE_CANDIDATE, (match) => (validPhone(match) ? "[phone]" : match));

  for (const token of nameTokens(contact.name)) {
    out = out.replace(new RegExp(`\\b${escapeRegExp(token)}\\b`, "gi"), "[name]");
  }
  if (contact.location) {
    out = out.replace(new RegExp(escapeRegExp(contact.location), "gi"), "[location]");
  }
  // Collapse the blank space the header leaves behind.
  return out
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.replace(/\[(name|email|phone|link|location)\]/g, "").trim().length > 0)
    .join("\n");
}

/**
 * Anything identifying that survived. Should always be empty; if it is not,
 * the caller must not send.
 */
export function findLeaks(body: string, contact: Contact): string[] {
  const haystack = body.toLowerCase();
  const leaks: string[] = [];

  const candidates = [
    contact.email,
    contact.phone,
    ...contact.links,
    ...nameTokens(contact.name),
  ].filter((value) => value.trim().length > 0);

  for (const value of candidates) {
    const needle = value.trim().toLowerCase();
    if (haystack.includes(needle)) leaks.push(value);
  }
  // The phone may be reformatted in the body; compare on digits too.
  if (contact.phone) {
    const digits = contact.phone.replace(/\D/g, "");
    if (digits.length >= PHONE_DIGITS.min && haystack.replace(/\D/g, "").includes(digits)) {
      leaks.push(contact.phone);
    }
  }
  return [...new Set(leaks)];
}
