import type { Contact, ExperienceEntry, ResumeSection, ResumeStructure } from "./types";

/**
 * Turns resume text into the structure everything else is generated from.
 *
 * This is heuristics over free text and it will misplace things — the PRD says
 * so plainly (§10: "rebuilding a badly-built original can file a bullet under
 * the wrong job"). The design answer is not a cleverer parser but the labelled
 * preview: every line lands somewhere visible and movable, and nothing is ever
 * dropped. `unplaced` exists so that a line the parser could not understand
 * still reaches the user's eyes.
 */

const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/;
const LINK = /((?:https?:\/\/|www\.)\S+|(?:linkedin\.com|github\.com|gitlab\.com)\/\S+)/i;
/**
 * A loose run of digits and separators, validated afterwards by digit count.
 * Deliberately not a shape: "+91 98765 43210" groups 5+5, US groups 3+3+4, and
 * a regex tight enough for one silently misses the other.
 */
const PHONE = /\+?\d[\d\s().-]{6,}\d/;
const PHONE_DIGITS = { min: 8, max: 15 };

const MONTH = "jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec";
/** "Mar 2019 – Present", "03/2019 - 08/2022", "2019 to 2022". */
const DATE_RANGE = new RegExp(
  `((?:${MONTH})[a-z]*\\.?\\s*\\d{4}|\\d{1,2}[/.-]\\d{4}|\\d{4})` +
    `\\s*(?:–|—|-|to|until|\\bthrough\\b)\\s*` +
    `((?:${MONTH})[a-z]*\\.?\\s*\\d{4}|\\d{1,2}[/.-]\\d{4}|\\d{4}|present|current|now|date)`,
  "i",
);

const BULLET = /^\s*[•·▪◦‣·*\-–—]\s+/;

const HEADINGS: Record<string, string> = {
  experience: "Experience",
  "work experience": "Experience",
  "professional experience": "Experience",
  "employment history": "Experience",
  employment: "Experience",
  "career history": "Experience",
  "relevant experience": "Experience",
  education: "Education",
  "academic background": "Education",
  skills: "Skills",
  "technical skills": "Skills",
  "core competencies": "Skills",
  "key skills": "Skills",
  projects: "Projects",
  certifications: "Certifications",
  certificates: "Certifications",
  summary: "Summary",
  "professional summary": "Summary",
  profile: "Summary",
  objective: "Summary",
  about: "Summary",
  "about me": "Summary",
  achievements: "Achievements",
  awards: "Achievements",
  languages: "Languages",
  interests: "Interests",
  publications: "Publications",
  references: "References",
};

/** Words that mark a line as a role rather than an employer. */
const ROLE_WORDS =
  /(engineer|developer|analyst|manager|specialist|consultant|administrator|architect|designer|lead|head|director|officer|executive|associate|assistant|intern|technician|support|scientist|coordinator|supervisor|qa\b|sre\b)/i;

function normaliseHeading(line: string): string | null {
  const cleaned = line
    .replace(/[:：]\s*$/, "")
    .replace(/^[^\p{L}]+/u, "")
    .trim()
    .toLowerCase();
  if (cleaned.length > 40) return null;
  if (HEADINGS[cleaned]) return HEADINGS[cleaned];
  // An unlisted heading is still a heading if it is short, has no sentence
  // punctuation and shouts — "MY JOURNEY" instead of "Experience" (§10).
  //
  // But a lone shouted short word is far more often a skill than a heading:
  // a real sidebar listing "SQL", "AWS", "API" would otherwise open a section
  // and swallow everything beneath it. So a single word has to be long enough
  // to read as a heading; two or more words need no such excuse.
  const isShouting = line === line.toUpperCase() && /\p{Lu}/u.test(line);
  const words = cleaned.split(/\s+/).length;
  const plausible = words >= 2 ? words <= 4 : cleaned.length >= 7;
  if (isShouting && cleaned.length <= 30 && !/[.,;]/.test(line) && plausible) {
    return line.replace(/[:：]\s*$/, "").trim();
  }
  return null;
}

