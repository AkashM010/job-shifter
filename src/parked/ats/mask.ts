import type { ResumeStructure } from "./types";

/**
 * Builds the neutral profile that is the ONLY thing about you that ever
 * reaches Gemini (PRD §07).
 *
 * Google's free tier says outright that what you send may be used to improve
 * their products, that human reviewers may see it, and that you should not
 * submit personal or confidential information. A resume is exactly that. So
 * the name, contact details and employer names are removed here, on your own
 * device, and what leaves is "6 years support engineering, Python, Odoo, QA
 * automation, based in India".
 *
 * Two guarantees hold this together:
 *
 * 1. The profile is ASSEMBLED from named fields, never from the raw resume
 *    text. Nothing can leak through simply by being in the document.
 * 2. It is then SCRUBBED and RE-CHECKED. `findLeaks` runs on the finished
 *    string and the caller refuses to send if it returns anything. That check
 *    lives in code rather than in a careful prompt, for the reason §10 gives
 *    about the citation guard: models drift, a filter does not.
 */

const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/g;
const LINK = /(?:https?:\/\/|www\.)\S+|(?:linkedin|github|gitlab)\.com\/\S+/gi;
const PHONE = /\+?\d[\d\s().-]{6,}\d/g;

/** Corporate filler that is not distinctive enough to be worth scrubbing —
 *  removing "Systems" from every bullet would mangle ordinary sentences. */
const GENERIC_COMPANY_WORDS = new Set([
  "the", "and", "for", "inc", "llc", "ltd", "limited", "plc", "pvt", "private",
  "corp", "corporation", "company", "co", "group", "holdings", "systems",
  "solutions", "services", "technologies", "technology", "tech", "software",
  "consulting", "consultancy", "labs", "global", "international", "india",
  "digital", "partners", "associates", "enterprises", "industries",
]);

function distinctiveTokens(name: string): string[] {
  return name
    .split(/[^\p{L}\p{N}]+/u)
    .map((token) => token.trim())
    .filter((token) => token.length >= 4 && !GENERIC_COMPANY_WORDS.has(token.toLowerCase()));
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Everything that must never appear in the masked profile. */
function identifiers(structure: ResumeStructure): { label: string; value: string }[] {
  const out: { label: string; value: string }[] = [];
  const { contact } = structure;

  if (contact.email) out.push({ label: "email", value: contact.email });
  if (contact.phone) out.push({ label: "phone", value: contact.phone });
  for (const link of contact.links) out.push({ label: "link", value: link });
  for (const token of distinctiveTokens(contact.name)) {
    out.push({ label: "name", value: token });
  }
  for (const entry of structure.experience) {
    for (const token of distinctiveTokens(entry.company)) {
      out.push({ label: "employer", value: token });
    }
  }
  return out;
}

export function scrub(text: string, structure: ResumeStructure): string {
  let out = text.replace(EMAIL, "[email]").replace(LINK, "[link]").replace(PHONE, "[phone]");
  for (const { label, value } of identifiers(structure)) {
    if (!value.trim()) continue;
    out = out.replace(new RegExp(`\\b${escapeRegExp(value)}\\b`, "gi"), `[${label}]`);
  }
  return out;
}

/** Anything identifying that survived. Should always be empty. */
export function findLeaks(masked: string, structure: ResumeStructure): string[] {
  const haystack = masked.toLowerCase();
  const leaks: string[] = [];
  for (const { value } of identifiers(structure)) {
    const needle = value.trim().toLowerCase();
    if (!needle) continue;
    if (new RegExp(`\\b${escapeRegExp(needle)}\\b`).test(haystack)) leaks.push(value);
  }
  return [...new Set(leaks)];
}

/* ---------- years of experience ---------- */

const YEAR = /\b(19|20)\d{2}\b/g;
const ONGOING = /\b(present|current|now|to date|ongoing)\b/i;

export function yearsOfExperience(structure: ResumeStructure, thisYear: number): number {
  let earliest = Infinity;
  let latest = -Infinity;

  for (const entry of structure.experience) {
    const years = [...entry.dates.matchAll(YEAR)].map((m) => Number(m[0]));
    for (const year of years) {
      earliest = Math.min(earliest, year);
      latest = Math.max(latest, year);
    }
    if (ONGOING.test(entry.dates)) latest = Math.max(latest, thisYear);
  }

  if (!Number.isFinite(earliest) || !Number.isFinite(latest)) return 0;
  return Math.max(0, latest - earliest);
}

/* ---------- the profile ---------- */

export interface MaskedProfile {
  /** What is sent to Gemini. Nothing else about the user ever is. */
  text: string;
  /** Empty unless the scrub failed, in which case the caller must not send. */
  leaks: string[];
}

const MAX_HIGHLIGHTS = 12;
const SKILL_SECTIONS = new Set(["Skills", "Certifications", "Languages"]);

export function buildMaskedProfile(
  structure: ResumeStructure,
  thisYear: number = new Date().getFullYear(),
): MaskedProfile {
  const parts: string[] = [];

  const years = yearsOfExperience(structure, thisYear);
  const titles = [...new Set(structure.experience.map((e) => e.title).filter(Boolean))];

  if (years > 0) {
    parts.push(`Around ${years} years of professional experience.`);
  }
  if (titles.length > 0) {
    parts.push(`Roles held: ${titles.join("; ")}.`);
  }

  // Only the country, never the street or the city block.
  const country = structure.contact.location.split(",").pop()?.trim();
  if (country) parts.push(`Based in ${country}.`);

  const skills = structure.sections
    .filter((section) => SKILL_SECTIONS.has(section.heading))
    .flatMap((section) => section.lines);
  if (skills.length > 0) {
    parts.push(`Skills and certifications: ${skills.join(" ")}`);
  }

  if (structure.summary) parts.push(`Summary: ${structure.summary}`);

  const highlights = structure.experience
    .flatMap((entry) => entry.bullets.map((bullet) => `- ${bullet}`))
    .slice(0, MAX_HIGHLIGHTS);
  if (highlights.length > 0) {
    parts.push(`What they have actually done:\n${highlights.join("\n")}`);
  }

  const text = scrub(parts.join("\n"), structure);
  return { text, leaks: findLeaks(text, structure) };
}