function isBullet(line: string): boolean {
  return BULLET.test(line);
}

function stripBullet(line: string): string {
  return line.replace(BULLET, "").trim();
}

let counter = 0;
function nextId(prefix: string): string {
  counter += 1;
  return `${prefix}-${counter}`;
}

/** Only for tests, so ids are predictable. */
export function resetIds(): void {
  counter = 0;
}

/* ---------- contact ---------- */

const CONTACT_SCAN_LINES = 14;

function readContact(lines: string[]): { contact: Contact; consumed: Set<number> } {
  const consumed = new Set<number>();
  const contact: Contact = { name: "", email: "", phone: "", location: "", links: [] };

  const limit = Math.min(CONTACT_SCAN_LINES, lines.length);
  for (let i = 0; i < limit; i++) {
    const line = lines[i];
    if (normaliseHeading(line)) break; // the contact block ends at the first section

    let touched = false;
    const email = line.match(EMAIL);
    if (email && !contact.email) {
      contact.email = email[0];
      touched = true;
    }
    const link = line.match(LINK);
    if (link) {
      contact.links.push(link[0].replace(/[),.]+$/, ""));
      touched = true;
    }
    // Guard against reading a date range as a phone number, and strip the
    // email and any link first so their digits cannot be mistaken for one.
    if (!contact.phone && !DATE_RANGE.test(line)) {
      const scrubbed = line
        .replace(new RegExp(EMAIL.source, "gi"), " ")
        .replace(new RegExp(LINK.source, "gi"), " ");
      const phone = scrubbed.match(PHONE);
      const digits = phone ? phone[0].replace(/\D/g, "").length : 0;
      if (phone && digits >= PHONE_DIGITS.min && digits <= PHONE_DIGITS.max) {
        contact.phone = phone[0].trim();
        touched = true;
      }
    }
    if (touched) consumed.add(i);
  }

  // The name is the first substantial line that is not contact data.
  for (let i = 0; i < limit; i++) {
    if (consumed.has(i)) continue;
    const line = lines[i].trim();
    if (!line || normaliseHeading(line)) break;
    const words = line.split(/\s+/);
    if (words.length <= 5 && !/\d/.test(line) && /^[\p{L}\s.'-]+$/u.test(line)) {
      contact.name = line;
      consumed.add(i);
      break;
    }
  }

  // A short line with a comma and no digits, near the top, is almost always
  // "Bengaluru, India".
  for (let i = 0; i < limit; i++) {
    if (consumed.has(i)) continue;
    const line = lines[i].trim();
    if (!line || normaliseHeading(line)) break;
    if (line.length <= 60 && line.includes(",") && !/\d/.test(line) && !EMAIL.test(line)) {
      contact.location = line;
      consumed.add(i);
      break;
    }
  }

  return { contact, consumed };
}

/* ---------- experience ---------- */

/**
 * Splits an experience section into entries. A line carrying a date range is
 * treated as the start of a role, because that is the one element almost every
 * resume format keeps on the same line as the job.
 */
function readExperience(lines: string[]): { entries: ExperienceEntry[]; unplaced: string[] } {
  const entries: ExperienceEntry[] = [];
  const unplaced: string[] = [];
  /** Non-bullet lines seen since the last entry — candidate title/company. */
  let pending: string[] = [];
  let current: ExperienceEntry | null = null;

  const startEntry = (headerLine: string): ExperienceEntry => {
    const dates = headerLine.match(DATE_RANGE)?.[0]?.trim() ?? "";
    const remainder = dates ? headerLine.replace(dates, " ") : headerLine;
    const parts = [...pending, remainder]
      .flatMap((part) => part.split(/[|•·]|\s[–—]\s|\bat\b|@/i))
      .map((part) => part.replace(/[,;·|]+\s*$/, "").trim())
      .filter(Boolean);

    let title = "";
    let company = "";
    for (const part of parts) {
      if (!title && ROLE_WORDS.test(part)) title = part;
      else if (!company) company = part;
    }
    if (!title) title = parts[0] ?? "Role";
    if (company === title) company = parts.find((p) => p !== title) ?? "";

    const entry: ExperienceEntry = { id: nextId("exp"), title, company, dates, bullets: [] };
    entries.push(entry);
    pending = [];
    return entry;
  };

  /**
   * Adds a line to the open role, flushing anything held back first.
   *
   * Whatever was in `pending` was body text after all: we are plainly inside
   * this role, not reading a heading for the next one. Without this, a short
   * unpunctuated line — "Built a Python triage bot that cut", wrapped from the
   * line below — waits in the buffer and is read as the NEXT job's employer.
   * Seen on a real two-column PDF, where no line carries a bullet marker.
   */
  const addToCurrent = (text: string) => {
    if (!current) return;
    current.bullets.push(...pending, text);
    pending = [];
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;

    if (isBullet(line)) {
      if (!current) {
        // Bullets before any recognisable role — keep them where the user can
        // see and move them rather than inventing a job to hold them.
        unplaced.push(stripBullet(line));
        continue;
      }
      addToCurrent(stripBullet(line));
      continue;
    }

    if (DATE_RANGE.test(line)) {
      current = startEntry(line);
      continue;
    }

    // A plain sentence under an open role reads as an unmarked bullet.
    if (current && (line.length > 60 || /[.;]$/.test(line))) {
      addToCurrent(line);
      continue;
    }

    pending.push(line);
    // Two stray lines is a title and a company; more than that and we are
    // accumulating prose that belongs to nobody.
    if (pending.length > 2) {
      unplaced.push(pending.shift()!);
    }
  }

  unplaced.push(...pending);
  return { entries, unplaced };
}

/* ---------- the whole document ---------- */

export function buildStructure(text: string): ResumeStructure {
  const lines = text
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line.length > 0);

  const { contact, consumed } = readContact(lines);

  // Cut the document at its headings.
  const blocks: { heading: string; lines: string[] }[] = [];
  let preamble: string[] = [];
  let currentBlock: { heading: string; lines: string[] } | null = null;

  lines.forEach((line, index) => {
    const heading = normaliseHeading(line);
    if (heading) {
      currentBlock = { heading, lines: [] };
      blocks.push(currentBlock);
      return;
    }
    if (currentBlock) currentBlock.lines.push(line);
    else if (!consumed.has(index)) preamble.push(line);
  });

  const experienceBlocks = blocks.filter((b) => b.heading === "Experience");
  const summaryBlocks = blocks.filter((b) => b.heading === "Summary");
  const otherBlocks = blocks.filter((b) => b.heading !== "Experience" && b.heading !== "Summary");

  const experience: ExperienceEntry[] = [];
  const unplaced: string[] = [];
  for (const block of experienceBlocks) {
    const result = readExperience(block.lines);
    experience.push(...result.entries);
    unplaced.push(...result.unplaced);
  }

  const summary = summaryBlocks
    .flatMap((b) => b.lines)
    .map(stripBullet)
    .join(" ")
    .trim();

  const sections: ResumeSection[] = otherBlocks
    .filter((block) => block.lines.length > 0)
    .map((block) => ({
      id: nextId("sec"),
      heading: block.heading,
      lines: block.lines.map(stripBullet),
    }));

  // A resume with no recognised summary heading often opens with one anyway.
  let leadIn = "";
  if (!summary && preamble.length > 0) {
    const candidate = preamble.filter((line) => line.length > 80);
    if (candidate.length > 0) {
      leadIn = candidate.join(" ");
      preamble = preamble.filter((line) => line.length <= 80);
    }
  }

  return {
    contact,
    summary: summary || leadIn,
    experience,
    sections,
    unplaced: [...preamble, ...unplaced].filter(Boolean),
  };
}

/** Every line the structure holds — used to prove nothing was lost. */
export function countLines(structure: ResumeStructure): number {
  return (
    (structure.summary ? 1 : 0) +
    structure.experience.reduce((sum, entry) => sum + entry.bullets.length + 1, 0) +
    structure.sections.reduce((sum, section) => sum + section.lines.length, 0) +
    structure.unplaced.length
  );
}
